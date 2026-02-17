import React, { useState, useEffect, useRef, useCallback } from 'react';
import './BluetoothBridge.css';

const API_URL = process.env.REACT_APP_API_URL || 'http://localhost:3000';

const BluetoothBridge = () => {
  const [sessionId, setSessionId] = useState(null);
  const [apiKey, setApiKey] = useState(null);
  const [connected, setConnected] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const [devices, setDevices] = useState([]);
  const [logs, setLogs] = useState([]);
  const [scanning, setScanning] = useState(false);
  const [error, setError] = useState(null);
  const [serverStatus, setServerStatus] = useState('checking');
  
  const ws = useRef(null);
  const logsEndRef = useRef(null);

  // Check server health on mount
  useEffect(() => {
    checkServerHealth();
    const interval = setInterval(checkServerHealth, 5000);
    return () => clearInterval(interval);
  }, []);

  // Auto-scroll logs
  useEffect(() => {
    logsEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [logs]);

  const checkServerHealth = async () => {
    try {
      const response = await fetch(`${API_URL}/health`);
      if (response.ok) {
        setServerStatus('online');
      } else {
        setServerStatus('error');
      }
    } catch {
      setServerStatus('offline');
    }
  };

  const addLog = useCallback((message, type = 'info') => {
    const timestamp = new Date().toLocaleTimeString();
    setLogs(prev => [...prev.slice(-99), { message, type, timestamp }]);
  }, []);

  const createSession = async () => {
    setConnecting(true);
    setError(null);
    
    try {
      const response = await fetch(`${API_URL}/api/sessions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'Browser Session ' + Date.now() })
      });
      
      if (!response.ok) throw new Error('Failed to create session');
      
      const data = await response.json();
      setSessionId(data.sessionId);
      setApiKey(data.apiKey);
      
      // Connect WebSocket
      connectWebSocket(data.websocketUrl, data.sessionId);
      addLog(`Session created: ${data.sessionId.slice(0, 8)}...`, 'success');
    } catch (err) {
      setError(err.message);
      addLog(`Error: ${err.message}`, 'error');
    } finally {
      setConnecting(false);
    }
  };

  const connectWebSocket = (url, sid) => {
    try {
      ws.current = new WebSocket(url);
      
      ws.current.onopen = () => {
        setConnected(true);
        addLog('WebSocket connected', 'success');
      };
      
      ws.current.onmessage = async (event) => {
        try {
          const message = JSON.parse(event.data);
          await handleCommand(message);
        } catch (err) {
          addLog('Invalid message received', 'error');
        }
      };
      
      ws.current.onclose = () => {
        setConnected(false);
        addLog('WebSocket disconnected', 'warning');
      };
      
      ws.current.onerror = (err) => {
        addLog('WebSocket error', 'error');
        setConnected(false);
      };
    } catch (err) {
      addLog(`Failed to connect WebSocket: ${err.message}`, 'error');
    }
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
          addLog(`Unknown command: ${type}`, 'warning');
      }
    } catch (err) {
      sendResponse(commandId, { error: err.message, success: false });
    }
  };

  const handleScan = async (commandId, { filters }) => {
    setScanning(true);
    addLog('Scanning for Bluetooth devices...', 'info');
    
    try {
      const device = await navigator.bluetooth.requestDevice({
        filters: filters.length > 0 ? filters : undefined,
        acceptAllDevices: filters.length === 0,
        optionalServices: ['battery_service', 'device_information', 'heart_rate', 'generic_access']
      });
      
      const deviceInfo = {
        id: device.id,
        name: device.name || 'Unknown Device',
        type: getDeviceType(device.name),
        connected: false
      };
      
      setDevices(prev => {
        const exists = prev.find(d => d.id === device.id);
        if (exists) return prev;
        return [...prev, deviceInfo];
      });
      
      addLog(`Found: ${device.name}`, 'success');
      sendResponse(commandId, { devices: [deviceInfo] });
    } catch (err) {
      addLog(`Scan failed: ${err.message}`, 'error');
      sendResponse(commandId, { error: err.message, devices: [] });
    } finally {
      setScanning(false);
    }
  };

  const handleConnect = async (commandId, { deviceId }) => {
    addLog(`Connecting to device...`, 'info');
    
    try {
      // Get the device from Web Bluetooth API
      const device = await navigator.bluetooth.requestDevice({
        filters: [{ name: devices.find(d => d.id === deviceId)?.name }],
        optionalServices: ['battery_service']
      });
      
      const server = await device.gatt.connect();
      
      setDevices(prev => prev.map(d => 
        d.id === deviceId ? { ...d, connected: true } : d
      ));
      
      addLog('Device connected', 'success');
      sendResponse(commandId, { 
        success: true, 
        device: { id: deviceId, name: device.name, services: [] }
      });
    } catch (err) {
      addLog(`Connection failed: ${err.message}`, 'error');
      sendResponse(commandId, { error: err.message, success: false });
    }
  };

  const sendResponse = (commandId, payload) => {
    if (ws.current?.readyState === WebSocket.OPEN) {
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
    if (lower.includes('keyboard')) return 'keyboard';
    if (lower.includes('mouse')) return 'mouse';
    return 'generic';
  };

  const clearLogs = () => setLogs([]);
  const clearDevices = () => setDevices([]);

  return (
    <div className="bluetooth-bridge">
      <header className="header">
        <div className="header-content">
          <h1>🔷 Bluetooth Bridge</h1>
          <p className="subtitle">Connect AI agents to Bluetooth devices</p>
        </div>
        <div className="server-status">
          <span className={`status-indicator ${serverStatus}`}></span>
          Server: {serverStatus}
        </div>
      </header>

      <main className="main">
        {/* Control Panel */}
        <section className="panel control-panel">
          <h2>Session Control</h2>
          
          {!sessionId ? (
            <div className="session-create">
              <p className="description">
                Create a session to start bridging Bluetooth devices.
                AI agents will connect via REST API.
              </p>
              <button 
                className="btn btn-primary" 
                onClick={createSession}
                disabled={connecting || serverStatus !== 'online'}
              >
                {connecting ? 'Creating...' : 'Create Session'}
              </button>
              {serverStatus !== 'online' && (
                <p className="error-text">Server is offline. Start the backend first.</p>
              )}
            </div>
          ) : (
            <div className="session-active">
              <div className="session-info">
                <div className="info-row">
                  <span className="label">Session ID:</span>
                  <code className="value">{sessionId.slice(0, 16)}...</code>
                </div>
                <div className="info-row">
                  <span className="label">Status:</span>
                  <span className={`status-badge ${connected ? 'active' : 'inactive'}`}>
                    {connected ? '🟢 Active' : '🟡 Connecting...'}
                  </span>
                </div>
                <div className="info-row">
                  <span className="label">API Endpoint:</span>
                  <code className="value">{API_URL}/api/sessions/{sessionId.slice(0, 8)}...</code>
                </div>
              </div>
              
              {apiKey && (
                <div className="api-key">
                  <span className="label">API Key:</span>
                  <code className="value key">{apiKey.slice(0, 20)}...</code>
                </div>
              )}
            </div>
          )}
          
          {error && (
            <div className="error-banner">
              ⚠️ {error}
            </div>
          )}
        </section>

        {/* Devices Panel */}
        <section className="panel devices-panel">
          <div className="panel-header">
            <h2>Discovered Devices</h2>
            {devices.length > 0 && (
              <button className="btn btn-small" onClick={clearDevices}>Clear</button>
            )}
          </div>
          
          {devices.length === 0 ? (
            <div className="empty-state">
              <div className="empty-icon">📱</div>
              <p>No devices discovered yet.</p>
              <p className="hint">AI agents can trigger scans via the API.</p>
            </div>
          ) : (
            <ul className="device-list">
              {devices.map(device => (
                <li key={device.id} className={`device-card ${device.connected ? 'connected' : ''}`}>
                  <div className="device-icon">{getDeviceIcon(device.type)}</div>
                  <div className="device-info">
                    <span className="device-name">{device.name}</span>
                    <span className="device-id">{device.id.slice(0, 8)}...</span>
                  </div>
                  <span className={`device-status ${device.connected ? 'connected' : ''}`}>
                    {device.connected ? 'Connected' : 'Discovered'}
                  </span>
                </li>
              ))}
            </ul>
          )}
          
          {scanning && (
            <div className="scanning-indicator">
              <span className="spinner"></span>
              Scanning for devices...
            </div>
          )}
        </section>

        {/* Logs Panel */}
        <section className="panel logs-panel">
          <div className="panel-header">
            <h2>Activity Log</h2>
            {logs.length > 0 && (
              <button className="btn btn-small" onClick={clearLogs}>Clear</button>
            )}
          </div>
          
          <div className="logs-container">
            {logs.length === 0 ? (
              <div className="empty-state">
                <p>No activity yet.</p>
              </div>
            ) : (
              <div className="logs">
                {logs.map((log, idx) => (
                  <div key={idx} className={`log log-${log.type}`}>
                    <span className="log-time">{log.timestamp}</span>
                    <span className="log-message">{log.message}</span>
                  </div>
                ))}
                <div ref={logsEndRef} />
              </div>
            )}
          </div>
        </section>

        {/* Instructions */}
        <section className="panel info-panel">
          <h2>How It Works</h2>
          <ol className="steps">
            <li><strong>Create Session</strong> - This browser becomes a Bluetooth bridge</li>
            <li><strong>AI Agent Connects</strong> - Agents use REST API to control devices</li>
            <li><strong>Commands Forwarded</strong> - WebSocket relays commands to browser</li>
            <li><strong>Bluetooth Access</strong> - Browser uses Web Bluetooth API</li>
          </ol>
          
          <h3>Quick Test</h3>
          <pre className="code-block"><code>{`# Create session
curl -X POST ${API_URL}/api/sessions

# Scan for devices
curl -X POST ${API_URL}/api/sessions/<id>/scan \
  -H "Authorization: Bearer <api-key>"`}</code></pre>
        </section>
      </main>

      <footer className="footer">
        <p>Bluetooth Bridge API • <a href="https://github.com/amrdab/bluetooth-bridge">GitHub</a></p>
      </footer>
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
    keyboard: '⌨️',
    mouse: '🖱️',
    generic: '📱'
  };
  return icons[type] || icons.generic;
};

export default BluetoothBridge;
