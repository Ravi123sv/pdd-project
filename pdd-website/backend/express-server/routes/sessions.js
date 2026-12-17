const mongoose = require('mongoose');
const express = require('express');
const router = express.Router();
const Session = require('../models/Session');
const Patient = require('../models/Patient');
const localDb = require('../db_local');
const authMiddleware = require('../middleware/authMiddleware');

const isMongoReady = () => mongoose.connection.readyState === 1;

// Apply protection to all clinical session routes
router.use(authMiddleware);

async function resolvePatientObjectId(patientIdOrObjectId, hospitalId, patientName) {
  if (mongoose.Types.ObjectId.isValid(patientIdOrObjectId)) {
    return patientIdOrObjectId;
  }
  let patient = await Patient.findOne({ patientId: patientIdOrObjectId, hospitalId });
  if (!patient) {
    patient = await Patient.findOneAndUpdate(
      { patientId: patientIdOrObjectId },
      { $setOnInsert: { patientId: patientIdOrObjectId, name: patientName || `Patient ${patientIdOrObjectId}`, hospitalId, department: 'General' } },
      { upsert: true, new: true }
    );
  }
  return patient._id;
}

// Get all sessions for a hospital with patient and user details
router.get('/:hospitalId', async (req, res) => {
  try {
    if (req.user.hospitalId && req.user.hospitalId !== req.params.hospitalId) {
      return res.status(403).json({ message: 'Forbidden: Cross-hospital session access denied.' });
    }
    if (!isMongoReady()) {
      await localDb.ensureMasterSeeded();
      const sessions = await localDb.sessions.find({ hospitalId: req.params.hospitalId }).sort({ startTime: -1 });
      return res.json(sessions);
    }
    const sessions = await Session.find({ hospitalId: req.params.hospitalId })
      .populate('patient')
      .populate('technician', 'name email role')
      .sort({ startTime: -1 });
    res.json(sessions);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// Get ACTIVE sessions only (Dashboard feed)
router.get('/active/:hospitalId', async (req, res) => {
    try {
        if (req.user.hospitalId && req.user.hospitalId !== req.params.hospitalId) {
            return res.status(403).json({ message: 'Forbidden: Cross-hospital session access denied.' });
        }
        if (!isMongoReady()) {
            await localDb.ensureMasterSeeded();
            const sessions = await localDb.sessions.find({ hospitalId: req.params.hospitalId, status: 'active' }).limit(5);
            return res.json(sessions);
        }
        const sessions = await Session.find({ hospitalId: req.params.hospitalId, status: 'active' })
            .populate('patient', 'name patientId department')
            .limit(5);
        res.json(sessions);
    } catch (err) {
        res.status(500).json({ message: err.message });
    }
});

// Start new session / Commit session - with strict validation
router.post('/', async (req, res) => {
  const { patientId, patientName, technicianEmail, testType, startTime, durationSeconds, hospitalId } = req.body;

  if (!patientId || !hospitalId || !testType) {
    return res.status(400).json({ message: 'Validation Error: Incomplete clinical session data.' });
  }

  try {
    if (!isMongoReady()) {
      await localDb.ensureMasterSeeded();
      let patientDoc = await localDb.patients.findOne({ patientId, hospitalId });
      if (!patientDoc) {
        patientDoc = await localDb.patients.insert({
          patientId,
          name: patientName || `Patient ${patientId}`,
          hospitalId,
          department: 'General',
          createdAt: new Date()
        });
      }
      const created = await localDb.sessions.insert({
        patient: patientDoc,
        patientId,
        technician: { name: req.user.name || 'Practitioner', email: req.user.email || technicianEmail, role: req.user.role },
        technicianEmail: req.user.email || technicianEmail,
        technicianName: req.user.name,
        hospitalId,
        testType,
        quality: req.body.quality || 100,
        findings: req.body.findings,
        aiSummary: req.body.aiSummary,
        durationSeconds: durationSeconds || 0,
        startTime: startTime || new Date(),
        status: 'completed',
        waveformSnapshot: req.body.waveformSnapshot,
        annotations: req.body.annotations
      });
      req.app.get('io')?.emit('clinical_data_updated', { type: 'session', hospitalId, patientId });
      return res.status(201).json(created);
    }
    const resolvedPatientId = await resolvePatientObjectId(patientId, hospitalId, patientName);
    const techObjectId = mongoose.Types.ObjectId.isValid(req.user.id) ? req.user.id : undefined;

    const session = new Session({
      patient: resolvedPatientId,
      patientId: typeof patientId === 'string' ? patientId : undefined,
      ...(techObjectId ? { technician: techObjectId } : {}),
      technicianEmail: req.user.email || technicianEmail,
      technicianName: req.user.name,
      hospitalId,
      testType,
      quality: req.body.quality || 100,
      findings: req.body.findings,
      aiSummary: req.body.aiSummary,
      durationSeconds: durationSeconds || 0,
      startTime: startTime || new Date(),
      status: 'completed',
      waveformSnapshot: req.body.waveformSnapshot,
      annotations: req.body.annotations
    });

    const newSession = await session.save();
    req.app.get('io')?.emit('clinical_data_updated', { type: 'session', hospitalId, patientId });
    res.status(201).json(newSession);
  } catch (err) {
    console.error("[SESSIONS] Post Error:", err);
    res.status(400).json({ message: 'Failed to commit session to clinical atlas.' });
  }
});

/**
 * SQL Sync Proxy - Support for offline-first nodes
 */
router.post('/sync-session', async (req, res) => {
    try {
        const { patientId, patientName, hospitalId, startTime } = req.body;
        if (!patientId || !hospitalId) {
            return res.status(400).json({ message: 'Validation Error: patientId and hospitalId are required.' });
        }
        if (!isMongoReady()) {
            await localDb.ensureMasterSeeded();
            let patientDoc = await localDb.patients.findOne({ patientId, hospitalId });
            if (!patientDoc) {
                patientDoc = await localDb.patients.insert({
                    patientId,
                    name: patientName || `Patient ${patientId}`,
                    hospitalId,
                    department: 'General',
                    createdAt: new Date()
                });
            }
            const resolvedStart = startTime || new Date().toISOString();
            await localDb.sessions.update(
                { patientId, hospitalId, startTime: resolvedStart },
                { $set: { ...req.body, patient: patientDoc, startTime: resolvedStart, status: 'completed' } },
                { upsert: true }
            );
            req.app.get('io')?.emit('clinical_data_updated', { type: 'session', hospitalId, patientId });
            return res.json({ success: true });
        }
        const resolvedPatientId = await resolvePatientObjectId(patientId, hospitalId, patientName);
        await Session.findOneAndUpdate(
            { patientId, hospitalId, startTime },
            { ...req.body, patient: resolvedPatientId, status: 'completed' },
            { upsert: true, new: true }
        );
        req.app.get('io')?.emit('clinical_data_updated', { type: 'session', hospitalId, patientId });
        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ message: err.message });
    }
});

// Update session (e.g. adding AI summary later)
router.put('/:id', async (req, res) => {
    try {
        if (!isMongoReady()) {
            const existingLocal = await localDb.sessions.findOne({ _id: req.params.id });
            if (!existingLocal) return res.status(404).json({ message: 'Session not found.' });
            if (req.user.hospitalId && existingLocal.hospitalId !== req.user.hospitalId) {
                return res.status(403).json({ message: 'Forbidden: Cross-hospital modification denied.' });
            }
            await localDb.sessions.update({ _id: req.params.id }, { $set: req.body });
            const updatedLocal = await localDb.sessions.findOne({ _id: req.params.id });
            return res.json(updatedLocal);
        }
        const existing = await Session.findById(req.params.id);
        if (!existing) return res.status(404).json({ message: 'Session not found.' });
        if (req.user.hospitalId && existing.hospitalId !== req.user.hospitalId) {
            return res.status(403).json({ message: 'Forbidden: Cross-hospital modification denied.' });
        }
        const updated = await Session.findByIdAndUpdate(req.params.id, req.body, { new: true });
        res.json(updated);
    } catch (err) {
        res.status(400).json({ message: err.message });
    }
});

module.exports = router;
