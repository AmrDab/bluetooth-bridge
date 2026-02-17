import React, { useState, useEffect, useRef } from 'react';
import './BluetoothBridge.css';

const BluetoothBridge = () => {
  const [sessionId, setSessionId] = useState(null);
  const [connected, setConnected] = useState(false);
  const [devices, setDevices] = useState([]);
  const [logs, setLogs] = useState([]);
  const [scanning, setScanning] = useState(false);
  const ws = useRef(null);
  const deviceRefs = useRef(new Map());

  // API endpoint
  const API_URL = 'http://localhost:3000';

  const addLog = (message, type = 'info') => {
    setLogs(prev => [...prev, { message, type, time: new Date().toISOString() }]);
  };

  // Create session and connect WebSocket
  const createSession = async () => {
    try {
      const response = await fetch(`${API_URL}/api/sessions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'Browser Session ' + Date.now() })
      });
      
      const data = await response.json();
      setSessionId(data.sessionId);
      
      // Connect WebSocket
      connectWebSocket(data.websocketUrl);
      addLog(`Session created: ${data.sessionId}`, 'success');
    } catch (err) {
      addLog(`Failed to create session: ${err.message}`, 'error');
    }
  };

  const connectWebSocket = (url) => {
    ws.current = new WebSocket(url);
    
    ws.current.onopen = () => {
      setConnected(true);
      addLog('WebSocket connected', 'success');
    };
    
    ws.current.onmessage = async (event) => {
      const message = JSON.parse(event.data);
      await handleCommand(message);
    };
    
    ws.current.onclose = () => {
      setConnected(false);
      addLog('WebSocket disconnected', 'warning');
    };
    
    ws.current.onerror = (err) => {
      addLog(`WebSocket error: ${err.message}`, 'error');
    };
  };

  const handleCommand = async (message) => {
    const { type, commandId, ...payload } = message;
    
    try {
      switch (type) {
        case 'SCAN_DEVICES':
          await handleScan(commandId, payload);
          break;
        case 'CONNECT_DEVICE':
          await handleConnect(commandId, payload);
          break;
        case 'READ_CHARACTERISTIC':
          await handleRead(commandId, payload);
          break;
        case 'WRITE_CHARACTERISTIC':
          await handleWrite(commandId, payload);
          break;
        case 'SUBSCRIBE_NOTIFICATIONS':
          await handleSubscribe(commandId, payload);
          break;
        default:
          addLog(`Unknown command type: ${type}`, 'warning');
      }
    } catch (err) {
      sendResponse(commandId, { error: err.message, success: false });
    }
  };

  const handleScan = async (commandId, { timeout, filters }) => {
    setScanning(true);
    addLog('Starting Bluetooth scan...', 'info');
    
    try {
      // Web Bluetooth API
      const device = await navigator.bluetooth.requestDevice({
        filters: filters.length > 0 ? filters : undefined,
        acceptAllDevices: filters.length === 0,
        optionalServices: ['battery_service', 'device_information']
      });
      
      const deviceInfo = {
        id: device.id,
        name: device.name || 'Unknown Device',
        type: getDeviceType(device.name),
        connected: false,
        gatt: null,
        server: null
      };
      
      deviceRefs.current.set(device.id, { ...deviceInfo, nativeDevice: device });
      
      const foundDevices = [deviceInfo];
      setDevices(prev => [...prev, deviceInfo]);
      
      addLog(`Found device: ${device.name}`, 'success');
      sendResponse(commandId, { devices: foundDevices });
    } catch (err) {
      addLog(`Scan failed: ${err.message}`, 'error');
      sendResponse(commandId, { error: err.message, devices: [] });
    } finally {
      setScanning(false);
    }
  };

  const handleConnect = async (commandId, { deviceId }) => {
    const deviceRef = deviceRefs.current.get(deviceId);
    if (!deviceRef) {
      throw new Error('Device not found');
    }
    
    addLog(`Connecting to ${deviceRef.name}...`, 'info');
    
    try {
      const server = await deviceRef.nativeDevice.gatt.connect();
      deviceRef.server = server;
      deviceRef.connected = true;
      
      // Get services
      const services = await server.getPrimaryServices();
      deviceRef.services = services.map(s => ({
        uuid: s.uuid,
        characteristics: [] // Will be populated on demand
      }));
      
      addLog(`Connected to ${deviceRef.name}`, 'success');
      sendResponse(commandId, { 
        success: true, 
        device: {
          id: deviceId,
          name: deviceRef.name,
          services: deviceRef.services.map(s => s.uuid)
        }
      });
    } catch (err) {
      addLog(`Connection failed: ${err.message}`, 'error');
      sendResponse(commandId, { error: err.message, success: false });
    }
  };

  const handleRead = async (commandId, { deviceId, serviceUuid, characteristicUuid }) => {
    const deviceRef = deviceRefs.current.get(deviceId);
    if (!deviceRef || !deviceRef.connected) {
      throw new Error('Device not connected');
    }
    
    try {
      const service = await deviceRef.server.getPrimaryService(serviceUuid);
      const characteristic = await service.getCharacteristic(characteristicUuid);
      const value = await characteristic.readValue();
      
      // Convert DataView to array
      const bytes = [];
      for (let i = 0; i < value.byteLength; i++) {
        bytes.push(value.getUint8(i));
      }
      
      addLog(`Read ${bytes.length} bytes from ${characteristicUuid}`, 'info');
      sendResponse(commandId, { 
        success: true, 
        data: bytes,
        base64: btoa(String.fromCharCode(...bytes))
      });
    } catch (err) {
      sendResponse(commandId, { error: err.message, success: false });
    }
  };

  const handleWrite = async (commandId, { deviceId, serviceUuid, characteristicUuid, data }) => {
    const deviceRef = deviceRefs.current.get(deviceId);
    if (!deviceRef || !deviceRef.connected) {
      throw new Error('Device not connected');
    }
    
    try {
      const service = await deviceRef.server.getPrimaryService(serviceUuid);
      const characteristic = await service.getCharacteristic(characteristicUuid);
      
      // Convert base64 to Uint8Array
      const bytes = Uint8Array.from(atob(data), c => c.charCodeAt(0));
      await characteristic.writeValue(bytes);
      
      addLog(`Wrote ${bytes.length} bytes to ${characteristicUuid}`, 'info');
      sendResponse(commandId, { success: true });
    } catch (err) {
      sendResponse(commandId, { error: err.message, success: false });
    }
  };

  const handleSubscribe = async (commandId, { deviceId, serviceUuid, characteristicUuid }) => {
    const deviceRef = deviceRefs.current.get(deviceId);
    if (!deviceRef || !deviceRef.connected) {
      throw new Error('Device not connected');
    }
    
    try {
      const service = await deviceRef.server.getPrimaryService(serviceUuid);
      const characteristic = await service.getCharacteristic(characteristicUuid);
      
      await characteristic.startNotifications();
      characteristic.addEventListener('characteristicvaluechanged', (event) => {
        const value = event.target.value;
        const bytes = [];
        for (let i = 0; i < value.byteLength; i++) {
          bytes.push(value.getUint8(i));
        }
        
        // Send notification to agent via WebSocket
        ws.current.send(JSON.stringify({
          type: 'NOTIFICATION',
          deviceId,
          characteristicUuid,
          payload: {
            data: bytes,
            base64: btoa(String.fromCharCode(...bytes)),
            timestamp: Date.now()
          }
        }));
      });
      
      addLog(`Subscribed to ${characteristicUuid}`, 'info');
      sendResponse(commandId, { success: true });
    } catch (err) {
      sendResponse(commandId, { error: err.message, success: false });
    }
  };

  const sendResponse = (commandId, payload) => {
    if (ws.current && ws.current.readyState === WebSocket.OPEN) {
      ws.current.send(JSON.stringify({
        type: 'COMMAND_RESPONSE',
        commandId,
        payload
      }));
    }
  };

  const getDeviceType = (name) => {
    if (!name) return 'unknown';
    const lower = name.toLowerCase();
    if (lower.includes('speaker')) return 'speaker';
    if (lower.includes('headphone')) return 'headphones';
    if (lower.includes('heart') || lower.includes('hrm')) return 'heart_rate';
    if (lower.includes('thermo')) return 'thermometer';
    if (lower.includes('scale')) return 'scale';
    return 'generic';
  };

  return (
    <div className="bluetooth-bridge">
      <header>
        <h1>🔷 Bluetooth Bridge</h1>
        <p>Connect AI agents to Bluetooth devices via Web API</p>
      </header>

      <div className="status-bar">
        <div className={`status ${connected ? 'connected' : 'disconnected'}`}>
          {connected ? '🟢 Connected' : '🔴 Disconnected'}
        </div>
        {sessionId && <div className="session-id">Session: {sessionId}</div>}
      </div>

      <div className="main-content">
        <div className="control-panel">
          {!sessionId ? (
            <button className="btn-primary" onClick={createSession}>
              Create Session
            </button>
          ) : (
            <div className="session-info">
              <p>✅ Session active and ready</p>
              <p>API Endpoint: <code>{API_URL}/api/sessions/{sessionId}</code></p>
            </div>
          )}
        </div>

        <div className="devices-panel">
          <h2>Discovered Devices</h2>
          {devices.length === 0 ? (
            <p className="empty">No devices yet. Agents can trigger scans.</p>
          ) : (
            <ul className="device-list">
              {devices.map(device => (
                <li key={device.id} className={`device ${device.connected ? 'connected' : ''}`}>
                  <span className="device-icon">{getDeviceIcon(device.type)}</span>
                  <span className="device-name">{device.name}</span>
                  <span className={`device-status ${device.connected ? 'connected' : 'disconnected'}`}>
                    {device.connected ? 'Connected' : 'Disconnected'}
                  </span>
                </li>
              ))}
            </ul>
          )}
          {scanning && <div className="scanning">🔍 Scanning...</div>}
        </div>

        <div className="logs-panel">
          <h2>Activity Log</h2>
          <div className="logs">
            {logs.map((log, idx) => (
              <div key={idx} className={`log log-${log.type}`}>
                <span className="log-time">{new Date(log.time).toLocaleTimeString()}</span>
                <span className="log-message">{log.message}</span>
              </div>
            ))}
          </div>
        </div>
      </div>

      <div className="info-panel">
        <h3>How it works:</h3>
        <ol>
          <li>This browser acts as a <strong>Bluetooth bridge</strong></li>
          <li>AI agents connect via REST API to control Bluetooth devices</li>
          <li>WebSocket connection forwards commands to this browser</li>
          <li>Browser uses Web Bluetooth API to interact with devices</li>
        </ol>
        <h3>Example agent usage:</h3>
        <pre><code>{`# Scan for devices
curl -X POST http://localhost:3000/api/sessions/${sessionId || '<session>'}/scan

# Connect to device
curl -X POST http://localhost:3000/api/sessions/${sessionId || '<session>'}/connect \
  -d '{"deviceId": "<device-id>"}'

# Read battery level
curl -X POST http://localhost:3000/api/sessions/${sessionId || '<session>'}/read \
  -d '{"deviceId": "<id>", "serviceUuid": "battery_service", "characteristicUuid": "battery_level"}'`}</code></pre>
      </div>
    </div>
  );
};

const getDeviceIcon = (type) => {
  const icons = {
    speaker: '🔊',
    headphones: '🎧',
    heart_rate: '❤️',
    thermometer: '🌡️',
    scale: '⚖️',
    generic: '📱'
  };
  return icons[type] || icons.generic;
};

export default BluetoothBridge;
