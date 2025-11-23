const HUMIDITY_VALUES = [30, 35, 40, 45, 50, 55, 60, 65, 70, 75, 80, 85, 90];
const TEMPERATURE_VALUES = Array.from({ length: 16 }, (_, i) => 20 + i); // 20°C … 35°C

const SENSOR_LOG_ENDPOINT = '/sensordata.log';
const SENSOR_ID = '101';
const REFRESH_INTERVAL_MS = 30_000;

let latestReading = null;
let lastCalculation = null;
let highlightedCell = null;

let statusBox;
let statusLabel;
let statusText;
let manualBox;
let calculatedBox;
let loadBtn;
let calculateBtn;
let showBtn;
let tableBody;

document.addEventListener('DOMContentLoaded', () => {
  statusBox = document.getElementById('statusBox');
  statusLabel = statusBox ? statusBox.querySelector('span') : null;
  statusText = document.getElementById('statusText');
  manualBox = document.getElementById('manualReading');
  calculatedBox = document.getElementById('calculatedVpd');
  loadBtn = document.getElementById('loadLatestBtn');
  calculateBtn = document.getElementById('calculateVpdBtn');
  showBtn = document.getElementById('showVpdBtn');
  tableBody = document.querySelector('#vpdTable tbody');

  // Traffic light setup
  const trafficLight = document.getElementById('vpd-indicator');
  if (trafficLight) {
    const lights = trafficLight.querySelectorAll('.light');
    const lightWraps = trafficLight.querySelectorAll('.light-wrap');
    window.updateTrafficLight = function(zoneClass) {
      console.log('Updating traffic light for zone:', zoneClass);
      lights.forEach(light => light.classList.remove('active'));
      lightWraps.forEach((wrap) => wrap.classList.remove('active'));
      const activeLight = trafficLight.querySelector(`[data-status="${zoneClass}"]`);
      if (activeLight) {
        activeLight.classList.add('active');
        activeLight.closest('.light-wrap')?.classList.add('active');
        console.log('Activated light for:', zoneClass);
      } else {
        console.warn('No light found for zone:', zoneClass);
      }
    };
  }

  buildVpdTable();
  loadLatestReading('auto');
  setInterval(() => loadLatestReading('auto'), REFRESH_INTERVAL_MS);

  loadBtn?.addEventListener('click', () => loadLatestReading('manual'));
  calculateBtn?.addEventListener('click', handleCalculateClick);
  showBtn?.addEventListener('click', handleShowClick);
});

function buildVpdTable() {
  if (!tableBody) {
    return;
  }

  tableBody.innerHTML = '';
  TEMPERATURE_VALUES.forEach((temp) => {
    const row = document.createElement('tr');

    const tempCell = document.createElement('td');
    tempCell.className = 'tempC';
    tempCell.dataset.temp = String(temp);
    tempCell.textContent = `${temp}°C`;
    row.appendChild(tempCell);

    HUMIDITY_VALUES.forEach((humidity) => {
      const vpd = calculateVpd(temp, humidity);
      const zone = zoneForValue(vpd);

      const cell = document.createElement('td');
      cell.dataset.temp = String(temp);
      cell.dataset.humidity = String(humidity);
      cell.dataset.vpd = vpd.toFixed(2);
      cell.classList.add(zone.className);
      cell.innerHTML = `
        <div class="cell-value">${vpd.toFixed(2)}</div>
        <span>${zone.shortLabel}</span>
      `;
      cell.title = `${temp}°C · ${humidity}% RH`;

      row.appendChild(cell);
    });

    tableBody.appendChild(row);
  });
}

function loadLatestReading(source) {
  fetch(SENSOR_LOG_ENDPOINT, { cache: 'no-store' })
    .then((response) => {
      if (!response.ok) {
        throw new Error(`HTTP ${response.status} ${response.statusText}`);
      }
      return response.text();
    })
    .then((text) => {
      const readings = extractReadings(text);
      if (readings.length === 0) {
        applyNoDataState('Keine Daten für Sensor 101 verfügbar.', source);
        return;
      }

      const reading = readings[0];
      const hasChanged = !latestReading || latestReading.timestamp !== reading.timestamp;
      latestReading = reading;

      updateStatus(reading);
      updateManualBox(reading);

      if (hasChanged) {
        resetCalculatedState();
      }
    })
    .catch((error) => {
      console.error('VPD load error:', error);
      applyNoDataState('Fehler beim Laden der Sensordaten.', source);
    });
}

