const express = require('express');
const mongoose = require('mongoose');
const router = express.Router();
const Patient = require('../models/Patient');
const localDb = require('../db_local');
const authMiddleware = require('../middleware/authMiddleware');

const isMongoReady = () => mongoose.connection.readyState === 1;

// Apply protection to all clinical patient routes
router.use(authMiddleware);

// Get all patients for a hospital
router.get('/:hospitalId', async (req, res) => {
  try {
    if (req.user.hospitalId && req.user.hospitalId !== req.params.hospitalId) {
      return res.status(403).json({ message: 'Forbidden: Cross-hospital registry access denied.' });
    }
    if (!isMongoReady()) {
      await localDb.ensureMasterSeeded();
      const patients = await localDb.patients.find({ hospitalId: req.params.hospitalId });
      return res.json(patients);
    }
    const patients = await Patient.find({ hospitalId: req.params.hospitalId });
    res.json(patients);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// Add new patient (Admission) - with Red-Team Validation
router.post('/', async (req, res) => {
  const { patientId, name, age, department, hospitalId } = req.body;

  // 1. Structural Validation
  if (!patientId || !name || !age || !hospitalId) {
    return res.status(400).json({ message: 'Validation Error: Missing required clinical fields.' });
  }

  // 2. Data Integrity Checks
  if (name.length < 2 || name.length > 100) {
    return res.status(400).json({ message: 'Validation Error: Invalid patient name length.' });
  }

  const numericAge = parseInt(age);
  if (isNaN(numericAge) || numericAge < 0 || numericAge > 150) {
    return res.status(400).json({ message: 'Validation Error: Physiological age out of range (0-150).' });
  }

  try {
    if (!isMongoReady()) {
      await localDb.ensureMasterSeeded();
      const existing = await localDb.patients.findOne({ patientId, hospitalId });
      if (existing) {
        return res.status(409).json({ message: 'Conflict: MRN already registered in this clinical node.' });
      }
      const created = await localDb.patients.insert({
        patientId,
        name,
        age: numericAge,
        department: department || 'General',
        hospitalId,
        createdAt: new Date()
      });
      req.app.get('io')?.emit('clinical_data_updated', { type: 'patient', hospitalId, patientId });
      return res.status(201).json(created);
    }

    // 3. Collision Check
    const existing = await Patient.findOne({ patientId, hospitalId });
    if (existing) {
        return res.status(409).json({ message: 'Conflict: MRN already registered in this clinical node.' });
    }

    const patient = new Patient({
        patientId,
        name,
        age: numericAge,
        department: department || 'General',
        hospitalId,
    });
    const newPatient = await patient.save();
    req.app.get('io')?.emit('clinical_data_updated', { type: 'patient', hospitalId, patientId });
    res.status(201).json(newPatient);
  } catch (err) {
    res.status(400).json({ message: 'Data persistence error. Check database handshake.' });
  }
});

// SQL Sync Proxy logic
router.post('/sync-sql', async (req, res) => {
    const { id, name, age, hospitalId } = req.body;
    try {
        if (!isMongoReady()) {
            await localDb.ensureMasterSeeded();
            await localDb.patients.update(
                { patientId: id },
                { $set: { patientId: id, name, age, hospitalId } },
                { upsert: true }
            );
            req.app.get('io')?.emit('clinical_data_updated', { type: 'patient', hospitalId, patientId: id });
            return res.json({ success: true });
        }
        await Patient.findOneAndUpdate(
            { patientId: id },
            { name, age, hospitalId },
            { upsert: true, new: true }
        );
        req.app.get('io')?.emit('clinical_data_updated', { type: 'patient', hospitalId, patientId: id });
        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ message: err.message });
    }
});

module.exports = router;
