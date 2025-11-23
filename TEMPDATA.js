async function loadStatus() {
    try {
        const response = await fetch('/api/status');
        const status = await response.json();
        const statusList = document.getElementById('statusList');
        statusList.innerHTML = '';
        for (const [key, value] of Object.entries(status)) {
            const li = document.createElement('li');
            li.textContent = `${key}: ${value}`;
            statusList.appendChild(li);
        }
    } catch (error) {
        console.error('Error loading status:', error);
    }
}

async function loadDevices() {
    try {
        const response = await fetch('/logDevice.log');
        const text = await response.text();
        const lines = text.split('\n');
        const devices = {};

        for (let i = 0; i < lines.length; i++) {
            const line = lines[i].trim();
            if (line.startsWith('{"device_id"')) {
                try {
                    const data = JSON.parse(line);
                    const deviceId = data.device_id;
                    if (!devices[deviceId] || new Date(data.timestamp_utc) > new Date(devices[deviceId].timestamp_utc)) {
                        devices[deviceId] = data;
                    }
                } catch (e) {
                    // ignore parse errors
                }
            }
        }

        const devicesDiv = document.getElementById('devices');
        devicesDiv.innerHTML = '';
        for (const [deviceId, data] of Object.entries(devices)) {
            let rawData = data;
            if (data.raw) {
                if (typeof data.raw === 'string') {
                    try {
                        rawData = JSON.parse(data.raw);
                    } catch (e) {
                        console.warn('Unable to parse raw JSON for device', deviceId, e);
                        rawData = data;
                    }
                } else if (typeof data.raw === 'object') {
                    rawData = data.raw;
                }
            }
            const deviceDiv = document.createElement('div');
            deviceDiv.className = 'device';
            deviceDiv.innerHTML = `
                <h3>Device ${deviceId}</h3>
                <p><strong>Model:</strong> ${rawData.model ?? 'Unbekannt'}</p>
                <p><strong>ID:</strong> ${rawData.id ?? deviceId}</p>
                <p><strong>Channel:</strong> ${rawData.channel ?? 'Unbekannt'}</p>
                <p><strong>Battery OK:</strong> ${rawData.battery_ok ?? data.battery_ok ?? 'Unbekannt'}</p>
                <p><strong>Temperature C:</strong> ${rawData.temperature_C ?? rawData.temperature_c ?? data.temperature_c ?? 'Unbekannt'}°C</p>
                <p><strong>Humidity:</strong> ${rawData.humidity ?? data.humidity ?? 'Unbekannt'}</p>
            `;
            devicesDiv.appendChild(deviceDiv);
        }
    } catch (error) {
        console.error('Error loading devices:', error);
    }
}

window.onload = function() {
    loadStatus();
    loadDevices();
};
