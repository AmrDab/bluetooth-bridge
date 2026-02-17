const express = require('express');
const http = require('http');
const WebSocket = require('ws');
const cors = require('cors');
const { v4: uuidv4 } = require('uuid');
const jwt = require('jsonwebtoken');
const rateLimit = require('express-rate-limit');
const helmet = require('helmet');

const app = express();
const server = http.createServer(app);
const wss = new WebSocket.Server({ server });

// Security middleware
app.use(helmet());
app.use(express.json({ limit: '10mb' }));

// Rate limiting
const limiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 100, // limit each IP to 100 requests per windowMs
  message: 'Too many requests from this IP'
});
app.use(limiter);

// Stricter rate limit for session creation
const createSessionLimiter = rateLimit({
  windowMs: 60 * 60 * 1000, // 1 hour
  max: 10,
  message: 'Too many sessions created from this IP'
});

// CORS configuration
const corsOptions = {
  origin: process.env.CORS_ORIGIN || 'http://localhost',
  methods: ['GET', 'POST'],
  allowedHeaders: ['Content-Type', 'Authorization']
};
app.use(cors(corsOptions));

const JWT_SECRET = process.env.JWT_SECRET || 'change-this-in-production';

// Store active sessions with audit logging
const sessions = new Map();
const auditLog = [];

function logAudit(action, sessionId, details = {}) {
  auditLog.push({
    timestamp: new Date().toISOString(),
    action,
    sessionId,
    details,
    ip: details.ip || 'unknown'
  });
  
  // Keep only last 1000 entries
  if (auditLog.length > 1000) {
    auditLog.shift();
  }
}

// JWT verification middleware
function authenticateToken(req, res, next) {
  const authHeader = req.headers['authorization'];
  const token = authHeader && authHeader.split(' ')[1];
  
  if (!token) {
    return res.status(401).json({ error: 'Access token required' });
  }
  
  jwt.verify(token, JWT_SECRET, (err, user) => {
    if (err) {
      return res.status(403).json({ error: 'Invalid token' });
    }
    req.user = user;
    next();
  });
}

// Session timeout (30 minutes)
const SESSION_TIMEOUT = 30 * 60 * 1000;

// Clean up expired sessions
setInterval(() => {
  const now = Date.now();
  for (const [id, session] of sessions.entries()) {
    if (now - session.lastActivity > SESSION_TIMEOUT) {
      if (session.ws) {
        session.ws.close();
      }
      sessions.delete(id);
      logAudit('SESSION_TIMEOUT', id);
    }
  }
}, 60000); // Check every minute

// ==================== REST API ====================

// Create session (public, but rate limited)
app.post('/api/sessions', createSessionLimiter, (req, res) => {
  const sessionId = uuidv4();
  const apiKey = jwt.sign({ sessionId, createdAt: Date.now() }, JWT_SECRET, { expiresIn: '24h' });
  
  const session = {
    id: sessionId,
    name: req.body.name || 'Unnamed Session',
    status: 'waiting',
    createdAt: Date.now(),
    lastActivity: Date.now(),
    ws: null,
    devices: new Map(),
    pendingCommands: new Map(),
    commandHistory: [],
    ip: req.ip
  };
  
  sessions.set(sessionId, session);
  logAudit('SESSION_CREATED', sessionId, { ip: req.ip });
  
  res.json({
    sessionId,
    apiKey,
    websocketUrl: `ws://${req.headers.host}/ws/${sessionId}`,
    expiresIn: '24h'
  });
});

// Get sessions (authenticated)
app.get('/api/sessions', authenticateToken, (req, res) => {
  const activeSessions = Array.from(sessions.values()).map(s => ({
    id: s.id,
    name: s.name,
    status: s.status,
    createdAt: s.createdAt,
    deviceCount: s.devices.size
  }));
  res.json(activeSessions);
});

// Scan for devices (authenticated)
app.post('/api/sessions/:sessionId/scan', authenticateToken, async (req, res) => {
  const session = sessions.get(req.params.sessionId);
  
  if (!session) {
    return res.status(404).json({ error: 'Session not found' });
  }
  
  if (req.user.sessionId !== session.id) {
    return res.status(403).json({ error: 'Unauthorized' });
  }
  
  if (session.status !== 'active') {
    return res.status(400).json({ error: 'Session not active' });
  }
  
  // Limit scan frequency
  if (session.lastScan && Date.now() - session.lastScan < 5000) {
    return res.status(429).json({ error: 'Scan rate limited. Wait 5 seconds.' });
  }
  session.lastScan = Date.now();
  session.lastActivity = Date.now();
  
  const commandId = uuidv4();
  const timeout = 10000;
  
  logAudit('DEVICE_SCAN', session.id, { filters: req.body.filters });
  
  session.ws.send(JSON.stringify({
    type: 'SCAN_DEVICES',
    commandId,
    timeout,
    filters: req.body.filters || []
  }));
  
  try {
    const devices = await waitForResponse(session, commandId, timeout + 2000);
    res.json({ devices });
  } catch (err) {
    res.status(504).json({ error: 'Scan timeout' });
  }
});

