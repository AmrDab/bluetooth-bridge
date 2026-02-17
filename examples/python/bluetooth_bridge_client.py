#!/usr/bin/env python3
"""
Bluetooth Bridge Python Client
Simple client library for controlling BLE devices via Bluetooth Bridge API
"""

import requests
import base64
import json
from typing import List, Dict, Optional, Callable
from urllib.parse import urljoin


class BluetoothBridgeClient:
    """Client for Bluetooth Bridge API"""
    
    def __init__(self, base_url: str = "http://localhost:3000"):
        self.base_url = base_url.rstrip('/')
        self.session_id = None
        self.api_key = None
        self.headers = {}
    
    def create_session(self, name: str = "Python Client") -> 'Session':
        """Create new session and return Session object"""
        response = requests.post(
            f"{self.base_url}/api/sessions",
            json={"name": name}
        )
        response.raise_for_status()
        data = response.json()
        
        self.session_id = data['sessionId']
        self.api_key = data['apiKey']
        self.headers = {"Authorization": f"Bearer {self.api_key}"}
        
        return Session(self)
    
    def get_sessions(self) -> List[Dict]:
        """List all active sessions"""
        response = requests.get(
            f"{self.base_url}/api/sessions",
            headers=self.headers
        )
        response.raise_for_status()
        return response.json()


class Session:
    """Active session for device control"""
    
    def __init__(self, client: BluetoothBridgeClient):
        self.client = client
        self.session_id = client.session_id
        self.api_key = client.api_key
    
    def scan(self, filters: Optional[List] = None, timeout: int = 10) -> List['Device']:
        """Scan for BLE devices"""
        response = requests.post(
            f"{self.client.base_url}/api/sessions/{self.session_id}/scan",
            headers=self.client.headers,
            json={"filters": filters or [], "timeout": timeout}
        )
        response.raise_for_status()
        data = response.json()
        
        return [Device(self, d) for d in data.get('devices', [])]
    
    def get_audit_log(self) -> List[Dict]:
        """Get session audit log"""
        response = requests.get(
            f"{self.client.base_url}/api/sessions/{self.session_id}/audit",
            headers=self.client.headers
        )
        response.raise_for_status()
        return response.json().get('audit', [])


class Device:
    """Connected BLE device"""
    
    def __init__(self, session: Session, device_info: Dict):
        self.session = session
        self.id = device_info['id']
        self.name = device_info['name']
        self.type = device_info.get('type', 'unknown')
        self.connected = False
        self._services = []
    
    def connect(self) -> bool:
        """Connect to device"""
        response = requests.post(
            f"{self.session.client.base_url}/api/sessions/{self.session.session_id}/connect",
            headers=self.session.client.headers,
            json={"deviceId": self.id}
        )
        response.raise_for_status()
        result = response.json()
        
        if result.get('success'):
            self.connected = True
            self._services = result.get('device', {}).get('services', [])
        
        return self.connected
    
    def read(self, service_uuid: str, characteristic_uuid: str) -> bytes:
        """Read characteristic value"""
        if not self.connected:
            raise RuntimeError("Device not connected")
        
        response = requests.post(
            f"{self.session.client.base_url}/api/sessions/{self.session.session_id}/read",
            headers=self.session.client.headers,
            json={
                "deviceId": self.id,
                "serviceUuid": service_uuid,
                "characteristicUuid": characteristic_uuid
            }
        )
        response.raise_for_status()
        result = response.json()
        
        if 'base64' in result:
            return base64.b64decode(result['base64'])
        return bytes(result.get('data', []))
    
    def write(self, service_uuid: str, characteristic_uuid: str, data: bytes) -> bool:
        """Write characteristic value"""
        if not self.connected:
            raise RuntimeError("Device not connected")
        
        response = requests.post(
            f"{self.session.client.base_url}/api/sessions/{self.session.session_id}/write",
            headers=self.session.client.headers,
            json={
                "deviceId": self.id,
                "serviceUuid": service_uuid,
                "characteristicUuid": characteristic_uuid,
                "data": base64.b64encode(data).decode()
            }
        )
        response.raise_for_status()
        return response.json().get('success', False)
    
    def subscribe(self, service_uuid: str, characteristic_uuid: str) -> bool:
        """Subscribe to notifications"""
        if not self.connected:
            raise RuntimeError("Device not connected")
        
        response = requests.post(
            f"{self.session.client.base_url}/api/sessions/{self.session.session_id}/subscribe",
            headers=self.session.client.headers,
            json={
                "deviceId": self.id,
                "serviceUuid": service_uuid,
                "characteristicUuid": characteristic_uuid
            }
        )
        response.raise_for_status()
        return response.json().get('success', False)
    
    def find(self, name_contains: str) -> bool:
        """Check if device name contains string"""
        return name_contains.lower() in self.name.lower()
    
    def __repr__(self):
        return f"<Device {self.name} ({self.id}) connected={self.connected}>"


# Example usage
if __name__ == "__main__":
    # Connect to bridge
    bridge = BluetoothBridgeClient("http://localhost:3000")
    session = bridge.create_session("Python Demo")
    
    # Scan for devices
    print("Scanning for devices...")
    devices = session.scan()
    
    if not devices:
        print("No devices found")
        exit()
    
    # Print found devices
    for i, device in enumerate(devices):
        print(f"{i}: {device.name} ({device.type})")
    
    # Connect to first device
    device = devices[0]
    print(f"\nConnecting to {device.name}...")
    
    if device.connect():
        print(f"Connected! Services: {device._services}")
        
        # Example: Read battery level (if available)
        try:
            battery = device.read("battery_service", "battery_level")
            print(f"Battery: {battery[0]}%")
        except Exception as e:
            print(f"Could not read battery: {e}")
    else:
        print("Failed to connect")
