const Datastore = require('nedb-promises');
const path = require('path');
const fs = require('fs');

const dataDir = path.join(__dirname, 'data');
if (!fs.existsSync(dataDir)) {
  fs.mkdirSync(dataDir, { recursive: true });
}

const db = {
  users: Datastore.create({ filename: path.join(dataDir, 'users.db'), autoload: true }),
  hospitals: Datastore.create({ filename: path.join(dataDir, 'hospitals.db'), autoload: true }),
  patients: Datastore.create({ filename: path.join(dataDir, 'patients.db'), autoload: true }),
  assets: Datastore.create({ filename: path.join(dataDir, 'assets.db'), autoload: true }),
  sessions: Datastore.create({ filename: path.join(dataDir, 'sessions.db'), autoload: true }),
  alerts: Datastore.create({ filename: path.join(dataDir, 'alerts.db'), autoload: true })
};

let seedPromise = null;

async function ensureMasterSeeded() {
  if (seedPromise) return seedPromise;
  seedPromise = (async () => {
    const existingHosp = await db.hospitals.findOne({ hospitalId: 'HOSP-MASTER' });
    if (existingHosp) return;

    await db.hospitals.insert({
      hospitalId: 'HOSP-MASTER',
      name: 'General Hospital',
      clinicalKey: 'NS-884920',
      adminEmail: 'admin@neurosignal.org',
      authorizedEmails: [
        { _id: 'auth-doc-1', email: 'doctor@clinic.com', role: 'doctor' },
        { _id: 'auth-tech-1', email: 'technician@hospital.org', role: 'technician' }
      ],
      subscriptionTier: 'enterprise',
      createdAt: new Date()
    });

    const p1 = await db.patients.insert({ patientId: 'MRN-1001', name: 'John Doe', age: 45, department: 'Cardiology', hospitalId: 'HOSP-MASTER', createdAt: new Date() });
    const p2 = await db.patients.insert({ patientId: 'MRN-1002', name: 'Jane Smith', age: 32, department: 'Neurology', hospitalId: 'HOSP-MASTER', createdAt: new Date() });
    await db.patients.insert({ patientId: 'MRN-1003', name: 'Robert Brown', age: 58, department: 'ICU', hospitalId: 'HOSP-MASTER', createdAt: new Date() });

    const tech = await db.users.insert({
      email: 'tech@hospital.org',
      name: 'John Tech',
      role: 'technician',
      userType: 'hospital',
      hospitalId: 'HOSP-MASTER',
      clinicalKey: 'NS-884920'
    });

    const sampleEcgWave = Array.from({ length: 100 }, (_, i) => {
      const phase = (i % 25) / 25;
      if (phase > 0.35 && phase < 0.45) return 32 * Math.sin(((phase - 0.35) / 0.1) * Math.PI);
      return Math.sin(i * 0.4) * 3;
    });
    const sampleEegWave = Array.from({ length: 100 }, (_, i) => 6 * Math.sin(i * 0.5) + 2.5 * Math.cos(i * 1.1));

    await db.sessions.insert([
      {
        patient: p1,
        patientId: p1.patientId,
        technician: { _id: tech._id, name: tech.name, email: tech.email, role: tech.role },
        hospitalId: 'HOSP-MASTER',
        testType: 'ECG',
        quality: 98,
        findings: 'Normal sinus rhythm. Slight artifact in lead V1.',
        durationSeconds: 120,
        startTime: new Date(Date.now() - 86400000),
        waveformSnapshot: sampleEcgWave,
        status: 'completed'
      },
      {
        patient: p2,
        patientId: p2.patientId,
        technician: { _id: tech._id, name: tech.name, email: tech.email, role: tech.role },
        hospitalId: 'HOSP-MASTER',
        testType: 'EEG',
        quality: 92,
        findings: 'Alpha wave dominance in occipital leads. No seizure activity noted.',
        durationSeconds: 300,
        startTime: new Date(Date.now() - 172800000),
        waveformSnapshot: sampleEegWave,
        status: 'completed'
      }
    ]);

    await db.assets.insert([
      { name: 'ECG Lead Set (12)', status: 'ACTIVE', type: 'success', icon: 'cable', hospitalId: 'HOSP-MASTER' },
      { name: 'EEG Cap (M)', status: 'IN USE', type: 'primary', icon: 'psychology', hospitalId: 'HOSP-MASTER' },
      { name: 'Conductive Gel', status: 'LOW STOCK', type: 'warning', icon: 'opacity', hospitalId: 'HOSP-MASTER' }
    ]);

    await db.alerts.insert([
      {
        hospitalId: 'HOSP-MASTER',
        type: 'system',
        title: 'CLINICAL HUB ONLINE',
        body: 'NeuroSignal Institutional Hub synchronized with resilient local vault.',
        category: 'SYSTEM',
        timestamp: new Date(),
        isRead: false
      },
      {
        hospitalId: 'HOSP-MASTER',
        type: 'warning',
        title: 'ELECTRODE IMPEDANCE CHECK',
        body: 'Routine calibration scheduled for EEG Cap (M) in Neurology Bay 02.',
        category: 'CLINICAL',
        patientId: 'MRN-1002',
        timestamp: new Date(),
        isRead: false
      }
    ]);
  })();
  return seedPromise;
}

module.exports = { ...db, ensureMasterSeeded };