// Connect to device (authenticated)
app.post('/api/sessions/:sessionId/connect', authenticateToken, async (req, res) => {
  const { deviceId } = req.body;
  const session = sessions.get(req.params.sessionId);
  
  if (!session || req.user.sessionId !== session.id) {
    return res.status(403).json({ error: 'Unauthorized' });
  }
  
  // Limit connections per session
  if (session.devices.size >= 5) {
    return res.status(429).json({ error: 'Maximum 5 devices per session' });
  }
  
  session.lastActivity = Date.now();
  
  const commandId = uuidv4();
  session.ws.send(JSON.stringify({
    type: 'CONNECT_DEVICE',
    commandId,
    deviceId
  }));
  
  try {
    const result = await waitForResponse(session, commandId, 10000);
    
    if (result.success) {
      session.devices.set(result.device.id, result.device);
      logAudit('DEVICE_CONNECT', session.id, { deviceId: result.device.id, deviceName: result.device.name });
    }
    
    res.json(result);
  } catch (err) {
    res.status(504).json({ error: 'Connection timeout' });
  }
});

// Read characteristic (authenticated)
app.post('/api/sessions/:sessionId/read', authenticateToken, async (req, res) => {
  const { deviceId, serviceUuid, characteristicUuid } = req.body;
  const session = sessions.get(req.params.sessionId);
  
  if (!session || req.user.sessionId !== session.id) {
    return res.status(403).json({ error: 'Unauthorized' });
  }
  
  // Validate UUIDs
  const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  if (!uuidRegex.test(serviceUuid) && !serviceUuid.match(/^[a-z_]+$/)) {
    return res.status(400).json({ error: 'Invalid service UUID' });
  }
  
  session.lastActivity = Date.now();
  
  const commandId = uuidv4();
  session.ws.send(JSON.stringify({
    type: 'READ_CHARACTERISTIC',
    commandId,
    deviceId,
    serviceUuid,
    characteristicUuid
  }));
  
  try {
    const result = await waitForResponse(session, commandId, 5000);
    logAudit('CHARACTERISTIC_READ', session.id, { deviceId, serviceUuid, characteristicUuid });
    res.json(result);
  } catch (err) {
    res.status(504).json({ error: 'Read timeout' });
  }
});

// Write characteristic (authenticated)
app.post('/api/sessions/:sessionId/write', authenticateToken, async (req, res) => {
  const { deviceId, serviceUuid, characteristicUuid, data } = req.body;
  const session = sessions.get(req.params.sessionId);
  
  if (!session || req.user.sessionId !== session.id) {
    return res.status(403).json({ error: 'Unauthorized' });
  }
  
  // Validate data size
  if (!data || data.length > 512) {
    return res.status(400).json({ error: 'Invalid data (max 512 bytes)' });
  }
  
  session.lastActivity = Date.now();
  
  const commandId = uuidv4();
  session.ws.send(JSON.stringify({
    type: 'WRITE_CHARACTERISTIC',
    commandId,
    deviceId,
    serviceUuid,
    characteristicUuid,
    data
  }));
  
  try {
    const result = await waitForResponse(session, commandId, 5000);
    logAudit('CHARACTERISTIC_WRITE', session.id, { deviceId, serviceUuid, characteristicUuid, dataSize: data.length });
    res.json(result);
  } catch (err) {
    res.status(504).json({ error: 'Write timeout' });
  }
});

// Get audit log (authenticated, last 100 entries)
app.get('/api/sessions/:sessionId/audit', authenticateToken, (req, res) => {
  const session = sessions.get(req.params.sessionId);
  
  if (!session || req.user.sessionId !== session.id) {
    return res.status(403).json({ error: 'Unauthorized' });
  }
  
  const sessionAudit = auditLog
    .filter(entry => entry.sessionId === session.id)
    .slice(-100);
  
  res.json({ audit: sessionAudit });
});

// ==================== WEBSOCKET ====================

wss.on('connection', (ws, req) => {
  const sessionId = req.url.split('/').pop();
  const session = sessions.get(sessionId);
  
  if (!session) {
    ws.close(1008, 'Invalid session');
    return;
  }
  
  session.ws = ws;
  session.status = 'active';
  session.lastActivity = Date.now();
  
  console.log(`Session ${sessionId} connected`);
  logAudit('WEBSOCKET_CONNECT', sessionId);
  
  ws.on('message', (message) => {
    try {
      const data = JSON.parse(message);
      
      if (data.type === 'COMMAND_RESPONSE' && data.commandId) {
        const pending = session.pendingCommands.get(data.commandId);
        if (pending) {
          pending.resolve(data.payload);
          session.pendingCommands.delete(data.commandId);
        }
      }
      
      if (data.type === 'NOTIFICATION') {
        // Forward to webhook if configured
        console.log(`Notification: ${data.deviceId} - ${data.characteristicUuid}`);
      }
    } catch (err) {
      console.error('Invalid message:', err);
    }
  });
  
  ws.on('close', () => {
    session.status = 'disconnected';
    session.ws = null;
    logAudit('WEBSOCKET_DISCONNECT', sessionId);
    
    session.pendingCommands.forEach((pending) => {
      pending.reject(new Error('Session closed'));
    });
  });
});

function waitForResponse(session, commandId, timeout) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      session.pendingCommands.delete(commandId);
      reject(new Error('Timeout'));
    }, timeout);
    
    session.pendingCommands.set(commandId, {
      resolve: (data) => {
        clearTimeout(timer);
        resolve(data);
      },
      reject: (err) => {
        clearTimeout(timer);
        reject(err);
      }
    });
  });
}

// Health check
app.get('/health', (req, res) => {
  res.json({
    status: 'ok',
    uptime: process.uptime(),
    activeSessions: sessions.size,
    totalDevices: Array.from(sessions.values()).reduce((sum, s) => sum + s.devices.size, 0),
    auditLogSize: auditLog.length
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
  console.log(`Secure Bluetooth Bridge API running on port ${PORT}`);
});
