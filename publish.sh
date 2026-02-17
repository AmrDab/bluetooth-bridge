#!/bin/bash
# Publish Bluetooth Bridge to GitHub

set -e

echo "🚀 Publishing Bluetooth Bridge to GitHub..."

# Initialize git if not already done
if [ ! -d .git ]; then
    git init
    echo "✅ Git initialized"
fi

# Rename README for GitHub
mv README-github.md README.md

# Add all files
git add .

# Commit
git commit -m "Initial release: Bluetooth Bridge API v1.0.0

Features:
- REST API for AI agent control of BLE devices
- WebSocket real-time communication
- JWT authentication and rate limiting
- Docker containerization
- React frontend with Web Bluetooth API
- Python and Node.js client libraries
- Complete documentation and examples

Security:
- Session-based authentication
- Audit logging
- Input validation
- CORS protection

Ready for production deployment."

echo "✅ Files committed"
echo ""
echo "Next steps:"
echo "1. Create a new repository on GitHub: https://github.com/new"
echo "2. Run: git remote add origin https://github.com/YOUR_USERNAME/bluetooth-bridge.git"
echo "3. Run: git push -u origin main"
echo ""
echo "📝 After publishing:"
echo "- Enable GitHub Discussions for Q&A"
echo "- Add topics: bluetooth, iot, ai-agents, web-bluetooth, api"
echo "- Create a release with Docker images"
echo "- Share on OpenClaw Discord / Moltbook"