function extractReadings(rawText) {
  return rawText
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.startsWith('{') && line.endsWith('}'))
    .map((line) => {
      try {
        const parsed = JSON.parse(line);
        const base = parsed.normalized ?? parsed;
        const deviceId = String(base.device_id ?? '');

        if (deviceId !== SENSOR_ID) {
          return null;
        }

        const temperature = Number(base.temperature_c ?? base.temperature_C);
        const humidity = Number(base.humidity);
        if (!Number.isFinite(temperature) || !Number.isFinite(humidity)) {
          return null;
        }

        const timestampRaw = base.timestamp_utc ?? parsed.timestamp_utc ?? null;
        const timestamp = timestampRaw || '';

        return {
          sensor: deviceId,
          temperature,
          humidity,
          timestamp,
          vpd: calculateVpd(temperature, humidity),
        };
      } catch (error) {
        console.warn('Failed to parse log line', line, error);
        return null;
      }
    })
    .filter((entry) => entry !== null)
    .sort((a, b) => toDate(b.timestamp) - toDate(a.timestamp));
}

function handleCalculateClick() {
  if (!latestReading) {
    updateManualBox(null, 'Keine Messung gefunden. Bitte zuerst "Sensor 101 laden" verwenden.');
    return;
  }

  const zone = zoneForValue(latestReading.vpd);
  lastCalculation = { ...latestReading, zone };

  if (calculatedBox) {
    calculatedBox.classList.remove('hidden');
    calculatedBox.dataset.zone = zone.className;
    calculatedBox.innerHTML = `
      <strong>${latestReading.vpd.toFixed(2)} kPa</strong>
      <span>${latestReading.temperature.toFixed(1)}°C · ${latestReading.humidity.toFixed(0)}% RH</span>
      <small>${zone.note}</small>
    `;
  }

  // Update traffic light on calculation
  if (typeof window.updateTrafficLight === 'function') {
    const raw = zone.className.replace('zone-', '');
    const lightStatus = raw === 'prop' ? 'propagation' : raw;
    window.updateTrafficLight(lightStatus);
  } else {
    console.warn('updateTrafficLight function not available');
  }
}

function handleShowClick() {
  if (!tableBody) {
    return;
  }

  if (!lastCalculation) {
    if (calculatedBox) {
      calculatedBox.classList.remove('hidden');
      calculatedBox.removeAttribute('data-zone');
      calculatedBox.innerHTML = `
        <strong>Hinweis</strong>
        <span>Bitte zuerst "VPD berechnen" ausführen.</span>
      `;
    }
    return;
  }

  highlightCell(lastCalculation.temperature, lastCalculation.humidity);
}

function highlightCell(temp, humidity) {
  if (!tableBody) {
    return;
  }

  if (highlightedCell) {
    highlightedCell.classList.remove('table-highlight');
    highlightedCell = null;
  }

  const nearestTemp = findNearest(temp, TEMPERATURE_VALUES);
  const nearestHumidity = findNearest(humidity, HUMIDITY_VALUES);
  const selector = `td[data-temp="${nearestTemp}"][data-humidity="${nearestHumidity}"]`;
  const cell = tableBody.querySelector(selector);

  if (cell) {
    cell.classList.add('table-highlight');
    highlightedCell = cell;
    cell.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'center' });
  }
}

function updateStatus(reading) {
  if (!statusBox || !statusLabel || !statusText) {
    return;
  }

  const zone = zoneForValue(reading.vpd);
  statusBox.dataset.zone = zone.className;
  statusLabel.textContent = zone.label;
  statusText.innerHTML = `
    <strong>${reading.vpd.toFixed(2)} kPa</strong>
    <span>${reading.temperature.toFixed(1)}°C · ${reading.humidity.toFixed(0)}% RH</span>
    <small>${zone.note}</small>
  `;

  // Update traffic light
  if (typeof window.updateTrafficLight === 'function') {
    const raw = zone.className.replace('zone-', '');
    const lightStatus = raw === 'prop' ? 'propagation' : raw;
    window.updateTrafficLight(lightStatus);
  } else {
    console.warn('updateTrafficLight function not available');
  }
}

