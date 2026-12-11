const express = require('express');
const mongoose = require('mongoose');
const router = express.Router();
const Alert = require('../models/Alert');
const localDb = require('../db_local');
const authMiddleware = require('../middleware/authMiddleware');
const roleMiddleware = require('../middleware/roleMiddleware');

const isMongoReady = () => mongoose.connection.readyState === 1;

// Protect all alert routes
router.use(authMiddleware);

// Get all alerts for a hospital
router.get('/:hospitalId', async (req, res) => {
  try {
    if (req.user.hospitalId && req.user.hospitalId !== req.params.hospitalId) {
      return res.status(403).json({ message: 'Forbidden: Cross-hospital alert access denied.' });
    }
    if (!isMongoReady()) {
      await localDb.ensureMasterSeeded();
      const alerts = await localDb.alerts.find({ hospitalId: req.params.hospitalId }).sort({ timestamp: -1 }).limit(50);
      return res.json(alerts);
    }
    const alerts = await Alert.find({ hospitalId: req.params.hospitalId })
      .sort({ timestamp: -1 })
      .limit(50);
    res.json(alerts);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// Create a manual alert (e.g. Red Alert)
router.post('/', async (req, res) => {
  try {
    if (!isMongoReady()) {
      await localDb.ensureMasterSeeded();
      const created = await localDb.alerts.insert({ ...req.body, timestamp: new Date(), isRead: false });
      return res.status(201).json(created);
    }
    const alert = new Alert({
        ...req.body,
        timestamp: new Date()
    });
    const newAlert = await alert.save();
    res.status(201).json(newAlert);
  } catch (err) {
    res.status(400).json({ message: err.message });
  }
});

// Mark all as read
router.post('/read-all/:hospitalId', async (req, res) => {
    try {
        if (!isMongoReady()) {
            await localDb.alerts.update({ hospitalId: req.params.hospitalId, isRead: false }, { $set: { isRead: true } }, { multi: true });
            return res.json({ success: true });
        }
        await Alert.updateMany({ hospitalId: req.params.hospitalId, isRead: false }, { isRead: true });
        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ message: err.message });
    }
});

// Clear history - Admin Only
router.delete('/:hospitalId', roleMiddleware(['admin']), async (req, res) => {
    try {
        if (!isMongoReady()) {
            await localDb.alerts.remove({ hospitalId: req.params.hospitalId }, { multi: true });
            return res.json({ success: true });
        }
        await Alert.deleteMany({ hospitalId: req.params.hospitalId });
        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ message: err.message });
    }
});

module.exports = router;
