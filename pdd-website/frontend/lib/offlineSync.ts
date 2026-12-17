import { openDB } from 'idb';
import { api } from './api/client';

const DB_NAME = 'NeuroSignal_Offline_DB';
const STORE_NAME = 'pending_sync';
const PATIENTS_CACHE_KEY = 'ns_local_patients_v1';
const SESSIONS_CACHE_KEY = 'ns_local_sessions_v1';

const notifyDataUpdated = () => {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event('clinical_data_updated'));
  }
};

export const saveLocalPatient = (patient: {
  id?: string;
  patientId?: string;
  name: string;
  age?: number | string;
  department?: string;
  hospitalId: string;
}) => {
  if (typeof window === 'undefined') return;
  try {
    const raw = localStorage.getItem(PATIENTS_CACHE_KEY);
    const list: any[] = raw ? JSON.parse(raw) : [];
    const pid = patient.patientId || patient.id || '';
    const record = {
      _id: `local-pat-${pid}`,
      patientId: pid,
      name: patient.name,
      age: Number(patient.age) || 0,
      department: patient.department || 'General',
      hospitalId: patient.hospitalId,
      createdAt: new Date().toISOString()
    };
    const filtered = list.filter((p) => !(p.patientId === pid && p.hospitalId === patient.hospitalId));
    filtered.unshift(record);
    localStorage.setItem(PATIENTS_CACHE_KEY, JSON.stringify(filtered.slice(0, 200)));
    notifyDataUpdated();
  } catch { /* ignore storage quota errors */ }
};

export const getLocalPatients = (hospitalId: string): any[] => {
  if (typeof window === 'undefined' || !hospitalId) return [];
  try {
    const raw = localStorage.getItem(PATIENTS_CACHE_KEY);
    const list: any[] = raw ? JSON.parse(raw) : [];
    return list.filter((p) => p.hospitalId === hospitalId);
  } catch {
    return [];
  }
};

export const mergePatients = (remote: any[], hospitalId: string): any[] => {
  const local = getLocalPatients(hospitalId);
  const byKey = new Map<string, any>();
  remote.forEach((p) => byKey.set(p.patientId || p._id, p));
  local.forEach((p) => {
    const k = p.patientId || p._id;
    if (!byKey.has(k)) byKey.set(k, p);
  });
  return Array.from(byKey.values());
};

export const saveLocalSession = (session: any) => {
  if (typeof window === 'undefined') return;
  try {
    const raw = localStorage.getItem(SESSIONS_CACHE_KEY);
    const list: any[] = raw ? JSON.parse(raw) : [];
    const startTimeIso = session.startTime instanceof Date
      ? session.startTime.toISOString()
      : (session.startTime || new Date().toISOString());
    const record = {
      ...session,
      _id: session._id || `local-sess-${session.patientId}-${Date.now()}`,
      startTime: startTimeIso,
      status: 'completed',
      patient: session.patient || {
        _id: `local-pat-${session.patientId}`,
        patientId: session.patientId,
        name: session.patientName || `Patient ${session.patientId}`,
        hospitalId: session.hospitalId
      }
    };
    const filtered = list.filter((s) => !(s.patientId === record.patientId && s.startTime === record.startTime));
    filtered.unshift(record);
    localStorage.setItem(SESSIONS_CACHE_KEY, JSON.stringify(filtered.slice(0, 200)));
    notifyDataUpdated();
  } catch { /* ignore storage quota errors */ }
};

export const getLocalSessions = (hospitalId: string): any[] => {
  if (typeof window === 'undefined' || !hospitalId) return [];
  try {
    const raw = localStorage.getItem(SESSIONS_CACHE_KEY);
    const list: any[] = raw ? JSON.parse(raw) : [];
    return list.filter((s) => s.hospitalId === hospitalId);
  } catch {
    return [];
  }
};

export const mergeSessions = (remote: any[], hospitalId: string): any[] => {
  const local = getLocalSessions(hospitalId);
  const byKey = new Map<string, any>();
  remote.forEach((s) => byKey.set(`${s.patientId || s.patient?.patientId}:${new Date(s.startTime).getTime()}`, s));
  local.forEach((s) => {
    const k = `${s.patientId || s.patient?.patientId}:${new Date(s.startTime).getTime()}`;
    if (!byKey.has(k)) byKey.set(k, s);
  });
  return Array.from(byKey.values()).sort(
    (a, b) => new Date(b.startTime).getTime() - new Date(a.startTime).getTime()
  );
};

export const initDB = async () => {
  return openDB(DB_NAME, 1, {
    upgrade(db) {
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'id', autoIncrement: true });
      }
    },
  });
};

export const queueForSync = async (type: string, data: any) => {
  if (type === 'PATIENT_ADMISSION') saveLocalPatient(data);
  if (type === 'SESSION_DATA') saveLocalSession(data);

  const db = await initDB();
  await db.add(STORE_NAME, {
    type,
    data,
    timestamp: new Date().toISOString(),
  });

  if (navigator.onLine) {
    syncAll();
  }
};

let syncingNow = false;
export const syncAll = async () => {
  if (syncingNow || typeof window === 'undefined') return;
  // Require real session token before attempting protected sync endpoints
  let hasToken = false;
  try {
    const raw = localStorage.getItem('user_session');
    hasToken = Boolean(raw && JSON.parse(raw)?.token);
  } catch { /* ignore */ }
  if (!hasToken) return;

  syncingNow = true;
  try {
    const db = await initDB();
    const items = await db.getAll(STORE_NAME);
    for (const item of items) {
      try {
        if (item.type === 'PATIENT_ADMISSION') {
          await api.patients.syncSQL(item.data);
        } else if (item.type === 'SESSION_DATA') {
          await api.sessions.syncSessionSQL(item.data);
        }
        await db.delete(STORE_NAME, item.id);
      } catch (error) {
        console.error(`Failed to sync item ${item.id}`, error);
      }
    }
    if (items.length > 0) notifyDataUpdated();
  } finally {
    syncingNow = false;
  }
};

if (typeof window !== 'undefined') {
  window.addEventListener('online', syncAll);
}