function updateManualBox(reading, message) {
  if (!manualBox) {
    return;
  }

  manualBox.classList.remove('hidden');

  if (!reading) {
    manualBox.removeAttribute('data-zone');
    manualBox.innerHTML = `
      <strong>Sensor 101</strong>
      <span>${message}</span>
    `;
    return;
  }

  const zone = zoneForValue(reading.vpd);
  manualBox.dataset.zone = zone.className;
  manualBox.innerHTML = `
    <strong>Sensor 101</strong>
    <span>Temperatur: ${reading.temperature.toFixed(1)}°C</span>
    <span>Rel. Luftfeuchte: ${reading.humidity.toFixed(0)}%</span>
    <small>VPD: ${reading.vpd.toFixed(2)} kPa · ${formatTimestamp(reading.timestamp)}</small>
  `;
}

function applyNoDataState(message, source) {
  latestReading = null;

  if (statusBox) {
    statusBox.removeAttribute('data-zone');
  }
  if (statusLabel) {
    statusLabel.textContent = 'Live reading';
  }
  if (statusText) {
    statusText.textContent = message;
  }

  if (source === 'manual') {
    updateManualBox(null, message);
  }

  resetCalculatedState();
}

function resetCalculatedState() {
  lastCalculation = null;

  if (calculatedBox) {
    calculatedBox.classList.add('hidden');
    calculatedBox.removeAttribute('data-zone');
    calculatedBox.textContent = '';
  }

  if (highlightedCell) {
    highlightedCell.classList.remove('table-highlight');
    highlightedCell = null;
  }
}

function zoneForValue(vpd) {
  console.log('Determining zone for VPD:', vpd);
  if (vpd < 0.4) {
    console.log('Zone: danger (< 0.4 kPa)');
    return {
      className: 'zone-danger',
      label: 'Danger Zone',
      shortLabel: 'Danger',
      note: 'VPD ist zu niedrig – Luft zu feucht, Schimmelgefahr.',
    };
  }
  if (vpd < 0.8) {
    console.log('Zone: propagation (0.4-0.8 kPa)');
    return {
      className: 'zone-prop',
      label: 'Propagation / Early Veg',
      shortLabel: 'Propagation',
      note: 'Perfekter Bereich für Stecklinge und Keimlinge.',
    };
  }
  if (vpd < 1.2) {
    console.log('Zone: veg (0.8-1.2 kPa)');
    return {
      className: 'zone-veg',
      label: 'Early Flower / Late Veg',
      shortLabel: 'Veg',
      note: 'Ideal für kräftiges vegetatives Wachstum.',
    };
  }
  if (vpd <= 1.6) {
    console.log('Zone: flower (1.2-1.6 kPa)');
    return {
      className: 'zone-flower',
      label: 'Mid / Late Flower',
      shortLabel: 'Flower',
      note: 'Optimal für schwere Blüte und Fruchtansatz.',
    };
  }
  console.log('Zone: danger (> 1.6 kPa)');
  return {
    className: 'zone-danger',
    label: 'Danger Zone',
    shortLabel: 'Danger',
    note: 'VPD ist zu hoch – Luft zu trocken, Transpirationsstress.',
  };
}

function calculateVpd(tempC, humidity) {
  const saturationVaporPressure = 0.6108 * Math.exp((17.27 * tempC) / (tempC + 237.3));
  const actualVaporPressure = saturationVaporPressure * (humidity / 100);
  return Number((saturationVaporPressure - actualVaporPressure).toFixed(2));
}

function formatTimestamp(value) {
  if (!value) {
    return 'Zeitpunkt unbekannt';
  }
  const date = toDate(value);
  if (Number.isNaN(date.getTime())) {
    return value;
  }
  return date.toLocaleString();
}

function toDate(value) {
  if (!value) {
    return new Date(0);
  }
  const normalised = value.includes('T') ? value : `${value.replace(' ', 'T')}Z`;
  const date = new Date(normalised);
  return Number.isNaN(date.getTime()) ? new Date(0) : date;
}

function findNearest(value, candidates) {
  return candidates.reduce((closest, candidate) => {
    return Math.abs(candidate - value) < Math.abs(closest - value) ? candidate : closest;
  }, candidates[0]);
}
