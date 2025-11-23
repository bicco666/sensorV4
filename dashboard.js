function pythonRepr(obj) {
    if (obj === null) return 'None';
    if (typeof obj === 'string') return `'${obj}'`;
    if (typeof obj === 'number') return obj.toString();
    if (typeof obj === 'boolean') return obj ? 'True' : 'False';
    if (Array.isArray(obj)) return `[${obj.map(pythonRepr).join(', ')}]`;
    if (typeof obj === 'object') {
        const entries = Object.entries(obj).map(([k, v]) => `'${k}': ${pythonRepr(v)}`);
        return `{${entries.join(', ')}}`;
    }
    return obj.toString();
}

// Dashboard JavaScript
const API_BASE = 'http://localhost:8000';

let chart;
let ws;
let deviceRawArrays = {};





async function loadDevices() {
    try {
        const response = await fetch(`${API_BASE}/api/devices`);
        const devices = await response.json();
        const container = document.getElementById('devices');
        container.innerHTML = '';
        for (const device of devices) {
            const latestResponse = await fetch(`${API_BASE}/api/devices/${device.id}/latest`);
            const latest = await latestResponse.json();
            console.log('latest.raw:', latest.raw);
            let parsedData = {};
            let formattedRaw = 'N/A';
            const rawSource = latest.raw;
            let raw_str = rawSource || '';
            deviceRawArrays[device.id] = [raw_str];
            let normalized_obj = {
                device_id: latest.device_id,
                timestamp_utc: latest.timestamp_utc,
                temperature_c: latest.temperature_c,
                battery_ok: latest.battery_ok,
                rssi_dbm: latest.rssi_dbm,
                raw: rawSource
            };
            let normalized_str = JSON.stringify(normalized_obj);

            if (rawSource !== undefined && rawSource !== null) {
                if (typeof rawSource === 'string') {
                    try {
                        parsedData = rawSource ? JSON.parse(rawSource) : {};
                        console.log('Parsed data:', parsedData);
                        formattedRaw = pythonRepr(parsedData);
                    } catch (error) {
                        console.warn('Could not parse raw_data string, using plain text.', error);
                        formattedRaw = rawSource;
                    }
                } else if (typeof rawSource === 'object') {
                    parsedData = rawSource;
                    formattedRaw = pythonRepr(parsedData);
                } else {
                    formattedRaw = String(rawSource);
                }
            }
            const humidity = parsedData.humidity ?? latest.humidity ?? 'N/A';
            const rssi = parsedData.rssi ?? parsedData.snr ?? latest.rssi ?? latest.snr ?? 'N/A';
            let temperatureVal = latest.temperature_c;
            let temperatureText = temperatureVal != null ? temperatureVal : 'N/A';
            let temperatureInt = temperatureText !== 'N/A' ? Math.round(temperatureVal) : 'N/A';
            let temperatureString = temperatureText !== 'N/A' ? `"${temperatureVal}"` : 'N/A';
            let humidityVal = humidity;
            let humidityText = humidityVal !== 'N/A' ? humidityVal : 'N/A';
            let humidityInt = humidityVal !== 'N/A' ? Math.round(humidityVal) : 'N/A';
            let humidityString = humidityVal !== 'N/A' ? `"${humidityVal}"` : 'N/A';
            let rssiVal = rssi;
            let rssiText = rssiVal !== 'N/A' ? rssiVal : 'N/A';
            let rssiInt = rssiVal !== 'N/A' ? Math.round(rssiVal) : 'N/A';
            let rssiString = rssiVal !== 'N/A' ? `"${rssiVal}"` : 'N/A';
            let rawText = formattedRaw;
            let rawInt = rawText !== 'N/A' ? rawText.length : 'N/A';
            let rawString = typeof rawSource === 'string'
                ? rawSource
                : (rawSource !== undefined && rawSource !== null ? pythonRepr(rawSource) : '');
            const div = document.createElement('div');
            div.className = 'device';
            div.innerHTML = `
                <h3>Gerät: ${device.id}</h3>
                <p>Temperatur: <span class="temperature">${latest.temperature_c || 'N/A'} °C</span></p>
                <p>Zeit: ${latest.timestamp_utc}</p>
                <p>Batterie: ${latest.battery_ok ? 'OK' : 'Niedrig'}</p>
                <p>Humidity: <span class="humidity">${humidity}</span></p>
                <p>RSSI: <span class="rssi">${rssi}</span></p>
                <textarea readonly style="width:100%; height:100px;">${JSON.stringify(deviceRawArrays[device.id] ?? [])}</textarea>
                <p>Temperatur (text): ${temperatureText} °C</p>
                <p>Temperatur (int): ${temperatureInt} °C</p>
                <p>Temperatur (string): ${temperatureString} °C</p>
                <p>Humidity (text): ${humidityText}</p>
                <p>Humidity (int): ${humidityInt}</p>
                <p>Humidity (string): ${humidityString}</p>
                <p>RSSI (text): ${rssiText}</p>
                <p>RSSI (int): ${rssiInt}</p>
                <p>RSSI (string): ${rssiString}</p>
                <p>Raw Data (text): ${rawText}</p>
                <p>Raw Data (int): ${rawInt}</p>
                <p>Raw Data (string): ${rawString}</p>
                <p>Raw Str: ${raw_str}</p>
                <p>Normalized Str: ${normalized_str}</p>
    `;
            container.appendChild(div);
        }

    } catch (error) {
        console.error('Fehler beim Laden der Geräte:', error);
    }
}
function updateDevice(deviceId, latest) {
    const container = document.getElementById('devices');
    const deviceDiv = Array.from(container.children).find(div => div.querySelector('h3')?.textContent === `Gerät: ${deviceId}`);
    if (!deviceDiv) {
        console.warn('Device not found:', deviceId);
        return;
    }
    let parsedData = {};
    let formattedRaw = 'N/A';
    const rawSource = latest.raw;
    let raw_str = latest.raw_str || '';
    if (!deviceRawArrays[deviceId]) deviceRawArrays[deviceId] = [];
    deviceRawArrays[deviceId].push(raw_str);
    let normalized_str = latest.normalized_str || '';
    if (rawSource !== undefined && rawSource !== null) {
        if (typeof rawSource === 'string') {
            try {
                parsedData = rawSource ? JSON.parse(rawSource) : {};
                formattedRaw = pythonRepr(parsedData);
            } catch (error) {
                console.warn('Could not parse raw_data string, using plain text.', error);
                formattedRaw = rawSource;
            }
        } else if (typeof rawSource === 'object') {
            parsedData = rawSource;
            formattedRaw = pythonRepr(parsedData);
        } else {
            formattedRaw = String(rawSource);
        }
    }
    const humidity = parsedData.humidity ?? latest.humidity ?? 'N/A';
    const rssi = parsedData.rssi ?? parsedData.snr ?? latest.rssi ?? latest.snr ?? 'N/A';
    let temperatureVal = latest.temperature_c;
    let temperatureText = temperatureVal != null ? temperatureVal : 'N/A';
    let temperatureInt = temperatureText !== 'N/A' ? Math.round(temperatureVal) : 'N/A';
    let temperatureString = temperatureText !== 'N/A' ? `"${temperatureVal}"` : 'N/A';
    let humidityVal = humidity;
    let humidityText = humidityVal !== 'N/A' ? humidityVal : 'N/A';
    let humidityInt = humidityVal !== 'N/A' ? Math.round(humidityVal) : 'N/A';
    let humidityString = humidityVal !== 'N/A' ? `"${humidityVal}"` : 'N/A';
    let rssiVal = rssi;
    let rssiText = rssiVal !== 'N/A' ? rssiVal : 'N/A';
    let rssiInt = rssiVal !== 'N/A' ? Math.round(rssiVal) : 'N/A';
    let rssiString = rssiVal !== 'N/A' ? `"${rssiVal}"` : 'N/A';
    let rawText = formattedRaw;
    let rawInt = rawText !== 'N/A' ? rawText.length : 'N/A';
    let rawString = typeof rawData === 'string'
        ? rawData
        : (rawData !== undefined && rawData !== null ? pythonRepr(rawData) : '');
    deviceDiv.innerHTML = `
        <h3>Gerät: ${deviceId}</h3>
        <p>Temperatur: <span class="temperature">${latest.temperature_c || 'N/A'} °C</span></p>
        <p>Zeit: ${latest.timestamp_utc}</p>
        <p>Batterie: ${latest.battery_ok ? 'OK' : 'Niedrig'}</p>
        <p>Humidity: <span class="humidity">${humidity}</span></p>
        <p>RSSI: <span class="rssi">${rssi}</span></p>
        <textarea readonly style="width:100%; height:100px;">${JSON.stringify(deviceRawArrays[device.id])}</textarea>
        <p>Temperatur (text): ${temperatureText} °C</p>
        <p>Temperatur (int): ${temperatureInt} °C</p>
        <p>Temperatur (string): ${temperatureString} °C</p>
        <p>Humidity (text): ${humidityText}</p>
        <p>Humidity (int): ${humidityInt}</p>
        <p>Humidity (string): ${humidityString}</p>
        <p>RSSI (text): ${rssiText}</p>
        <p>RSSI (int): ${rssiInt}</p>
        <p>RSSI (string): ${rssiString}</p>
        <p>Raw Data (text): ${rawText}</p>
        <p>Raw Data (int): ${rawInt}</p>
        <p>Raw Data (string): ${rawString}</p>
        <p>Raw Str: ${raw_str}</p>
        <p>Normalized Str: ${normalized_str}</p>
    `;
}

