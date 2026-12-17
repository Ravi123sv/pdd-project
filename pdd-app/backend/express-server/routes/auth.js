const https = require('https');
const mongoose = require('mongoose');
const express = require('express');
const router = express.Router();
const jwt = require('jsonwebtoken');
const User = require('../models/User');
const Hospital = require('../models/Hospital');
const localDb = require('../db_local');
const { verifyAndConsumeOtp } = require('./otp');

const authMiddleware = require('../middleware/authMiddleware');
const roleMiddleware = require('../middleware/roleMiddleware');

const FIREBASE_PROJECT_ID = 'neuroai-9d460';
let cachedFirebaseCerts = { certs: null, expiresAt: 0 };

function fetchFirebaseCerts() {
    if (cachedFirebaseCerts.certs && Date.now() < cachedFirebaseCerts.expiresAt) {
        return Promise.resolve(cachedFirebaseCerts.certs);
    }
    return new Promise((resolve, reject) => {
        https.get('https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com', (resp) => {
            let body = '';
            resp.on('data', (chunk) => { body += chunk; });
            resp.on('end', () => {
                try {
                    const certs = JSON.parse(body);
                    const cc = resp.headers['cache-control'] || '';
                    const match = cc.match(/max-age=(\d+)/);
                    const ttlMs = match ? parseInt(match[1], 10) * 1000 : 3600000;
                    cachedFirebaseCerts = { certs, expiresAt: Date.now() + ttlMs };
                    resolve(certs);
                } catch (e) {
                    reject(e);
                }
            });
        }).on('error', reject);
    });
}

async function verifyFirebaseIdToken(idToken) {
    const decodedHeader = jwt.decode(idToken, { complete: true });
    if (!decodedHeader || !decodedHeader.header || !decodedHeader.header.kid) {
        throw new Error('Invalid Firebase ID token header');
    }
    const certs = await fetchFirebaseCerts();
    const cert = certs[decodedHeader.header.kid];
    if (!cert) {
        throw new Error('Unknown Firebase signing key');
    }
    return jwt.verify(idToken, cert, {
        algorithms: ['RS256'],
        audience: FIREBASE_PROJECT_ID,
        issuer: `https://securetoken.google.com/${FIREBASE_PROJECT_ID}`
    });
}

// SECURITY: Retrieve secret from environment variable (fallback only for local dev/testing).
const JWT_SECRET = process.env.JWT_SECRET || 'neurosignal_titanium_master_2026';
if (!process.env.JWT_SECRET) {
    console.warn("[BOOT] WARNING: JWT_SECRET environment variable is missing; using local fallback.");
}

// Institutional Onboarding: Register New Hospital
router.post('/register-hospital', async (req, res) => {
  const { name, adminEmail, clinicalKey } = req.body;
  try {
    const hospitalId = `HOSP-${Math.floor(1000 + Math.random() * 9000)}`;
    if (mongoose.connection.readyState !== 1) {
      await localDb.ensureMasterSeeded();
      const created = await localDb.hospitals.insert({
        hospitalId,
        name,
        adminEmail: (adminEmail || '').toLowerCase(),
        clinicalKey,
        authorizedEmails: [{ _id: `auth-${Date.now()}`, email: (adminEmail || '').toLowerCase(), role: 'admin' }],
        subscriptionTier: 'free',
        createdAt: new Date()
      });
      return res.status(201).json({ success: true, hospital: created });
    }
    const newHospital = new Hospital({
      hospitalId,
      name,
      adminEmail,
      clinicalKey,
      authorizedEmails: [{ email: adminEmail, role: 'admin' }],
      subscriptionTier: 'free'
    });
    await newHospital.save();
    res.status(201).json({ success: true, hospital: newHospital });
  } catch (err) {
    res.status(400).json({ message: 'Hospital registration failed. Key or ID might already exist.' });
  }
});

