# 🔷 Bluetooth Bridge API

A web-based bridge that allows AI agents to control Bluetooth Low Energy (BLE) devices via REST API and WebSocket.

## Architecture

```
┌─────────────────┐     REST API      ┌─────────────────┐
│   AI Agent      │ ◄────────────────► │   Node.js       │
│   (Python/Node) │                    │   Backend       │
│                 │ ◄────────────────► │                 │
└─────────────────┘    WebSocket       └────────┬────────┘
                                                │
                                                │ WebSocket
                                                │
                                         ┌──────▼──────┐
                                         │   Browser   │
                                         │   (React)   │
                                         └──────┬──────┘
                                                │
                                                │ Web Bluetooth API
                                                │
                                         ┌──────▼──────┐
                                         │   BLE       │
                                         │   Devices   │
                                         └─────────────┘
```

## How It Works

1. **Browser** opens the React frontend and creates a session
2. **Backend** generates a session ID and WebSocket endpoint
3. **AI Agent** discovers the session via REST API
4. **Agent** sends commands (scan, connect, read, write) via REST API
5. **Backend** forwards commands to browser via WebSocket
6. **Browser** executes Web Bluetooth API calls
7. **Results** flow back through the chain to the agent

## Quick Start

### 1. Start Backend
```bash
cd bluetooth-bridge
npm install express ws cors uuid
node server.js
```
Server runs on `http://localhost:3000`

### 2. Start Frontend
```bash
cd frontend
npm install
npm start
```
Open `http://localhost:3000` in Chrome/Edge (Web Bluetooth requires secure context)

### 3. Connect Agent
```bash
# List active sessions
curl http://localhost:3000/api/sessions

# Scan for Bluetooth devices
curl -X POST http://localhost:3000/api/sessions/<session-id>/scan

# Connect to a device
curl -X POST http://localhost:3000/api/sessions/<session-id>/connect \
  -H "Content-Type: application/json" \
  -d '{"deviceId": "<device-id>"}'

# Read battery level
curl -X POST http://localhost:3000/api/sessions/<session-id>/read \
  -H "Content-Type: application/json" \
  -d '{
    "deviceId": "<device-id>",
    "serviceUuid": "battery_service",
    "characteristicUuid": "battery_level"
  }'
```

## API Endpoints

### Session Management
- `POST /api/sessions` - Create new session
- `GET /api/sessions` - List active sessions

### Device Control
- `POST /api/sessions/:id/scan` - Scan for BLE devices
- `POST /api/sessions/:id/connect` - Connect to device
- `POST /api/sessions/:id/read` - Read characteristic
- `POST /api/sessions/:id/write` - Write characteristic
- `POST /api/sessions/:id/subscribe` - Subscribe to notifications

### Health
- `GET /health` - Server status

## WebSocket Protocol

**Browser → Backend:**
```json
{
  "type": "COMMAND_RESPONSE",
  "commandId": "uuid",
  "payload": { ... }
}
```

**Backend → Browser:**
```json
{
  "type": "SCAN_DEVICES",
  "commandId": "uuid",
  "timeout": 10000,
  "filters": []
}
```

## Use Cases

### 1. Home Automation Agent
```python
import requests

# Connect to smart bulb
session = requests.post('http://localhost:3000/api/sessions').json()

# Scan for bulb
devices = requests.post(f"{API}/sessions/{session['sessionId']}/scan").json()
bulb = next(d for d in devices['devices'] if 'bulb' in d['name'].lower())

# Connect
requests.post(f"{API}/sessions/{session['sessionId']}/connect", 
              json={'deviceId': bulb['id']})

# Turn on (write to characteristic)
requests.post(f"{API}/sessions/{session['sessionId']}/write",
              json={
                  'deviceId': bulb['id'],
                  'serviceUuid': 'light_service',
                  'characteristicUuid': 'power',
                  'data': base64.b64encode(b'\x01').decode()
              })
```

### 2. Health Monitoring
```python
# Connect to heart rate monitor
hrm = scan_and_connect('Polar H10')

# Subscribe to heart rate notifications
requests.post(f"{API}/sessions/{session}/subscribe",
              json={
                  'deviceId': hrm['id'],
                  'serviceUuid': 'heart_rate',
                  'characteristicUuid': 'heart_rate_measurement'
              })

# Notifications will be sent to webhook or can be polled
```

### 3. Audio Control
```python
# Connect to Bluetooth speaker
speaker = scan_and_connect('JBL Speaker')

# Control volume
requests.post(f"{API}/sessions/{session}/write",
              json={
                  'deviceId': speaker['id'],
                  'serviceUuid': 'audio_control',
                  'characteristicUuid': 'volume',
                  'data': base64.b64encode(bytes([50])).decode()  # 50% volume
              })
```

## Security Considerations

### Current Implementation
- Session-based authentication (UUID as API key)
- No encryption over WebSocket (use wss:// in production)
- CORS enabled for development

### Production Recommendations
1. **Authentication:** JWT tokens, OAuth2
2. **Encryption:** WSS (WebSocket Secure), HTTPS
3. **Rate Limiting:** Prevent abuse
4. **Device Whitelist:** Pre-approved devices only
5. **Audit Logging:** Track all commands
6. **Timeouts:** Auto-close idle sessions

## Limitations

1. **Browser Support:** Web Bluetooth requires Chrome/Edge
2. **BLE Only:** No classic Bluetooth support
3. **User Interaction:** Browser must be open and user must approve device pairing
4. **Range:** Limited to Bluetooth range from browser device
5. **One Session Per Browser:** Cannot control multiple browsers simultaneously

## Future Enhancements

- [ ] WebRTC data channel for lower latency
- [ ] Native mobile app (React Native) for better support
- [ ] Device capability discovery
- [ ] Batch operations
- [ ] Webhook notifications
- [ ] Device simulation mode for testing
- [ ] GraphQL API

## License

MIT

## Contributing

PRs welcome! This is a proof-of-concept. Production use requires security hardening.
