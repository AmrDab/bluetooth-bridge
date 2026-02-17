# Bluetooth Bridge API

## Project Structure

```
bluetooth-bridge/
├── server.js                 # Original development server
├── server-secure.js          # Production server with security
├── package.json              # Dependencies
├── package-secure.json       # Production dependencies
├── Dockerfile.backend        # Backend container
├── Dockerfile.frontend       # Frontend container
├── docker-compose.yml        # Orchestration
├── nginx.conf                # Reverse proxy config
├── README.md                 # Documentation
├── LICENSE                   # MIT License
├── frontend/                 # React frontend
│   ├── src/
│   │   ├── BluetoothBridge.js
│   │   ├── BluetoothBridge.css
│   │   └── App.js
│   ├── public/
│   └── package.json
└── examples/                 # Usage examples
    ├── python/
    │   └── control_bulb.py
    └── nodejs/
        └── control_speaker.js
```

## Quick Commands

```bash
# Development
npm install
npm start                    # Start backend
cd frontend && npm start     # Start frontend (new terminal)

# Production with Docker
docker-compose up -d         # Build and start
docker-compose logs -f       # View logs
docker-compose down          # Stop

# Testing
curl http://localhost:3000/health
```

## Development Workflow

1. Make changes to `server-secure.js` or frontend
2. Test locally with `npm start`
3. Build Docker images: `docker-compose build`
4. Deploy: `docker-compose up -d`

## API Testing

Use the examples in `examples/` directory or:

```bash
# Create session
curl -X POST http://localhost:3000/api/sessions \
  -H "Content-Type: application/json" \
  -d '{"name": "Test"}'

# Copy the apiKey from response, then:
curl -H "Authorization: Bearer <apiKey>" \
  http://localhost:3000/api/sessions
```

## Security Notes

- Always set `JWT_SECRET` in production
- Use HTTPS/WSS in production (behind reverse proxy)
- Rate limits are in place but can be adjusted
- Audit logs are kept in memory (1000 entries)

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md)