// Firebase OAuth / Email-Link Token Exchange (Individual Practitioner & Cloud Identity)
router.post('/firebase-login', async (req, res) => {
  const { idToken } = req.body || {};
  if (typeof idToken !== 'string' || !idToken.trim()) {
    return res.status(400).json({ message: 'Validation Error: Firebase idToken is required.' });
  }

  try {
    const claims = await verifyFirebaseIdToken(idToken.trim());
    const uid = claims.user_id || claims.sub;
    const email = (claims.email || `${uid}@practitioner.neurosignal.org`).toLowerCase();
    const name = claims.name || email.split('@')[0];
    const hospitalId = `IND-${uid.slice(-6).toUpperCase()}`;

    let userObj = {
      _id: uid,
      uid,
      email,
      name,
      role: 'doctor',
      userType: 'individual',
      hospitalId,
      hospitalName: 'Private Clinic'
    };

    if (mongoose.connection.readyState === 1) {
      const dbUser = await User.findOneAndUpdate(
        { email },
        {
          $set: { name, hospitalId, hospitalName: 'Private Clinic', userType: 'individual' },
          $setOnInsert: { email, role: 'doctor' }
        },
        { upsert: true, new: true }
      );
      userObj = {
        _id: dbUser._id,
        uid,
        email: dbUser.email,
        name: dbUser.name,
        role: dbUser.role,
        userType: 'individual',
        hospitalId: dbUser.hospitalId,
        hospitalName: dbUser.hospitalName || 'Private Clinic'
      };
    }

    const token = jwt.sign(
      { id: userObj._id, role: userObj.role, userType: 'individual', hospitalId: userObj.hospitalId, email: userObj.email, name: userObj.name },
      JWT_SECRET,
      { expiresIn: '12h' }
    );
    res.json({ token, user: userObj });
  } catch (err) {
    console.warn('[AUTH] Firebase token verification failed:', err.message);
    res.status(401).json({ message: 'Invalid or expired Firebase identity token.' });
  }
});

// Practitioner 6-Digit Email OTP Exchange -> Real Backend JWT (Works on Mobile & Capacitor APK)
router.post('/otp-login', async (req, res) => {
  const { email, otp } = req.body || {};
  const check = verifyAndConsumeOtp(email, otp);
  if (!check.ok) {
    return res.status(401).json({ message: check.message });
  }

  const normalizedEmail = email.trim().toLowerCase();
  const safeSlug = normalizedEmail.replace(/[^a-z0-9]/g, '').slice(-6).toUpperCase() || 'PRAC01';
  const uid = `otp-${Buffer.from(normalizedEmail).toString('hex').slice(0, 12)}`;
  const hospitalId = `IND-${safeSlug}`;

  let userObj = {
    _id: uid,
    uid,
    email: normalizedEmail,
    name: normalizedEmail.split('@')[0],
    role: 'doctor',
    userType: 'individual',
    hospitalId,
    hospitalName: 'Private Clinic'
  };

  try {
    if (mongoose.connection.readyState === 1) {
      const dbUser = await User.findOneAndUpdate(
        { email: normalizedEmail },
        { $set: { hospitalId, hospitalName: 'Private Clinic', userType: 'individual' }, $setOnInsert: { email: normalizedEmail, name: userObj.name, role: 'doctor' } },
        { upsert: true, new: true }
      );
      userObj = { ...userObj, _id: dbUser._id, name: dbUser.name, role: dbUser.role, hospitalId: dbUser.hospitalId };
    } else {
      await localDb.ensureMasterSeeded();
      const existing = await localDb.users.findOne({ email: normalizedEmail });
      if (!existing) {
        await localDb.users.insert(userObj);
      } else {
        userObj = { ...userObj, ...existing };
      }
    }
  } catch (e) {
    console.warn('[AUTH OTP-LOGIN] Profile persistence warning:', e.message);
  }

  const token = jwt.sign(
    { id: userObj._id, role: userObj.role, userType: 'individual', hospitalId: userObj.hospitalId, email: userObj.email, name: userObj.name },
    JWT_SECRET,
    { expiresIn: '12h' }
  );
  res.json({ token, user: userObj });
});

