const API_BASE = "";
const SENSOR_LOG_ENDPOINT = "/sensordata.log";
const POLL_INTERVAL_MS = 15_000;

const statusList = document.getElementById("status-list");
const statusLastUpdate = document.getElementById("status-last-update");
const errorBanner = document.getElementById("sensor-errors");
const sensorTableBody = document.getElementById("sensor-table-body");

const stateClassMap = {
  ready: "ready",
  running: "running",
  starting: "starting",
  error: "error",
};

const statusRowClassMap = {
  online: "sensor-status-online",
  stale: "sensor-status-stale",
  offline: "sensor-status-offline",
  unknown: "sensor-status-unknown",
};

const escapeHtml = (value) =>
  value
    .toString()
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");

async function safeFetch(url, options = {}) {
  const response = await fetch(url, { cache: "no-store", ...options });
  if (!response.ok) {
    throw new Error(`HTTP ${response.status} ${response.statusText}`);
  }
  return response;
}

function renderStatus(status) {
  statusList.innerHTML = "";
  const services = status.services || {};

  Object.entries(services).forEach(([service, state]) => {
    const li = document.createElement("li");
    const stateClass = stateClassMap[state] || "";
    li.innerHTML = `<span>${escapeHtml(service)}</span><span class="status-state ${stateClass}">${escapeHtml(
      state
    )}</span>`;
    statusList.appendChild(li);
  });

  if (statusList.children.length === 0) {
    const li = document.createElement("li");
    li.textContent = "Noch keine Statusmeldungen.";
    statusList.appendChild(li);
  }

  if (status.last_update) {
    statusLastUpdate.textContent = `Letztes Update: ${status.last_update}`;
  } else {
    statusLastUpdate.textContent = "Keine Statusdaten verfügbar.";
  }
}

function renderErrors(errors) {
  if (errors.length === 0) {
    errorBanner.classList.add("hidden");
    errorBanner.textContent = "";
    return;
  }
  errorBanner.classList.remove("hidden");
  errorBanner.textContent = errors.join(" | ");
}

function normalizeNumber(value) {
  if (value === null || value === undefined) {
    return null;
  }
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : null;
}

function parseTimestamp(value) {
  if (!value) return null;
  let ts = value.trim();
  if (!ts) return null;
  if (!ts.includes("T")) {
    ts = ts.replace(" ", "T");
  }
  if (!/[zZ]|[+-]\d\d:\d\d$/.test(ts)) {
    ts = `${ts}Z`;
  }
  const epoch = Date.parse(ts);
  return Number.isFinite(epoch) ? epoch : null;
}

function determineStatus(lastSeenEpoch) {
  if (!Number.isFinite(lastSeenEpoch)) {
    return "unknown";
  }
  const age = Date.now() - lastSeenEpoch;
  if (age <= 5 * 60 * 1000) return "online";
  if (age <= 15 * 60 * 1000) return "stale";
  return "offline";
}

function formatTemperature(value) {
  if (value === null || Number.isNaN(value)) return "–";
  return `${Number(value).toFixed(1)} °C`;
}

function formatHumidity(value) {
  if (value === null || Number.isNaN(value)) return "–";
  return `${Number(value).toFixed(1)} %`;
}

function formatBattery(value) {
  if (value === null || value === undefined) return "–";
  return value ? "OK" : "Niedrig";
}

function formatRssi(value) {
  if (value === null || Number.isNaN(value)) return "–";
  return `${Number(value).toFixed(1)} dBm`;
}

function formatChannel(value) {
  if (value === null || value === undefined || value === "") return "–";
  return String(value);
}

