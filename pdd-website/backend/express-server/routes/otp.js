const express = require('express');
const https = require('https');
const router = express.Router();
const nodemailer = require('nodemailer');

// In-memory OTP storage (normalized lowercase email keys)
const otpStore = new Map();

/**
 * [SMTP ENGINE] Professional Clinical Dispatcher
 * Fails fast (5s timeout) when outbound SMTP is blocked/unreachable on cloud hosts.
 */
const transporter = nodemailer.createTransport({
  service: 'gmail',
  auth: {
    user: process.env.SMTP_USER,
    pass: process.env.SMTP_PASS
  },
  connectionTimeout: 4000,
  greetingTimeout: 4000,
  socketTimeout: 5000
});

function sendViaResend(toEmail, otp) {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) return Promise.resolve(false);
  return new Promise((resolve, reject) => {
    const payload = JSON.stringify({
      from: process.env.RESEND_FROM || 'NeuroSignal AI <onboarding@resend.dev>',
      to: [toEmail],
      subject: `[Clinical ID] ${otp} is your NeuroSignal access code`,
      html: `<p>Your NeuroSignal clinical verification code is: <strong style="font-size:24px;letter-spacing:4px;">${otp}</strong> (valid for 10 minutes).</p>`
    });
    const req = https.request({
      hostname: 'api.resend.com',
      path: '/emails',
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(payload)
      },
      timeout: 5000
    }, (resp) => {
      resp.resume();
      resp.on('end', () => {
        if (resp.statusCode >= 200 && resp.statusCode < 300) resolve(true);
        else reject(new Error(`Resend HTTP ${resp.statusCode}`));
      });
    });
    req.on('timeout', () => { req.destroy(new Error('Resend timeout')); });
    req.on('error', reject);
    req.write(payload);
    req.end();
  });
}

function sendMailWithTimeout(mailOptions, timeoutMs = 5000) {
  return Promise.race([
    transporter.sendMail(mailOptions),
    new Promise((_, reject) => setTimeout(() => reject(new Error('SMTP relay timed out')), timeoutMs))
  ]);
}

function verifyAndConsumeOtp(rawEmail, rawOtp) {
  const email = typeof rawEmail === 'string' ? rawEmail.trim().toLowerCase() : '';
  const otp = typeof rawOtp === 'string' ? rawOtp.trim() : '';
  if (!email || !otp) return { ok: false, message: 'Email and 6-digit code are required.' };

  const stored = otpStore.get(email);
  if (!stored) return { ok: false, message: 'No active verification sequence for this email.' };
  if (Date.now() > stored.expires) {
    otpStore.delete(email);
    return { ok: false, message: 'Authorization code has expired.' };
  }
  if (stored.otp !== otp) {
    return { ok: false, message: 'Invalid clinical authorization code.' };
  }
  otpStore.delete(email);
  return { ok: true };
}

router.post('/send', async (req, res) => {
  const rawEmail = req.body?.email;
  const email = typeof rawEmail === 'string' ? rawEmail.trim().toLowerCase() : '';

  if (!email || !email.includes('@')) {
    return res.status(400).json({ message: 'Valid practitioner email is required.' });
  }

  const otp = Math.floor(100000 + Math.random() * 900000).toString();
  otpStore.set(email, { otp, expires: Date.now() + 10 * 60 * 1000 });

  // 1. Try HTTPS transactional API if configured (works even when SMTP ports are blocked)
  if (process.env.RESEND_API_KEY) {
    try {
      await sendViaResend(email, otp);
      return res.json({
        success: true,
        message: 'Clinical authorization code dispatched to your inbox.'
      });
    } catch (resendErr) {
      console.warn('[OTP] Resend error:', resendErr.message);
    }
  }

  // 2. If SMTP credentials missing, immediately return tester/cloud fallback code
  if (!process.env.SMTP_USER || !process.env.SMTP_PASS) {
    console.warn('[OTP] SMTP Credentials missing; returning clinical console fallback.');
    return res.json({
      success: true,
      fallback: true,
      message: 'Mail relay unconfigured on server — use the verification code shown below.',
      code: otp
    });
  }

  console.log(`[SMTP] Dispatching code to ${email}`);
  const mailOptions = {
    from: `"NeuroSignal AI Hub" <${process.env.SMTP_USER}>`,
    to: email,
    subject: `[Clinical ID] ${otp} is your NeuroSignal access code`,
    html: `
      <div style="font-family: 'Inter', -apple-system, sans-serif; max-width: 600px; margin: 0 auto; padding: 40px; background-color: #f8fafc; border-radius: 32px;">
        <div style="text-align: center; margin-bottom: 40px;">
          <h1 style="color: #0f172a; font-size: 24px; font-weight: 900; margin: 0; letter-spacing: -0.05em; text-transform: uppercase;">NeuroSignal Enterprise</h1>
          <p style="color: #64748b; font-size: 10px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.3em; margin-top: 8px;">Secure Access Gateway</p>
        </div>
        <div style="background-color: #ffffff; padding: 48px; border-radius: 24px;">
          <p style="color: #475569; font-size: 16px; font-weight: 600; margin-bottom: 16px;">Identity Validation Request</p>
          <p style="color: #64748b; font-size: 14px; line-height: 1.6; margin-bottom: 32px;">
            A professional access request was initiated for <strong>${email}</strong>. Use the clinical authorization code below:
          </p>
          <div style="background-color: #f1f5f9; padding: 32px; border-radius: 20px; text-align: center; margin-bottom: 32px; border: 2px solid #e2e8f0;">
            <span style="font-family: monospace; font-size: 48px; font-weight: 900; color: #2563eb; letter-spacing: 0.25em;">${otp}</span>
          </div>
          <p style="color: #94a3b8; font-size: 11px; font-weight: 700; text-align: center; text-transform: uppercase;">Code Validity: 10 Minutes</p>
        </div>
      </div>
    `
  };

  try {
    await sendMailWithTimeout(mailOptions, 5000);
    return res.json({
      success: true,
      message: 'Clinical authorization code dispatched to your inbox.'
    });
  } catch (err) {
    console.warn('[SMTP FALLBACK]', err.message);
    return res.json({
      success: true,
      fallback: true,
      message: 'Cloud SMTP relay timed out — use the verification code shown below.',
      code: otp
    });
  }
});

router.post('/verify', async (req, res) => {
  const result = verifyAndConsumeOtp(req.body?.email, req.body?.otp);
  if (!result.ok) {
    return res.status(400).json({ message: result.message });
  }
  return res.json({ success: true, message: 'Identity Authenticated.' });
});

router.verifyAndConsumeOtp = verifyAndConsumeOtp;
module.exports = router;
