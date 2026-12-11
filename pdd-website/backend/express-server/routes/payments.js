const express = require('express');
const router = express.Router();
const Stripe = require('stripe');
const mongoose = require('mongoose');
const Hospital = require('../models/Hospital');
const Alert = require('../models/Alert');
const localDb = require('../db_local');

const stripeClient = process.env.STRIPE_SECRET_KEY ? Stripe(process.env.STRIPE_SECRET_KEY) : null;

const PLAN_PRICE_MAP = {
  price_enterprise: process.env.STRIPE_PRICE_ENTERPRISE || 'price_enterprise',
  price_research: process.env.STRIPE_PRICE_RESEARCH || 'price_research'
};

router.get('/status', (req, res) => {
  res.json({
    configured: Boolean(stripeClient),
    provider: 'stripe',
    plans: ['free', 'enterprise', 'research']
  });
});

router.post('/create-checkout-session', async (req, res) => {
  const { priceId, email, hospitalId } = req.body || {};

  const origin = req.headers.origin && req.headers.origin.startsWith('http')
    ? req.headers.origin
    : 'https://ravi123sv.github.io';
  const basePath = origin.includes('github.io') ? '/pdd-project' : '';

  // Handle Free tier activation without requiring Stripe Checkout
  if (priceId === 'free') {
    try {
      if (hospitalId) {
        if (mongoose.connection.readyState === 1) {
          await Hospital.findOneAndUpdate({ hospitalId }, { subscriptionTier: 'free' });
        } else {
          await localDb.hospitals.update({ hospitalId }, { $set: { subscriptionTier: 'free' } });
        }
      }
    } catch (e) {
      console.warn('[BILLING] Tier update warning:', e.message);
    }
    return res.json({
      success: true,
      tier: 'free',
      url: `${origin}${basePath}/checkout/success?plan=free`
    });
  }

  if (!stripeClient) {
    return res.status(503).json({
      configured: false,
      message: 'Stripe billing gateway is not configured on this server node (STRIPE_SECRET_KEY missing). Configure Stripe credentials or contact enterprise sales.'
    });
  }

  const resolvedPriceId = PLAN_PRICE_MAP[priceId] || priceId || process.env.STRIPE_DEFAULT_PRICE_ID;

  try {
    const session = await stripeClient.checkout.sessions.create({
      payment_method_types: ['card'],
      line_items: [
        {
          price: resolvedPriceId,
          quantity: 1,
        },
      ],
      mode: 'subscription',
      success_url: `${origin}${basePath}/checkout/success?session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${origin}${basePath}/checkout/cancel`,
      customer_email: email || undefined,
    });

    res.json({ id: session.id, url: session.url });
  } catch (err) {
    console.error('[STRIPE] Session Creation Error:', err);
    res.status(500).json({ message: err.message });
  }
});

router.post('/contact-sales', async (req, res) => {
  const { hospitalName, domain, capacity } = req.body || {};
  if (!hospitalName || !domain) {
    return res.status(400).json({ message: 'Hospital name and official email/domain are required.' });
  }

  const referenceId = `INQ-${Math.floor(100000 + Math.random() * 900000)}`;
  const payload = {
    hospitalId: 'HOSP-MASTER',
    type: 'system',
    title: `ENTERPRISE INQUIRY (${referenceId})`,
    body: `${hospitalName} (${domain}) requested ${capacity || 'Standard'} capacity.`,
    category: 'BILLING',
    timestamp: new Date(),
    isRead: false
  };

  try {
    if (mongoose.connection.readyState === 1) {
      await new Alert(payload).save();
    } else {
      await localDb.ensureMasterSeeded();
      await localDb.alerts.insert(payload);
    }
  } catch (e) {
    console.warn('[SALES] Inquiry persistence warning:', e.message);
  }

  res.status(201).json({ success: true, referenceId, message: 'Enterprise inquiry recorded.' });
});

module.exports = router;
