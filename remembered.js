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

// Remembered Devices JavaScript
const API_BASE = 'http://localhost:8000';

let chart;
let rememberedIds = [];
let ws;
let deviceRawArrays = {};

async function getRememberedDevices() {
    try {
        const response = await fetch(`${API_BASE}/api/remembered_devices`);
        if (!response.ok) return [];
        return await response.json();
    } catch (error) {
        console.error('Error fetching remembered devices:', error);
        return [];
    }
}

async function loadDevices() {
    try {
        const response = await fetch(`${API_BASE}/api/devices`);
        const allDevices = await response.json();
        rememberedIds = await getRememberedDevices();
        const rememberedDeviceIds = rememberedIds.map(r => r.device_id);
        const rememberedDevices = allDevices.filter(device => rememberedDeviceIds.includes(device.id));

        const container = document.getElementById('devices');
        container.innerHTML = '';
        for (const device of rememberedDevices) {
            const latestResponse = await fetch(`${API_BASE}/api/devices/${device.id}/latest`);
            const latest = await latestResponse.json();
            console.log('latest.raw_data:', latest.raw_data);
            let parsedData = {};
            let humidity = 'N/A';
            let rssi = 'N/A';
            let formatted = latest.raw_data;
            let raw_str = latest.raw || '';
            deviceRawArrays[device.id] = [raw_str];
            let normalized_obj = {
                device_id: latest.device_id,
                timestamp_utc: latest.timestamp_utc,
                temperature_c: latest.temperature_c,
                battery_ok: latest.battery_ok,
                rssi_dbm: latest.rssi_dbm,
                raw: latest.raw
            };
            let normalized_str = JSON.stringify(normalized_obj);
            try {
                parsedData = latest.raw_data ? JSON.parse(latest.raw_data) : {};
                console.log('Parsed data:', parsedData);
                humidity = parsedData.humidity || 'N/A';
                rssi = parsedData.rssi || parsedData.snr || 'N/A';
                formatted = pythonRepr(parsedData);
            } catch (error) {
                console.error('Error parsing raw_data:', error);
            }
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
            let rawText = formatted;
            let rawInt = formatted.length;
            let rawString = `"${latest.raw_data || ''}"`;
            const div = document.createElement('div');
            div.className = 'device';
            div.id = `device-${device.id}`;
            div.innerHTML = `
                <h3>Gerät: ${device.id}</h3>
                <p>Temperatur: <span class="temperature">${latest.temperature_c || 'N/A'} °C</span></p>
                <p>Zeit: ${latest.timestamp_utc}</p>
                <p>Batterie: ${latest.battery_ok ? 'OK' : 'Niedrig'}</p>
                <p>Humidity: <span class="humidity">${humidity}</span></p>
                <p>RSSI: <span class="rssi">${rssi}</span></p>
                <textarea id="raw-${device.id}" readonly style="width:100%; height:100px;">${JSON.stringify(deviceRawArrays[device.id])}</textarea>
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
                <button class="unrememberBtn" data-id="${device.id}">Nicht mehr erinnern</button>
            `;
            container.appendChild(div);
        }

        // Add event listeners for unremember buttons
        document.querySelectorAll('.unrememberBtn').forEach(btn => {
            btn.addEventListener('click', (e) => {
                const id = e.target.dataset.id;
                unrememberDevice(id);
            });
        });
    } catch (error) {
        console.error('Fehler beim Laden der erinnerten Geräte:', error);
    }
}

async function unrememberDevice(id) {
    try {
        await fetch(`${API_BASE}/api/remembered_devices/${id}`, { method: 'DELETE' });
        loadDevices();
    } catch (error) {
        console.error('Error unremembering device:', error);
    }
}

async function loadChart() {
    const rememberedIds = await getRememberedDevices();
    if (rememberedIds.length === 0) return;

    // For MVP, load data from the first remembered device
    const deviceId = rememberedIds[0];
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

function updateDeviceDisplay(data) {
    const div = document.getElementById(`device-${data.device_id}`);
    if (!div) return;

    let parsedData = {};
    let humidity = 'N/A';
    let rssi = 'N/A';
    let formatted = data.raw_data;
    let raw_str = data.raw_str || '';
    if (!deviceRawArrays[data.device_id]) deviceRawArrays[data.device_id] = [];
    deviceRawArrays[data.device_id].push(raw_str);
    let normalized_str = data.normalized_str || '';
    try {
        parsedData = data.raw_data ? JSON.parse(data.raw_data) : {};
        humidity = parsedData.humidity || 'N/A';
        rssi = parsedData.rssi || parsedData.snr || 'N/A';
        formatted = pythonRepr(parsedData);
    } catch (error) {
        console.error('Error parsing raw_data:', error);
    }

    div.querySelector('.temperature').textContent = `${data.temperature_c || 'N/A'} °C`;
    div.querySelector('p:nth-child(3)').textContent = `Zeit: ${data.timestamp_utc}`;
    div.querySelector('p:nth-child(4)').textContent = `Batterie: ${data.battery_ok ? 'OK' : 'Niedrig'}`;
    div.querySelector('.humidity').textContent = humidity;
    div.querySelector('.rssi').textContent = rssi;
    document.getElementById(`raw-${data.device_id}`).value = JSON.stringify(deviceRawArrays[data.device_id]);

    // Update additional display fields
    let temperatureVal = data.temperature_c;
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
    let rawText = formatted;
    let rawInt = formatted.length;
    let rawString = `"${data.raw_data || ''}"`;

    // Assuming the p elements are in order, update them
    const ps = div.querySelectorAll('p');
    ps[4].textContent = `Temperatur (text): ${temperatureText} °C`; // p:nth-child(6) but adjusted
    ps[5].textContent = `Temperatur (int): ${temperatureInt} °C`;
    ps[6].textContent = `Temperatur (string): ${temperatureString} °C`;
    ps[7].textContent = `Humidity (text): ${humidityText}`;
    ps[8].textContent = `Humidity (int): ${humidityInt}`;
    ps[9].textContent = `Humidity (string): ${humidityString}`;
    ps[10].textContent = `RSSI (text): ${rssiText}`;
    ps[11].textContent = `RSSI (int): ${rssiInt}`;
    ps[12].textContent = `RSSI (string): ${rssiString}`;
    ps[13].textContent = `Raw Data (text): ${rawText}`;
    ps[14].textContent = `Raw Data (int): ${rawInt}`;
    ps[15].textContent = `Raw Data (string): ${rawString}`;
    ps[16].textContent = `Raw Str: ${raw_str}`;
    ps[17].textContent = `Normalized Str: ${normalized_str}`;
}

function connectWebSocket() {
    if (ws) ws.close();
    ws = new WebSocket('ws://localhost:8000/ws/dashboard');
    ws.onmessage = (event) => {
        const data = JSON.parse(event.data);
        console.log('Live Update:', data);
        const rememberedDeviceIds = rememberedIds.map(r => r.device_id);
        if (rememberedDeviceIds.includes(data.device_id)) {
            updateDeviceDisplay(data);
        }
    };
    ws.onerror = (error) => console.error('WS Error:', error);
    ws.onclose = () => setTimeout(connectWebSocket, 5000);
}

document.addEventListener('DOMContentLoaded', () => {
    loadDevices();
    loadChart();
    connectWebSocket();
});