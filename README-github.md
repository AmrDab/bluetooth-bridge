# Bluetooth Bridge API

A secure web-based bridge that enables AI agents to control Bluetooth Low Energy (BLE) devices via REST API and WebSocket. No native apps required—just a browser with Web Bluetooth support.

[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)
[![Node.js Version](https://img.shields.io/badge/node-%3E%3D18.0.0-brightgreen)](https://nodejs.org/)
[![Docker](https://img.shields.io/badge/docker-supported-blue)](https://www.docker.com/)

## 🎯 Use Cases

- **Home Automation**: Control smart lights, locks, thermostats programmatically
- **Health Monitoring**: Connect to heart rate monitors, scales, thermometers
- **Audio Control**: Manage Bluetooth speakers, headphones
- **IoT Prototyping**: Rapid testing of BLE device integrations
- **AI Agent Integration**: Enable language models to interact with physical devices

## 🏗️ Architecture

```
┌─────────────────┐     REST API      ┌─────────────────┐
│   AI Agent      │ ◄────────────────► │   Node.js       │
│   (Any language)│                    │   Backend       │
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

## 🚀 Quick Start

### Prerequisites
- Node.js 18+
- Chrome/Edge browser (Web Bluetooth support)
- Docker (optional, for containerized deployment)

### Option 1: Local Development

```bash
# Clone repository
git clone https://github.com/yourusername/bluetooth-bridge.git
cd bluetooth-bridge

# Install dependencies
npm install

# Start backend
npm start

# Start frontend (in another terminal)
cd frontend
npm install
npm start
```

### Option 2: Docker Deployment

```bash
# Build and run with Docker Compose
docker-compose up -d

# Access:
# - Frontend: http://localhost
# - API: http://localhost:3000
```

## 📡 API Reference

### Authentication

All API endpoints (except session creation) require a JWT token.

```bash
# Create session
curl -X POST http://localhost:3000/api/sessions \
  -H "Content-Type: application/json" \
  -d '{"name": "My Agent"}'

# Response: { "sessionId": "...", "apiKey": "..." }

# Use API Key in subsequent requests
curl -H "Authorization: Bearer <apiKey>" \
  http://localhost:3000/api/sessions
```

### Endpoints

| Method | Endpoint | Description |
|--------|----------|-------------|
| POST | `/api/sessions` | Create new session |
| GET | `/api/sessions` | List active sessions |
| POST | `/api/sessions/:id/scan` | Scan for BLE devices |
| POST | `/api/sessions/:id/connect` | Connect to device |
| POST | `/api/sessions/:id/read` | Read characteristic |
| POST | `/api/sessions/:id/write` | Write characteristic |
| POST | `/api/sessions/:id/subscribe` | Subscribe to notifications |
| GET | `/api/sessions/:id/audit` | Get audit log |

### Example: Control a Smart Bulb

```python
import requests
import base64

API_URL = "http://localhost:3000"

# 1. Create session
session = requests.post(f"{API_URL}/api/sessions", 
                       json={"name": "Home Automation"}).json()
API_KEY = session['apiKey']
headers = {"Authorization": f"Bearer {API_KEY}"}

# 2. Scan for devices
devices = requests.post(f"{API_URL}/api/sessions/{session['sessionId']}/scan",
                       headers=headers).json()

# 3. Find and connect to bulb
bulb = next(d for d in devices['devices'] if 'bulb' in d['name'].lower())
requests.post(f"{API_URL}/api/sessions/{session['sessionId']}/connect",
              headers=headers, json={"deviceId": bulb['id']})

# 4. Turn on (example service/characteristic)
requests.post(f"{API_URL}/api/sessions/{session['sessionId']}/write",
              headers=headers, json={
                  "deviceId": bulb['id'],
                  "serviceUuid": "light_control",
                  "characteristicUuid": "power",
                  "data": base64.b64encode(b'\x01').decode()
              })
```

## 🔒 Security Features

- **JWT Authentication** - Secure API access with expiring tokens
- **Rate Limiting** - Prevent abuse (100 requests/15min, 10 sessions/hour)
- **Input Validation** - UUID and data size validation
- **Audit Logging** - Track all device access (last 1000 entries)
- **Session Timeouts** - Auto-cleanup after 30 minutes inactivity
- **Helmet.js** - Security headers (CSP, HSTS, etc.)
- **CORS Protection** - Configurable origin whitelist

## 🐳 Docker Deployment

### Production Setup

```bash
# Set environment variables
export JWT_SECRET="your-secure-secret-key"
export CORS_ORIGIN="https://yourdomain.com"

# Deploy
docker-compose -f docker-compose.yml up -d

# View logs
docker-compose logs -f
```

### Environment Variables

| Variable | Description | Default |
|----------|-------------|---------|
| `JWT_SECRET` | Secret key for JWT signing | (required) |
| `CORS_ORIGIN` | Allowed frontend origin | `http://localhost` |
| `PORT` | Backend port | `3000` |
| `NODE_ENV` | Environment mode | `production` |

## 📱 Client Libraries

### Python

```python
from bluetooth_bridge import BluetoothBridgeClient

client = BluetoothBridgeClient("http://localhost:3000")
session = client.create_session("My Agent")

devices = session.scan()
speaker = devices.find(name_contains="Speaker")
speaker.connect()
speaker.write("volume", bytes([75]))  # Set volume to 75%
```

### JavaScript/Node.js

```javascript
const { BluetoothBridge } = require('bluetooth-bridge-client');

const bridge = new BluetoothBridge('http://localhost:3000');
const session = await bridge.createSession('My Agent');

const devices = await session.scan();
const hrm = devices.find(d => d.name.includes('Heart Rate'));
await hrm.connect();

// Subscribe to heart rate
hrm.subscribe('heart_rate', 'measurement', (data) => {
  console.log(`Heart rate: ${data[1]} BPM`);
});
```

## 🔧 Supported Devices

The bridge can work with any BLE device, including:

- **Audio**: Bluetooth speakers, headphones, earbuds
- **Health**: Heart rate monitors, fitness trackers, smart scales, thermometers
- **Home**: Smart lights, locks, thermostats, sensors
- **Input**: Keyboards, mice, game controllers
- **Custom**: Any BLE device with standard or custom services

## 🌐 Browser Compatibility

Web Bluetooth API is required. Supported browsers:
- ✅ Chrome 56+ (Windows, macOS, Linux, Android)
- ✅ Edge 79+ (Windows, macOS)
- ❌ Safari (iOS) - Use native app alternative
- ❌ Firefox - Not supported yet

For iOS support, consider the React Native mobile app (in development).

## 📝 Roadmap

- [x] Core API with WebSocket support
- [x] Docker containerization
- [x] Security hardening (JWT, rate limiting)
- [ ] React Native mobile app
- [ ] Python client library
- [ ] Webhook notifications
- [ ] Device capability discovery
- [ ] GraphQL API
- [ ] Cloud deployment templates (AWS, GCP, Azure)

## 🤝 Contributing

Contributions welcome! Please read [CONTRIBUTING.md](CONTRIBUTING.md) first.

1. Fork the repository
2. Create your feature branch (`git checkout -b feature/amazing-feature`)
3. Commit your changes (`git commit -m 'Add amazing feature'`)
4. Push to the branch (`git push origin feature/amazing-feature`)
5. Open a Pull Request

## 📄 License

MIT License - see [LICENSE](LICENSE) file for details.

## 🙏 Acknowledgments

- Web Bluetooth API by Google Chrome team
- React community for frontend tooling
- Express.js and WebSocket libraries

## 📞 Support

- GitHub Issues: [Report bugs or request features](https://github.com/yourusername/bluetooth-bridge/issues)
- Discussions: [Ask questions or share ideas](https://github.com/yourusername/bluetooth-bridge/discussions)

---

**Made with ❤️ for the AI and IoT community**
