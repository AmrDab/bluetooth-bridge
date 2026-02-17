const axios = require('axios');

/**
 * Bluetooth Bridge Node.js Client
 * Simple client library for controlling BLE devices via Bluetooth Bridge API
 */

class BluetoothBridgeClient {
    constructor(baseUrl = 'http://localhost:3000') {
        this.baseUrl = baseUrl.replace(/\/$/, '');
        this.sessionId = null;
        this.apiKey = null;
        this.headers = {};
    }

    async createSession(name = 'Node.js Client') {
        const response = await axios.post(`${this.baseUrl}/api/sessions`, { name });
        const data = response.data;
        
        this.sessionId = data.sessionId;
        this.apiKey = data.apiKey;
        this.headers = { Authorization: `Bearer ${this.apiKey}` };
        
        return new Session(this);
    }

    async getSessions() {
        const response = await axios.get(`${this.baseUrl}/api/sessions`, {
            headers: this.headers
        });
        return response.data;
    }
}

class Session {
    constructor(client) {
        this.client = client;
        this.sessionId = client.sessionId;
        this.apiKey = client.apiKey;
    }

    async scan(filters = [], timeout = 10) {
        const response = await axios.post(
            `${this.client.baseUrl}/api/sessions/${this.sessionId}/scan`,
            { filters, timeout },
            { headers: this.client.headers }
        );
        
        const devices = response.data.devices || [];
        return devices.map(d => new Device(this, d));
    }

    async getAuditLog() {
        const response = await axios.get(
            `${this.client.baseUrl}/api/sessions/${this.sessionId}/audit`,
            { headers: this.client.headers }
        );
        return response.data.audit || [];
    }
}

class Device {
    constructor(session, deviceInfo) {
        this.session = session;
        this.id = deviceInfo.id;
        this.name = deviceInfo.name;
        this.type = deviceInfo.type || 'unknown';
        this.connected = false;
        this._services = [];
    }

    async connect() {
        const response = await axios.post(
            `${this.session.client.baseUrl}/api/sessions/${this.session.sessionId}/connect`,
            { deviceId: this.id },
            { headers: this.session.client.headers }
        );
        
        const result = response.data;
        if (result.success) {
            this.connected = true;
            this._services = result.device?.services || [];
        }
        
        return this.connected;
    }

    async read(serviceUuid, characteristicUuid) {
        if (!this.connected) {
            throw new Error('Device not connected');
        }
        
        const response = await axios.post(
            `${this.session.client.baseUrl}/api/sessions/${this.session.sessionId}/read`,
            {
                deviceId: this.id,
                serviceUuid,
                characteristicUuid
            },
            { headers: this.session.client.headers }
        );
        
        const result = response.data;
        if (result.base64) {
            return Buffer.from(result.base64, 'base64');
        }
        return Buffer.from(result.data || []);
    }

    async write(serviceUuid, characteristicUuid, data) {
        if (!this.connected) {
            throw new Error('Device not connected');
        }
        
        const base64Data = Buffer.isBuffer(data) 
            ? data.toString('base64')
            : Buffer.from(data).toString('base64');
        
        const response = await axios.post(
            `${this.session.client.baseUrl}/api/sessions/${this.session.sessionId}/write`,
            {
                deviceId: this.id,
                serviceUuid,
                characteristicUuid,
                data: base64Data
            },
            { headers: this.session.client.headers }
        );
        
        return response.data.success || false;
    }

    async subscribe(serviceUuid, characteristicUuid) {
        if (!this.connected) {
            throw new Error('Device not connected');
        }
        
        const response = await axios.post(
            `${this.session.client.baseUrl}/api/sessions/${this.session.sessionId}/subscribe`,
            {
                deviceId: this.id,
                serviceUuid,
                characteristicUuid
            },
            { headers: this.session.client.headers }
        );
        
        return response.data.success || false;
    }

    find(nameContains) {
        return this.name.toLowerCase().includes(nameContains.toLowerCase());
    }

    toString() {
        return `<Device ${this.name} (${this.id}) connected=${this.connected}>`;
    }
}

// Example usage
async function main() {
    try {
        // Connect to bridge
        const bridge = new BluetoothBridgeClient('http://localhost:3000');
        const session = await bridge.createSession('Node.js Demo');
        
        // Scan for devices
        console.log('Scanning for devices...');
        const devices = await session.scan();
        
        if (devices.length === 0) {
            console.log('No devices found');
            return;
        }
        
        // Print found devices
        devices.forEach((device, i) => {
            console.log(`${i}: ${device.name} (${device.type})`);
        });
        
        // Connect to first device
        const device = devices[0];
        console.log(`\nConnecting to ${device.name}...`);
        
        if (await device.connect()) {
            console.log(`Connected! Services: ${device._services.join(', ')}`);
            
            // Example: Read battery level (if available)
            try {
                const battery = await device.read('battery_service', 'battery_level');
                console.log(`Battery: ${battery[0]}%`);
            } catch (e) {
                console.log(`Could not read battery: ${e.message}`);
            }
        } else {
            console.log('Failed to connect');
        }
    } catch (error) {
        console.error('Error:', error.message);
    }
}

// Run if executed directly
if (require.main === module) {
    main();
}

module.exports = { BluetoothBridgeClient, Session, Device };
