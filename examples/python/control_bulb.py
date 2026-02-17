from bluetooth_bridge_client import BluetoothBridgeClient

def control_smart_bulb():
    bridge = BluetoothBridgeClient("http://localhost:3000")
    session = bridge.create_session("Light Controller")
    
    print("Scanning for smart bulbs...")
    devices = session.scan()
    
    bulb = next((d for d in devices if d.find("bulb") or d.find("light")), None)
    
    if not bulb:
        print("No bulb found")
        return
    
    print(f"Found: {bulb.name}")
    
    if bulb.connect():
        print("Connected to bulb")
        
        # Turn on (example - actual service/characteristic varies by device)
        # This is pseudocode - real implementation depends on bulb's GATT services
        try:
            bulb.write("light_control", "power", b"\x01")
            print("Bulb turned ON")
        except Exception as e:
            print(f"Note: Control requires specific bulb protocol: {e}")

if __name__ == "__main__":
    control_smart_bulb()