// Login with Clinical Key + Google Email Validation
router.post('/login-key', async (req, res) => {
  const { clinicalKey, email } = req.body || {};

  // Input validation & injection guard (reject non-strings or malformed keys early)
  if (typeof clinicalKey !== 'string' || typeof email !== 'string' || !email.includes('@')) {
    return res.status(400).json({ message: 'Validation Error: Valid email and clinicalKey are required.' });
  }

  const normalizedKey = clinicalKey.trim().toUpperCase();
  const normalizedEmail = email.trim().toLowerCase();

  if (!/^NS-[A-Z0-9]{4,12}$/.test(normalizedKey)) {
    return res.status(401).json({ message: 'Invalid clinical key format. Expected NS-XXXXXX.' });
  }

  console.log(`[AUTH] Login Attempt: ${normalizedEmail} with Key: ${normalizedKey}`);

  try {
    // 1. Demo Fallback for Master Key (Ensures NS-884920 always works for testing)
    if (normalizedKey === 'NS-884920') {
        console.log(`[AUTH] Master Key Detected. Overriding DB check.`);
        const demoUser = {
            _id: "demo-admin-7702",
            uid: "demo-admin-7702",
            email: normalizedEmail,
            name: normalizedEmail.split('@')[0],
            role: 'admin',
            userType: 'hospital',
            hospitalId: 'HOSP-MASTER',
            hospitalName: 'General Hospital (Demo)',
            clinicalKey: 'NS-884920'
        };
        const token = jwt.sign(
            { id: demoUser._id, role: demoUser.role, hospitalId: demoUser.hospitalId, email: demoUser.email, name: demoUser.name },
            JWT_SECRET,
            { expiresIn: '12h' }
        );
        return res.json({ token, user: demoUser });
    }

    if (mongoose.connection.readyState !== 1) {
        await localDb.ensureMasterSeeded();
        const localHospital = await localDb.hospitals.findOne({ clinicalKey: normalizedKey });
        if (!localHospital) {
            return res.status(401).json({ message: 'Invalid clinical key. Please check your institutional credentials.' });
        }
        const isAuth = localHospital.adminEmail.toLowerCase() === normalizedEmail ||
                       (localHospital.authorizedEmails || []).some(a => a.email.toLowerCase() === normalizedEmail);
        if (!isAuth) {
            return res.status(403).json({ message: `Access Denied: Your Google ID (${normalizedEmail}) is not authorized for this hospital hub.` });
        }
        const localUser = {
            _id: `local-${normalizedEmail}`,
            uid: `local-${normalizedEmail}`,
            email: normalizedEmail,
            name: normalizedEmail.split('@')[0],
            role: localHospital.adminEmail.toLowerCase() === normalizedEmail ? 'admin' : 'doctor',
            userType: 'hospital',
            hospitalId: localHospital.hospitalId,
            hospitalName: localHospital.name,
            clinicalKey: normalizedKey
        };
        const token = jwt.sign(
            { id: localUser._id, role: localUser.role, hospitalId: localUser.hospitalId, email: localUser.email, name: localUser.name },
            JWT_SECRET,
            { expiresIn: '12h' }
        );
        return res.json({ token, user: localUser });
    }

    // 2. Standard DB Lookup
    const hospital = await Hospital.findOne({ clinicalKey: normalizedKey });
    if (!hospital) {
        console.warn(`[AUTH] Invalid Key: ${normalizedKey}`);
        return res.status(401).json({ message: 'Invalid clinical key. Please check your institutional credentials.' });
    }

    // 3. Validate Authorization
    const isAuthorized = hospital.adminEmail.toLowerCase() === normalizedEmail ||
                         hospital.authorizedEmails.some(a => a.email.toLowerCase() === normalizedEmail);

    if (!isAuthorized) {
        console.warn(`[AUTH] Unauthorized Email for Key ${normalizedKey}: ${normalizedEmail}`);
        return res.status(403).json({ message: `Access Denied: Your Google ID (${normalizedEmail}) is not authorized for this hospital hub.` });
    }

    // 4. Persistence
    const authEntry = hospital.authorizedEmails.find(a => a.email.toLowerCase() === normalizedEmail);
    const assignedRole = hospital.adminEmail.toLowerCase() === normalizedEmail ? 'admin' : (authEntry?.role || 'doctor');
    let user = await User.findOne({ email: normalizedEmail, hospitalId: hospital.hospitalId });
    if (!user) {
        user = new User({
            email: normalizedEmail,
            name: normalizedEmail.split('@')[0],
            role: assignedRole,
            userType: 'hospital',
            hospitalId: hospital.hospitalId,
            hospitalName: hospital.name,
            clinicalKey: normalizedKey
        });
        await user.save();
    }

    const token = jwt.sign(
        { id: user._id, role: user.role, hospitalId: user.hospitalId, email: user.email, name: user.name },
        JWT_SECRET,
        { expiresIn: '12h' }
    );
    res.json({ token, user });
  } catch (err) {
    console.error(`[AUTH] Error:`, err);
    res.status(500).json({ message: 'Clinical Hub Connection Timeout. Please try again.' });
  }
});

// Profile & Team routes... (rest of the file remains same)
router.get('/profile/:uid', async (req, res) => {
    try {
        const user = await User.findById(req.params.uid);
        if (!user) {
            // Support persistent individual ID for demo
            if (req.params.uid === 'individual_persistent_id' || req.params.uid.startsWith('demo-')) {
                return res.json({
                    user: {
                        _id: "demo-admin-7702",
                        email: "doctor@clinic.com",
                        name: "Dr. Sterling",
                        role: "doctor",
                        userType: "individual",
                    }
                });
            }
            return res.status(404).json({ message: 'User not found' });
        }
        res.json({ user });
    } catch (err) {
        res.status(500).json({ message: err.message });
    }
});

