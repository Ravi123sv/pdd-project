import axios from 'axios';

// Environment-aware API resolution
const getApiBaseUrl = () => {
  // 1. Explicit environment variable override
  if (process.env.NEXT_PUBLIC_API_URL) return process.env.NEXT_PUBLIC_API_URL;

  // 2. Runtime hostname intelligence (browser local dev/preview vs GitHub Pages/Capacitor)
  if (typeof window !== 'undefined') {
    const isLocal = window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1';
    const isCapacitor = !!(window as any).Capacitor?.isNativePlatform?.();
    if (isLocal && !isCapacitor) {
      return 'http://localhost:5000/api';
    }
    return 'https://neurosignal-clinical-hub.onrender.com/api';
  }

  return process.env.NODE_ENV === 'production'
    ? 'https://neurosignal-clinical-hub.onrender.com/api'
    : 'http://localhost:5000/api';
};

const API_BASE_URL = getApiBaseUrl();
const GO_BASE_URL = process.env.NEXT_PUBLIC_GO_API_URL || 'http://localhost:8081/api';

export const apiClient = axios.create({
  baseURL: API_BASE_URL,
  timeout: 65000, // Accommodate cloud cold-start spin-up (30-55s)
  headers: {
    'Content-Type': 'application/json',
  },
});

export const goClient = axios.create({
  baseURL: GO_BASE_URL,
  timeout: 5000,
});

// Auth Interceptor
apiClient.interceptors.request.use((config) => {
  if (typeof window !== 'undefined') {
    const session = localStorage.getItem('user_session');
    if (session) {
      try {
        const { token } = JSON.parse(session);
        if (token) {
          config.headers.Authorization = `Bearer ${token}`;
        }
      } catch (e) {
        console.error("Auth Interceptor Error", e);
      }
    }
  }
  return config;
});

// Response Interceptor
apiClient.interceptors.response.use(
  (response) => response,
  (error) => {
    if (error.response?.status === 401 && typeof window !== 'undefined') {
      // Only force re-login when an authenticated JWT session existed and expired
      let hasToken = false;
      try {
        const raw = localStorage.getItem('user_session');
        hasToken = Boolean(raw && JSON.parse(raw)?.token);
      } catch {}
      if (hasToken) {
        localStorage.removeItem('user_session');
        const prefix = window.location.pathname.startsWith('/pdd-project') ? '/pdd-project' : '';
        window.location.href = `${prefix}/auth/login/`;
      }
    }
    console.error('API Error:', error.response?.data || error.message);
    return Promise.reject(error);
  }
);

// Specific API Mappings matching Flutter services
export const api = {
  auth: {
    loginWithKey: async (clinicalKey: string, email: string) => {
      try {
        return await apiClient.post('/auth/login-key', { clinicalKey, email });
      } catch (err: any) {
        if (!err?.response) {
          // Single automatic retry on cold-start/network drop
          return await apiClient.post('/auth/login-key', { clinicalKey, email });
        }
        throw err;
      }
    },
    firebaseLogin: (idToken: string) => apiClient.post('/auth/firebase-login', { idToken }),
    otpLogin: (email: string, otp: string) => apiClient.post('/auth/otp-login', { email, otp }),
    registerHospital: (data: any) => apiClient.post('/auth/register-hospital', data),
    getProfile: (uid: string) => apiClient.get(`/auth/profile/${uid}`),
    getTeam: (hospitalId: string) => apiClient.get(`/auth/hospital-team/${hospitalId}`),
    authorizeStaff: (hospitalId: string, email: string, role: string) => apiClient.post('/auth/authorize-staff', { hospitalId, email, role }),
    removeStaff: (hospitalId: string, email: string) => apiClient.post('/auth/remove-staff', { hospitalId, email }),
  },
  system: {
    seed: (hospitalId: string) => apiClient.post('/seed', { hospitalId }),
    health: () => apiClient.get('/health'),
  },
  assets: {
    getAll: (hospitalId: string) => apiClient.get(`/assets/${hospitalId}`),
    reportMalfunction: (id: string, data: any) => apiClient.post(`/assets/malfunction/${id}`, data),
  },
  patients: {
    getAll: (hospitalId: string) => apiClient.get(`/patients/${hospitalId}`),
    syncSQL: (data: any) => apiClient.post('/patients/sync-sql', data),
  },
  signals: {
    stream: (data: any) => goClient.post('/go/stream', data),
    analyze: (data: any) => apiClient.post('/signals/analyze', data),
    analyzeAi: (data: any) => apiClient.post('/signals/analyze-ai', data),
    ingestAi: (data: any) => apiClient.post('/signals/ingest-ai', data),
    chatbot: (messages: any) => apiClient.post('/signals/chatbot', { messages }),
  },
  otp: {
    send: (email: string, name: string) => apiClient.post('/otp/send', { email, name }),
    verify: (email: string, otp: string) => apiClient.post('/otp/verify', { email, otp }),
  },
  alerts: {
    getAll: (hospitalId: string) => apiClient.get(`/alerts/${hospitalId}`),
    create: (data: any) => apiClient.post('/alerts', data),
    readAll: (hospitalId: string) => apiClient.post(`/alerts/read-all/${hospitalId}`),
    clear: (hospitalId: string) => apiClient.delete(`/alerts/${hospitalId}`),
  },
  qa: {
    getSummary: () => apiClient.get('/qa/audit-summary'),
    getLog: () => apiClient.get('/qa/audit-log'),
  },
  sessions: {
    getAll: (hospitalId: string) => apiClient.get(`/sessions/${hospitalId}`),
    getActive: (hospitalId: string) => apiClient.get(`/sessions/active/${hospitalId}`),
    create: (data: any) => apiClient.post('/sessions', data),
    syncSessionSQL: (data: any) => apiClient.post('/sessions/sync-session', data),
    update: (id: string, data: any) => apiClient.put(`/sessions/${id}`, data),
  },
  payments: {
    getStatus: () => apiClient.get('/payments/status'),
    createCheckoutSession: (priceId: string, email: string, hospitalId?: string) =>
      apiClient.post('/payments/create-checkout-session', { priceId, email, hospitalId }),
    contactSales: (data: { hospitalName: string; domain: string; capacity: string }) =>
      apiClient.post('/payments/contact-sales', data),
  }
};