function formatRaw(value) {
  if (value === null || value === undefined) return "";
  if (typeof value === "string") return value;
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

function renderSensors(rows) {
  sensorTableBody.innerHTML = "";
  if (rows.length === 0) {
    const tr = document.createElement("tr");
    const td = document.createElement("td");
    td.colSpan = 9;
    td.className = "placeholder";
    td.textContent = "Keine Messwerte vorhanden.";
    tr.appendChild(td);
    sensorTableBody.appendChild(tr);
    return;
  }

  rows.sort((a, b) => {
    if (a.lastSeenEpoch === null && b.lastSeenEpoch === null) {
      return a.device_id.localeCompare(b.device_id);
    }
    if (a.lastSeenEpoch === null) return 1;
    if (b.lastSeenEpoch === null) return -1;
    return b.lastSeenEpoch - a.lastSeenEpoch;
  });

  rows.forEach((row) => {
    const statusKey = row.status ?? "unknown";
    const statusClass = statusRowClassMap[statusKey] || "sensor-status-unknown";
    const statusText = statusKey.charAt(0).toUpperCase() + statusKey.slice(1);
    const statusDot = `<span class="status-dot ${statusKey}" title="Status: ${escapeHtml(statusText)}"></span>`;

    const tr = document.createElement("tr");
    tr.classList.add(statusClass);
    tr.innerHTML = `
      <td>${statusDot}<span class="status-label">${escapeHtml(statusText)}</span><span class="sensor-device-id">${escapeHtml(
        row.device_id
      )}</span></td>
      <td>${escapeHtml(row.sensor_type || "–")}</td>
      <td>${escapeHtml(formatTemperature(row.temperature_c))}</td>
      <td>${escapeHtml(formatHumidity(row.humidity))}</td>
      <td>${escapeHtml(formatBattery(row.battery_ok))}</td>
      <td>${escapeHtml(formatRssi(row.rssi_dbm))}</td>
      <td>${escapeHtml(row.timestamp_utc || "–")}</td>
      <td>${escapeHtml(formatChannel(row.channel))}</td>
      <td><code>${escapeHtml(formatRaw(row.raw))}</code></td>
    `;
    sensorTableBody.appendChild(tr);
  });
}

function parseSensorLog(text) {
  const segments = text.split("------------");
  const entries = [];
  for (const segment of segments) {
    const trimmed = segment.trim();
    if (!trimmed) continue;
    try {
      entries.push(JSON.parse(trimmed));
    } catch (error) {
      console.warn("[SensorV2] Konnte Log-Segment nicht parsen:", trimmed, error);
    }
  }
  return entries;
}

function buildRowsFromEntries(entries) {
  const byDevice = new Map();

  entries.forEach((entry) => {
    const normalized = entry.normalized || {};
    const rawEntry = entry.raw || {};

    const deviceId = normalized.device_id || entry.device_id;
    if (!deviceId) return;

    const timestamp = normalized.timestamp_utc || entry.timestamp_utc || null;
    const lastSeenEpoch = parseTimestamp(timestamp);

    const humidity =
      normalizeNumber(normalized.humidity) ?? normalizeNumber(rawEntry.humidity);
    const temperature =
      normalizeNumber(normalized.temperature_c ?? normalized.temperature_C) ??
      normalizeNumber(rawEntry.temperature_c ?? rawEntry.temperature_C);

    const row = {
      device_id: String(deviceId),
      sensor_type: normalized.protocol || normalized.model || rawEntry.model || "–",
      temperature_c: temperature,
      humidity,
      battery_ok:
        typeof normalized.battery_ok === "boolean"
          ? normalized.battery_ok
          : normalized.battery_ok === null || normalized.battery_ok === undefined
          ? null
          : Boolean(normalized.battery_ok),
      rssi_dbm: normalizeNumber(normalized.rssi_dbm ?? rawEntry.rssi ?? rawEntry.snr),
      timestamp_utc: timestamp,
      channel: normalized.channel ?? rawEntry.channel ?? null,
      raw: normalized.raw || rawEntry,
      lastSeenEpoch,
    };

    row.status = determineStatus(row.lastSeenEpoch);

    const existing = byDevice.get(row.device_id);
    if (!existing || (row.lastSeenEpoch ?? -Infinity) > (existing.lastSeenEpoch ?? -Infinity)) {
      byDevice.set(row.device_id, row);
    }
  });

  return Array.from(byDevice.values());
}

async function loadRuntimeStatus(errors) {
  try {
    const response = await safeFetch(`${API_BASE}/api/runtime-status`);
    const status = await response.json();
    if (!status || typeof status !== "object") {
      errors.push("Ungültige Statusdaten erhalten.");
      return;
    }
    renderStatus(status);
  } catch (error) {
    errors.push(`Status konnte nicht geladen werden: ${error.message}`);
  }
}

async function loadSensorsFromFile(errors) {
  try {
    const response = await fetch(`${SENSOR_LOG_ENDPOINT}?v=${Date.now()}`, { cache: "no-store" });
    if (response.status === 404) {
      renderSensors([]);
      return;
    }
    if (!response.ok) {
      throw new Error(`HTTP ${response.status} ${response.statusText}`);
    }

    const text = await response.text();
    if (!text.trim()) {
      renderSensors([]);
      return;
    }

    const entries = parseSensorLog(text);
    console.log("[SensorV2] Geladene Log-Einträge:", entries.length);
    const rows = buildRowsFromEntries(entries);
    renderSensors(rows);
  } catch (error) {
    errors.push(`Sensordaten konnten nicht geladen werden: ${error.message}`);
    renderSensors([]);
  }
}

async function bootstrap() {
  const errors = [];
  await Promise.all([loadRuntimeStatus(errors), loadSensorsFromFile(errors)]);
  renderErrors(errors);
}

async function refreshSensors() {
  const errors = [];
  await loadSensorsFromFile(errors);
  renderErrors(errors);
}

document.addEventListener("DOMContentLoaded", () => {
  bootstrap();
  setInterval(refreshSensors, POLL_INTERVAL_MS);
});