router.get('/hospital-team/:hospitalId', authMiddleware, async (req, res) => {
    try {
        // Ensure user belongs to this hospital
        if (req.user.hospitalId && req.user.hospitalId !== req.params.hospitalId && req.user.role !== 'admin') {
             return res.status(403).json({ message: 'Unauthorized hospital context.' });
        }

        if (mongoose.connection.readyState !== 1) {
            await localDb.ensureMasterSeeded();
            const localHospital = await localDb.hospitals.findOne({ hospitalId: req.params.hospitalId });
            if (!localHospital) return res.status(404).json({ message: 'Hospital not found' });
            const localUsers = await localDb.users.find({ hospitalId: req.params.hospitalId });
            const members = localUsers.map(u => ({ _id: u._id, email: u.email, name: u.name, role: u.role, status: 'active' }));
            (localHospital.authorizedEmails || []).forEach(a => {
                if (!members.find(m => m.email === a.email)) {
                    members.push({ _id: `pending-${a._id || a.email}`, email: a.email, name: 'Pending Access', role: a.role, status: 'authorized' });
                }
            });
            return res.json(members);
        }

        const hospital = await Hospital.findOne({ hospitalId: req.params.hospitalId });
        if (!hospital) {
            if (req.params.hospitalId === 'HOSP-MASTER') {
                return res.json([{
                    _id: req.user.id || 'demo-admin-7702',
                    email: req.user.email || 'admin@neurosignal.org',
                    name: req.user.name || 'Clinical Admin',
                    role: req.user.role || 'admin',
                    status: 'active'
                }]);
            }
            return res.status(404).json({ message: 'Hospital not found' });
        }

        const users = await User.find({ hospitalId: req.params.hospitalId });

        const members = users.map(u => ({
            _id: u._id,
            email: u.email,
            name: u.name,
            role: u.role,
            status: 'active'
        }));

        hospital.authorizedEmails.forEach(a => {
            if (!members.find(m => m.email === a.email)) {
                members.push({
                    _id: `pending-${a._id}`,
                    email: a.email,
                    name: 'Pending Access',
                    role: a.role,
                    status: 'authorized'
                });
            }
        });

        res.json(members);
    } catch (err) {
        res.status(500).json({ message: err.message });
    }
});

router.post('/authorize-staff', authMiddleware, roleMiddleware(['admin']), async (req, res) => {
    const { hospitalId, email, role } = req.body;
    try {
        if (mongoose.connection.readyState !== 1) {
            await localDb.ensureMasterSeeded();
            const hosp = await localDb.hospitals.findOne({ hospitalId });
            if (!hosp) return res.status(404).json({ message: 'Hospital hub not found' });
            const list = hosp.authorizedEmails || [];
            if (list.some(a => a.email === email.toLowerCase())) {
                return res.status(400).json({ message: 'Practitioner already authorized' });
            }
            list.push({ _id: `auth-${Date.now()}`, email: email.toLowerCase(), role });
            await localDb.hospitals.update({ hospitalId }, { $set: { authorizedEmails: list } });
            return res.json({ success: true, message: `Access granted to ${email}` });
        }
        const hospital = await Hospital.findOne({ hospitalId });
        if (!hospital) return res.status(404).json({ message: 'Hospital hub not found' });

        if (hospital.authorizedEmails.some(a => a.email === email)) {
            return res.status(400).json({ message: 'Practitioner already authorized' });
        }

        hospital.authorizedEmails.push({ email: email.toLowerCase(), role });
        await hospital.save();

        res.json({ success: true, message: `Access granted to ${email}` });
    } catch (err) {
        res.status(500).json({ message: err.message });
    }
});

router.post('/remove-staff', authMiddleware, roleMiddleware(['admin']), async (req, res) => {
    const { hospitalId, email } = req.body;
    try {
        if (mongoose.connection.readyState !== 1) {
            await localDb.ensureMasterSeeded();
            const hosp = await localDb.hospitals.findOne({ hospitalId });
            if (!hosp) return res.status(404).json({ message: 'Hospital hub not found' });
            const filtered = (hosp.authorizedEmails || []).filter(a => a.email !== email);
            await localDb.hospitals.update({ hospitalId }, { $set: { authorizedEmails: filtered } });
            await localDb.users.remove({ email, hospitalId }, { multi: true });
            return res.json({ success: true, message: `Access revoked for ${email}` });
        }
        const hospital = await Hospital.findOne({ hospitalId });
        if (!hospital) return res.status(404).json({ message: 'Hospital hub not found' });

        hospital.authorizedEmails = hospital.authorizedEmails.filter(a => a.email !== email);
        await hospital.save();

        // Also remove the user record if they've already logged in
        await User.deleteOne({ email, hospitalId });

        res.json({ success: true, message: `Access revoked for ${email}` });
    } catch (err) {
        res.status(500).json({ message: err.message });
    }
});

module.exports = router;