async function loadChart() {
    // Für MVP, lade Daten von einem Gerät
    const devicesResponse = await fetch(`${API_BASE}/api/devices`);
    const devices = await devicesResponse.json();
    if (devices.length === 0) return;

    const deviceId = devices[0].id;
    const historyResponse = await fetch(`${API_BASE}/api/devices/${deviceId}/history?limit=50`);
    const history = await historyResponse.json();

    const labels = history.map(h => new Date(h.timestamp_utc).toLocaleTimeString());
    const data = history.map(h => h.temperature_c);

    if (chart) chart.destroy();
    chart = new Chart(document.getElementById('chart'), {
        type: 'line',
        data: {
            labels: labels,
            datasets: [{
                label: 'Temperatur (°C)',
                data: data,
                borderColor: 'rgb(75, 192, 192)',
                tension: 0.1
            }]
        }
    });
}

function connectWebSocket() {
    if (ws) ws.close();
    console.log('Attempting WebSocket connection');
    ws = new WebSocket('ws://localhost:8000/ws/dashboard');
    ws.onopen = () => console.log('WebSocket connection opened');
    ws.onmessage = (event) => {
        console.log('WebSocket message received:', event.data);
        const data = JSON.parse(event.data);
        console.log('Live Update:', data);
        updateDevice(data.device_id, data);
        loadChart();
    };
    ws.onerror = (error) => console.log('WebSocket error:', error);
    ws.onclose = (event) => {
        console.log('WebSocket connection closed');
        setTimeout(connectWebSocket, 5000);
    };
}

