const express = require('express');
const router = express.Router();
const Stripe = require('stripe');

const stripeClient = process.env.STRIPE_SECRET_KEY ? Stripe(process.env.STRIPE_SECRET_KEY) : null;

router.post('/create-checkout-session', async (req, res) => {
  const { priceId, email } = req.body;

  if (!stripeClient) {
    return res.status(503).json({
      message: 'Billing gateway (Stripe) is not configured on this server node. Configure STRIPE_SECRET_KEY to enable checkout.'
    });
  }

  const origin = req.headers.origin && req.headers.origin.startsWith('http')
    ? req.headers.origin
    : 'https://ravi123sv.github.io';
  const basePath = origin.includes('github.io') ? '/pdd-project' : '';

  try {
    const session = await stripeClient.checkout.sessions.create({
      payment_method_types: ['card'],
      line_items: [
        {
          price: priceId || process.env.STRIPE_DEFAULT_PRICE_ID || 'price_1Pjk6ySD4iRxtSSvF6vY6Y6Y',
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

module.exports = router;
