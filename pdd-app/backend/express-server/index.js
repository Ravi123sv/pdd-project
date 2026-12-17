require('dotenv').config();
const express = require('express');
const mongoose = require('mongoose');
const http = require('http');
const { Server } = require('socket.io');
const cors = require('cors');

console.log("[BOOT] Node Process Initialized");

// Global Crash Handler (Red-Team Monitoring)
process.on('unhandledRejection', (reason, promise) => {
  console.error('[CRITICAL] Unhandled Rejection at:', promise, 'reason:', reason);
});
process.on('uncaughtException', (err) => {
  console.error('[CRITICAL] Uncaught Exception thrown:', err);
});

// SECURITY: Early verify of production secrets
if (process.env.NODE_ENV === 'production' && !process.env.JWT_SECRET) {
    console.error("[BOOT] CRITICAL FAILURE: JWT_SECRET environment variable is missing. Authentication will fail.");
}

const ALLOWED_ORIGINS = [
  'https://ravi123sv.github.io',
  'http://localhost:3000',
  'http://127.0.0.1:3000',
  'http://localhost:3001',
  'https://localhost',
  'http://localhost',
  'capacitor://localhost',
  ...(process.env.CORS_ORIGINS ? process.env.CORS_ORIGINS.split(',').map(s => s.trim()) : [])
];

const corsOptions = {
  origin: (origin, callback) => {
    if (!origin || ALLOWED_ORIGINS.includes(origin)) {
      return callback(null, true);
    }
    return callback(null, false);
  },
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization'],
  credentials: true
};

const app = express();
app.disable('x-powered-by');
const server = http.createServer(app);
const io = new Server(server, {
  cors: {
    origin: ALLOWED_ORIGINS,
    methods: ['GET', 'POST']
  }
});
app.set('io', io);

// Security Headers Middleware
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('X-XSS-Protection', '1; mode=block');
  next();
});

app.use(cors(corsOptions));
app.use(express.json({ limit: '10mb' }));

// Lightweight Auth Rate Limiter (60 req/min per IP)
const authRateMap = new Map();
app.use('/api/auth', (req, res, next) => {
  const ip = req.ip || req.connection?.remoteAddress || 'unknown';
  const now = Date.now();
  const entry = authRateMap.get(ip) || { count: 0, resetAt: now + 60000 };
  if (now > entry.resetAt) {
    entry.count = 0;
    entry.resetAt = now + 60000;
  }
  entry.count += 1;
  authRateMap.set(ip, entry);
  if (entry.count > 60) {
    return res.status(429).json({ message: 'Too many authentication attempts. Please wait a minute.' });
  }
  next();
});

let lastDbError = null;

// Clinical Health Node
app.get('/api/health', (req, res) => {
    const isConnected = mongoose.connection.readyState === 1;
    const dbState = isConnected ? 'Connected' : 'Fallback (Local Vault)';
    res.json({
        status: 'Operational',
        db: dbState,
        dbMode: isConnected ? 'mongodb' : 'nedb-fallback',
        ...(isConnected ? {} : { dbReason: lastDbError || 'Waiting for external database handshake' }),
        node: process.env.NODE_ENV || 'production',
        timestamp: new Date()
    });
});

app.get('/', (req, res) => {
  res.send('NeuroSignal Clinical Hub v4.0 Online (Hardened Boot)');
});

// Database Connection Logic (Resilient)
const MONGO_URI = process.env.MONGO_URI;

if (!MONGO_URI || MONGO_URI.includes('password_placeholder')) {
    lastDbError = 'Database connection string not configured';
    console.warn('[BOOT] External database URI not configured; using resilient NeDB local vault.');
} else {
    console.log("[BOOT] Establishing Database Link...");
    mongoose.connect(MONGO_URI, { serverSelectionTimeoutMS: 8000 })
      .then(() => {
        lastDbError = null;
        console.log('[BOOT] NeuroSignal Hub: Clinical Atlas Node Online');
      })
      .catch(err => {
        lastDbError = (err && err.message ? err.message : 'Database connection error').replace(/mongodb(\+srv)?:\/\/[^@]+@/gi, 'mongodb$1://***@');
        console.error('[BOOT] CRITICAL: Database Handshake Failed:', lastDbError);
      });
}

// Import & Use Routes
console.log("[BOOT] Mounting Clinical Modules...");
try {
    const assetRoutes = require('./routes/assets');
    const patientRoutes = require('./routes/patients');
    const authRoutes = require('./routes/auth');
    const seedRoutes = require('./routes/seed');
    const signalRoutes = require('./routes/signals');
    const otpRoutes = require('./routes/otp');
    const sessionRoutes = require('./routes/sessions');
    const paymentRoutes = require('./routes/payments');
    const alertRoutes = require('./routes/alerts');
    const qaRoutes = require('./routes/qa');

    app.use('/api/assets', assetRoutes);
    app.use('/api/patients', patientRoutes);
    app.use('/api/auth', authRoutes);
    app.use('/api/seed', seedRoutes);
    app.use('/api/signals', signalRoutes);
    app.use('/api/otp', otpRoutes);
    app.use('/api/sessions', sessionRoutes);
    app.use('/api/payments', paymentRoutes);
    app.use('/api/alerts', alertRoutes);
    app.use('/api/qa', qaRoutes);
    console.log("[BOOT] Clinical Modules Mounted Successfully");
} catch (e) {
    console.error("[BOOT] CRITICAL: Module Mounting Failed:", e.message);
}

// WebSocket Unit Handshake
io.on('connection', (socket) => {
  console.log('Clinical Node Joined:', socket.id);
  socket.on('join_channel', (channel) => {
    if (channel) socket.join(channel);
  });
  socket.on('broadcast_signal', (data) => {
    if (data?.channel) socket.to(data.channel).emit('receive_signal', data);
  });
  socket.on('send_message', (data) => {
    if (data?.channel) io.to(data.channel).emit('receive_message', data);
  });
  socket.on('trigger_red_alert', (data) => {
    const payload = { ...data, channel: 'RED_ALERT', timestamp: new Date().toISOString() };
    io.emit('receive_red_alert', payload);
    io.emit('receive_message', payload);
  });
  socket.on('disconnect', () => console.log('Clinical Node Disconnected'));
});

// Error Handling
app.use((err, req, res, next) => {
  console.error(`[RUNTIME ERROR] ${new Date().toISOString()}:`, err.stack);
  res.status(500).json({ error: 'Internal Hub Error', message: err.message });
});

// Port Binding (Render standard)
const PORT = process.env.PORT || 10000;
server.listen(PORT, '0.0.0.0', () => {
  console.log(`[BOOT] TITANIUM HUB: Institutional Node Online on port ${PORT}`);
  console.log(`[BOOT] Environment: ${process.env.NODE_ENV || 'production'}`);
  console.log(`[BOOT] Database Status: ${mongoose.connection.readyState === 1 ? 'READY' : 'PENDING'}`);
});