async function loadStatus() {
    try {
        const response = await fetch(`${API_BASE}/api/status`);
        const status = await response.json();
        const list = document.getElementById('statusList');
        list.innerHTML = '';
        for (const [component, stat] of Object.entries(status)) {
            const li = document.createElement('li');
            li.textContent = `${component}: ${stat}`;
            if (stat.includes('Fehler') || stat.includes('Nicht')) {
                li.style.color = 'red';
            } else {
                li.style.color = 'green';
            }
            list.appendChild(li);
        }
    } catch (error) {
        console.error('Status laden fehlgeschlagen:', error);
    }
}

async function runDiagnose() {
    const btn = document.getElementById('diagnoseBtn');
    const results = document.getElementById('diagnoseResults');
    const statusEl = document.getElementById('diagnoseStatus');
    const issuesEl = document.getElementById('diagnoseIssues');
    const sensorsEl = document.getElementById('diagnoseSensors');
    btn.disabled = true;
    btn.textContent = 'Diagnose läuft...';
    results.style.display = 'none';

    try {
        const response = await fetch(`${API_BASE}/api/diagnose`, { method: 'POST' });
        const data = await response.json();
        statusEl.textContent = `Status: ${data.status}`;
        issuesEl.textContent = `Probleme: ${data.issues.join(', ') || 'Keine'}`;
        sensorsEl.textContent = `Erkannte Sensoren: ${data.sensors.length > 0 ? data.sensors.join(', ') : 'Keine'}`;
        results.style.display = 'block';
    } catch (error) {
        alert('Diagnose-Fehler: ' + error);
    } finally {
        btn.disabled = false;
        btn.textContent = 'Diagnose ausführen';
    }
}

async function scanDevices() {
    const btn = document.getElementById('scanBtn');
    const results = document.getElementById('scanResults');
    const list = document.getElementById('deviceList');
    btn.disabled = true;
    btn.textContent = 'Scanne...';
    results.style.display = 'none';
    list.innerHTML = '';

    try {
        const response = await fetch(`${API_BASE}/api/scan`, { method: 'POST' });
        const data = await response.json();
        if (data.devices) {
            data.devices.forEach(device => {
                const li = document.createElement('li');
                li.textContent = device;
                list.appendChild(li);
            });
            results.style.display = 'block';
        } else if (data.error) {
            alert('Scan-Fehler: ' + data.error);
        }
    } catch (error) {
        alert('Netzwerkfehler: ' + error);
    } finally {
        btn.disabled = false;
        btn.textContent = 'Scan für Sender';
    }
}

async function broadbandScan() {
    const btn = document.getElementById('broadbandScanBtn');
    const results = document.getElementById('broadbandScanResults');
    const tbody = document.getElementById('broadbandTableBody');
    btn.disabled = true;
    btn.textContent = 'Scanne Breitband...';
    results.style.display = 'none';
    tbody.innerHTML = '';

    try {
        const response = await fetch(`${API_BASE}/api/broadband_scan`, { method: 'POST' });
        const data = await response.json();
        if (data.devices) {
            data.devices.forEach(device => {
                const tr = document.createElement('tr');
                tr.innerHTML = `
                    <td>${device.model}</td>
                    <td>${device.frequency}</td>
                    <td>${device.id}</td>
                    <td>${device.rssi || 'N/A'}</td>
                `;
                tbody.appendChild(tr);
            });
            results.style.display = 'block';
        } else if (data.error) {
            alert('Breitband-Scan-Fehler: ' + data.error);
        }
    } catch (error) {
        alert('Netzwerkfehler: ' + error);
    } finally {
        btn.disabled = false;
        btn.textContent = 'Breitband-Scan';
    }
}

document.addEventListener('DOMContentLoaded', () => {
    document.getElementById('diagnoseBtn').addEventListener('click', runDiagnose);
    document.getElementById('scanBtn').addEventListener('click', scanDevices);
    document.getElementById('broadbandScanBtn').addEventListener('click', broadbandScan);
    loadStatus();
    loadDevices();
    loadChart();
    connectWebSocket();
    setInterval(() => {
        loadStatus();
    }, 10000); // Update alle 10s
});
