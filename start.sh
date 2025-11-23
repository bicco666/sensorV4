#!/usr/bin/env bash
# Bootstrap script for the SensorV2 stack. Starts the backend/API,
# prepares the database and ensures runtime status information is
# available for the frontend as file and endpoint.

set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
LOGS_DIR="${ROOT_DIR}/logs"
STATUS_LOG="${LOGS_DIR}/status.log"
STATUS_JSON="${LOGS_DIR}/status.json"

mkdir -p "${LOGS_DIR}"

cd "${ROOT_DIR}"

log_status() {
  local message="$1"
  local service="${2:-system}"
  local state="${3:-info}"
  python - "$message" "$service" "$state" "$STATUS_LOG" "$STATUS_JSON" <<'PY'
import sys
from pathlib import Path
from status_reporter import update_status

message, service, state, log_path, json_path = sys.argv[1:6]
update_status(
    message,
    service=service,
    state=state,
    log_path=Path(log_path),
    json_path=Path(json_path),
)
PY
}

log_status "Startvorgang initialisiert" "system" "starting"

if [[ -d "${ROOT_DIR}/venv" ]]; then
  # shellcheck source=/dev/null
  source "${ROOT_DIR}/venv/bin/activate"
  log_status "Python virtualenv aktiviert" "backend" "ready"
else
  log_status "Python virtualenv nicht gefunden" "backend" "error"
  echo "Warnung: virtuelle Umgebung fehlt" >&2
fi

log_status "Datenbanktabellen werden geprüft" "database" "starting"
python "${ROOT_DIR}/models.py"
log_status "Datenbanktabellen bereit" "database" "ready"

log_status "Backend wird gestartet" "backend" "starting"
python "${ROOT_DIR}/ingest_service.py" &
SERVICE_PID=$!
log_status "Backend gestartet (PID ${SERVICE_PID})" "backend" "running"

log_status "Collector wird gestartet" "collector" "starting"
python "${ROOT_DIR}/collector.py" &
COLLECTOR_PID=$!
log_status "Collector gestartet (PID ${COLLECTOR_PID})" "collector" "running"

trap_handler() {
  log_status "Stoppsignal empfangen – Dienste werden beendet" "system" "stopping"
  if kill -0 "${SERVICE_PID}" 2>/dev/null; then
    kill "${SERVICE_PID}"
    log_status "Backend beendet" "backend" "stopped"
  fi
  if kill -0 "${COLLECTOR_PID}" 2>/dev/null; then
    kill "${COLLECTOR_PID}"
    log_status "Collector beendet" "collector" "stopped"
  fi
  log_status "System gestoppt" "system" "stopped"
  exit 0
}

trap trap_handler INT TERM

echo "SensorV2 läuft. Status siehe ${STATUS_LOG} oder http://localhost:8000/"
log_status "System bereit – Frontend verfügbar" "system" "ready"

if command -v xdg-open >/dev/null 2>&1; then
  xdg-open "http://localhost:8000/" >/dev/null 2>&1 &
fi

wait "${SERVICE_PID}" "${COLLECTOR_PID}"
