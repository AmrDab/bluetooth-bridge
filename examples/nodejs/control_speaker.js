const BluetoothBridgeClient = require('./bluetooth_bridge_client');

async function controlSpeaker() {
    const bridge = new BluetoothBridgeClient('http://localhost:3000');
    const session = await bridge.createSession('Speaker Controller');
    
    console.log('Scanning for Bluetooth speakers...');
    const devices = await session.scan();
    
    const speaker = devices.find(d => d.find('speaker') || d.find('audio'));
    
    if (!speaker) {
        console.log('No speaker found');
        return;
    }
    
    console.log(`Found: ${speaker.name}`);
    
    if (await speaker.connect()) {
        console.log('Connected to speaker');
        
        // Set volume to 75% (example - actual service/characteristic varies by device)
        // This is pseudocode - real implementation depends on speaker's GATT services
        try {
            await speaker.write('audio_control', 'volume', Buffer.from([75]));
            console.log('Volume set to 75%');
        } catch (e) {
            console.log('Note: Volume control requires specific speaker protocol');
        }
    }
}

controlSpeaker().catch(console.error);
