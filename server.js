const express = require('express');
const http = require('http');
const WebSocket = require('ws');
const cors = require('cors');
const { v4: uuidv4 } = require('uuid');

const app = express();
const server = http.createServer(app);
const wss = new WebSocket.Server({ server });

app.use(cors());
app.use(express.json());

// Store active sessions
const sessions = new Map();
const devices = new Map();

// ==================== REST API ====================

// Get available sessions (for agents to connect to)
app.get('/api/sessions', (req, res) => {
  const activeSessions = Array.from(sessions.values()).map(s => ({
    id: s.id,
    name: s.name,
    status: s.status,
    connectedAt: s.connectedAt,
    devices: Array.from(s.devices.values()).map(d => ({
      id: d.id,
      name: d.name,
      type: d.type,
      connected: d.connected
    }))
  }));
  res.json(activeSessions);
});

// Create new session (called by browser frontend)
app.post('/api/sessions', (req, res) => {
  const sessionId = uuidv4();
  const session = {
    id: sessionId,
    name: req.body.name || 'Unnamed Session',
    status: 'waiting', // waiting, active, closed
    connectedAt: new Date(),
    ws: null,
    devices: new Map(),
    pendingCommands: new Map()
  };
  sessions.set(sessionId, session);
  
  res.json({
    sessionId,
    websocketUrl: `ws://localhost:3000/ws/${sessionId}`,
    apiKey: sessionId // In production, use proper auth
  });
});

// Agent: Scan for Bluetooth devices
app.post('/api/sessions/:sessionId/scan', async (req, res) => {
  const session = sessions.get(req.params.sessionId);
  if (!session) {
    return res.status(404).json({ error: 'Session not found' });
  }
  if (session.status !== 'active') {
    return res.status(400).json({ error: 'Session not active' });
  }
  
  const commandId = uuidv4();
  const timeout = 10000; // 10 second scan
  
  // Send command to browser via WebSocket
  session.ws.send(JSON.stringify({
    type: 'SCAN_DEVICES',
    commandId,
    timeout,
    filters: req.body.filters || [] // e.g., [{ services: ['battery_service'] }]
  }));
  
  // Wait for response
  try {
    const devices = await waitForResponse(session, commandId, timeout + 2000);
    res.json({ devices });
  } catch (err) {
    res.status(504).json({ error: 'Scan timeout', details: err.message });
  }
});

// Agent: Connect to device
app.post('/api/sessions/:sessionId/connect', async (req, res) => {
  const { deviceId } = req.body;
  const session = sessions.get(req.params.sessionId);
  
  if (!session) {
    return res.status(404).json({ error: 'Session not found' });
  }
  
  const commandId = uuidv4();
  session.ws.send(JSON.stringify({
    type: 'CONNECT_DEVICE',
    commandId,
    deviceId
  }));
  
  try {
    const result = await waitForResponse(session, commandId, 10000);
    if (result.success) {
      devices.set(result.device.id, {
        ...result.device,
        sessionId: session.id
      });
      session.devices.set(result.device.id, result.device);
    }
    res.json(result);
  } catch (err) {
    res.status(504).json({ error: 'Connection timeout' });
  }
});

// Agent: Read characteristic
app.post('/api/sessions/:sessionId/read', async (req, res) => {
  const { deviceId, serviceUuid, characteristicUuid } = req.body;
  const session = sessions.get(req.params.sessionId);
  
  if (!session) {
    return res.status(404).json({ error: 'Session not found' });
  }
  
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
    res.json(result);
  } catch (err) {
    res.status(504).json({ error: 'Read timeout' });
  }
});

// Agent: Write characteristic
app.post('/api/sessions/:sessionId/write', async (req, res) => {
  const { deviceId, serviceUuid, characteristicUuid, data } = req.body;
  const session = sessions.get(req.params.sessionId);
  
  if (!session) {
    return res.status(404).json({ error: 'Session not found' });
  }
  
  const commandId = uuidv4();
  session.ws.send(JSON.stringify({
    type: 'WRITE_CHARACTERISTIC',
    commandId,
    deviceId,
    serviceUuid,
    characteristicUuid,
    data // Base64 encoded
  }));
  
  try {
    const result = await waitForResponse(session, commandId, 5000);
    res.json(result);
  } catch (err) {
    res.status(504).json({ error: 'Write timeout' });
  }
});

// Agent: Subscribe to notifications
app.post('/api/sessions/:sessionId/subscribe', async (req, res) => {
  const { deviceId, serviceUuid, characteristicUuid } = req.body;
  const session = sessions.get(req.params.sessionId);
  
  if (!session) {
    return res.status(404).json({ error: 'Session not found' });
  }
  
  const commandId = uuidv4();
  session.ws.send(JSON.stringify({
    type: 'SUBSCRIBE_NOTIFICATIONS',
    commandId,
    deviceId,
    serviceUuid,
    characteristicUuid
  }));
  
  try {
    const result = await waitForResponse(session, commandId, 5000);
    res.json(result);
  } catch (err) {
    res.status(504).json({ error: 'Subscribe timeout' });
  }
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
  console.log(`Session ${sessionId} connected via WebSocket`);
  
  // Handle messages from browser (responses to agent commands)
  ws.on('message', (message) => {
    try {
      const data = JSON.parse(message);
      
      if (data.type === 'COMMAND_RESPONSE' && data.commandId) {
        // Resolve pending promise
        const pending = session.pendingCommands.get(data.commandId);
        if (pending) {
          pending.resolve(data.payload);
          session.pendingCommands.delete(data.commandId);
        }
      }
      
      if (data.type === 'NOTIFICATION') {
        // Forward notification to agent (could use webhook or SSE)
        console.log(`Notification from ${data.deviceId}:`, data.payload);
      }
      
      if (data.type === 'DEVICE_DISCONNECTED') {
        session.devices.delete(data.deviceId);
        devices.delete(data.deviceId);
      }
    } catch (err) {
      console.error('Invalid message from browser:', err);
    }
  });
  
  ws.on('close', () => {
    session.status = 'closed';
    session.ws = null;
    console.log(`Session ${sessionId} disconnected`);
    
    // Clean up pending commands
    session.pendingCommands.forEach((pending) => {
      pending.reject(new Error('Session closed'));
    });
  });
});

// Helper function to wait for WebSocket response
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
    activeSessions: sessions.size,
    connectedDevices: devices.size
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
  console.log(`Bluetooth Bridge API running on port ${PORT}`);
  console.log(`WebSocket endpoint: ws://localhost:${PORT}/ws/:sessionId`);
});
