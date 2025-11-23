const LOG_PATH = '/temperature_history.log';
const DEVICE_META = {
  '101': 'Nexus-TH #101',
  '189': 'Nexus-TH #189',
};
const CHART_COLORS = {
  temp101: 'rgba(255, 99, 132, 0.9)',
  hum101: 'rgba(255, 159, 64, 0.9)',
  temp189: 'rgba(54, 162, 235, 0.9)',
  hum189: 'rgba(75, 192, 192, 0.9)',
};
let chartInstance = null;

document.addEventListener('DOMContentLoaded', () => {
  refresh();
  setInterval(refresh, 30000);
});

async function refresh() {
  try {
    const response = await fetch(`${LOG_PATH}?ts=${Date.now()}`, { cache: 'no-store' });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const text = await response.text();
    const entries = parseLog(text);
    renderFirstEntry(entries);
    renderSummary(entries);
    renderChart(entries);
  } catch (error) {
    console.error('Could not load temperature history:', error);
    showPlaceholder('Error loading data.');
  }
}

function parseLog(text) {
  if (!text.trim()) return [];
  const rows = text
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const [timestamp, deviceId, temp, hum] = line.split(',');
      if (!timestamp || !deviceId || !DEVICE_META[deviceId]) return null;
      return {
        raw: line,
        timestamp,
        deviceId,
        temperature: temp ? Number(temp) : null,
        humidity: hum ? Number(hum) : null,
      };
    })
    .filter(Boolean);
  return rows.sort((a, b) => new Date(a.timestamp) - new Date(b.timestamp));
}

function renderFirstEntry(entries) {
  const label = document.getElementById('first-entry');
  if (!label) return;
  if (entries.length === 0) {
    label.textContent = 'Waiting for data…';
  } else {
    label.textContent = `First entry: ${entries[0].raw}`;
  }
}

function renderSummary(entries) {
  const container = document.getElementById('summary-cards');
  if (!container) return;
  container.innerHTML = '';

  const grouped = groupByDevice(entries);
  const deviceIds = Object.keys(DEVICE_META);

  if (deviceIds.every((id) => !grouped[id] || grouped[id].length === 0)) {
    container.innerHTML = '<div class="summary-card placeholder">Waiting for data…</div>';
    return;
  }

  deviceIds.forEach((deviceId) => {
    const readings = grouped[deviceId] || [];
    const latest = readings[readings.length - 1];
    const card = document.createElement('div');
    card.className = 'summary-card';
    if (!latest) {
      card.innerHTML = `
        <h3>${DEVICE_META[deviceId]}</h3>
        <p>No data yet.</p>
      `;
    } else {
      card.innerHTML = `
        <h3>${DEVICE_META[deviceId]}</h3>
        <p><strong>Temperature:</strong> ${formatValue(latest.temperature, '°C')}</p>
        <p><strong>Humidity:</strong> ${formatValue(latest.humidity, '%')}</p>
        <p class="timestamp">${formatTimestamp(latest.timestamp)}</p>
      `;
    }
    container.appendChild(card);
  });
}

function renderChart(entries) {
  const container = document.getElementById('chart-container');
  if (!container) return;
  container.innerHTML = '';

  const grouped = groupByDevice(entries);
  const deviceIds = Object.keys(DEVICE_META);

  if (deviceIds.every((id) => !grouped[id] || grouped[id].length === 0)) {
    container.innerHTML = '<p class="placeholder">Waiting for data…</p>';
    if (chartInstance) {
      chartInstance.destroy();
      chartInstance = null;
    }
    return;
  }

  const timeline = buildTimeline(entries);
  const datasets = [];

  deviceIds.forEach((deviceId) => {
    const readings = grouped[deviceId] || [];
    if (readings.length === 0) return;

    const lookup = new Map(readings.map((entry) => [entry.timestamp, entry]));
    const temps = timeline.map((ts) => (lookup.get(ts)?.temperature ?? null));
    const hums = timeline.map((ts) => (lookup.get(ts)?.humidity ?? null));

    datasets.push(
      {
        label: `${DEVICE_META[deviceId]} Temperature`,
        data: temps,
        borderColor: deviceId === '101' ? CHART_COLORS.temp101 : CHART_COLORS.temp189,
        backgroundColor: 'transparent',
        yAxisID: 'y',
        spanGaps: true,
      },
      {
        label: `${DEVICE_META[deviceId]} Humidity`,
        data: hums,
        borderColor: deviceId === '101' ? CHART_COLORS.hum101 : CHART_COLORS.hum189,
        backgroundColor: 'transparent',
        yAxisID: 'y1',
        spanGaps: true,
      }
    );
  });

  if (chartInstance) chartInstance.destroy();

  const canvas = document.createElement('canvas');
  canvas.height = 320;
  container.appendChild(canvas);

  chartInstance = new Chart(canvas.getContext('2d'), {
    type: 'line',
    data: {
      labels: timeline.map(formatShortTimestamp),
      datasets,
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      interaction: { mode: 'index', intersect: false },
      scales: {
        y: {
          title: { display: true, text: 'Temperature (°C)' },
          ticks: { callback: (value) => `${value}°C` },
        },
        y1: {
          position: 'right',
          title: { display: true, text: 'Humidity (%)' },
          grid: { drawOnChartArea: false },
          ticks: { callback: (value) => `${value}%` },
        },
      },
      plugins: {
        legend: { position: 'bottom' },
      },
    },
  });
}

function buildTimeline(entries) {
  return Array.from(new Set(entries.map((entry) => entry.timestamp)))
    .sort((a, b) => new Date(a) - new Date(b));
}

function groupByDevice(entries) {
  return entries.reduce((acc, entry) => {
    if (!acc[entry.deviceId]) acc[entry.deviceId] = [];
    acc[entry.deviceId].push(entry);
    return acc;
  }, {});
}

function formatValue(value, suffix) {
  if (value === null || value === undefined || Number.isNaN(value)) return '–';
  const rounded = Math.round((value + Number.EPSILON) * 10) / 10;
  return `${rounded}${suffix}`;
}

function formatTimestamp(value) {
  if (!value) return '–';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString();
}

function formatShortTimestamp(value) {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleTimeString();
}

function showPlaceholder(message) {
  const summary = document.getElementById('summary-cards');
  if (summary) summary.innerHTML = `<div class="summary-card placeholder">${message}</div>`;
  const chart = document.getElementById('chart-container');
  if (chart) chart.innerHTML = `<p class="placeholder">${message}</p>`;
  const firstEntry = document.getElementById('first-entry');
  if (firstEntry) firstEntry.textContent = message;
}
