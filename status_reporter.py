"""
Utility helpers to keep runtime status information in sync between
log files and the frontend. The helpers are intentionally small and
dependency free so they can be reused by shell scripts as well as
tests without pulling in the rest of the application stack.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, timezone
import json
from pathlib import Path
from typing import Dict, List, Optional


LOGS_DIR = Path("logs")
DEFAULT_STATUS_LOG = LOGS_DIR / "status.log"
DEFAULT_STATUS_JSON = LOGS_DIR / "status.json"


@dataclass
class StatusEntry:
    timestamp_utc: str
    message: str
    service: Optional[str] = None
    state: Optional[str] = None


def _ensure_parent(path: Path) -> None:
    """Create parent directories if they do not exist yet."""
    path.parent.mkdir(parents=True, exist_ok=True)


def update_status(
    message: str,
    *,
    service: Optional[str] = None,
    state: Optional[str] = None,
    log_path: Path = DEFAULT_STATUS_LOG,
    json_path: Path = DEFAULT_STATUS_JSON,
) -> StatusEntry:
    """
    Append a status entry to the log file and persist the latest state
    to the JSON summary that is consumed by the frontend.
    """
    if not message:
        raise ValueError("message must not be empty")

    entry = StatusEntry(
        timestamp_utc=datetime.now(timezone.utc).isoformat(timespec="seconds"),
        message=message,
        service=service,
        state=state,
    )

    _ensure_parent(log_path)
    log_line = f"{entry.timestamp_utc} | {service or '-'} | {state or '-'} | {message}"
    with log_path.open("a", encoding="utf-8") as log_file:
        log_file.write(log_line + "\n")

    status_payload = _load_status(json_path=json_path)
    status_payload["last_update"] = entry.timestamp_utc

    status_payload.setdefault("entries", [])
    status_payload["entries"].append(
        {
            "timestamp_utc": entry.timestamp_utc,
            "service": entry.service,
            "state": entry.state,
            "message": entry.message,
        }
    )
    # Keep log reasonably small in JSON representation
    status_payload["entries"] = status_payload["entries"][-50:]

    services: Dict[str, str] = status_payload.setdefault("services", {})
    if service and state:
        services[service] = state

    _ensure_parent(json_path)
    with json_path.open("w", encoding="utf-8") as json_file:
        json.dump(status_payload, json_file, ensure_ascii=False, indent=2)

    return entry


def _load_status(*, json_path: Path = DEFAULT_STATUS_JSON) -> Dict:
    if json_path.exists():
        try:
            with json_path.open("r", encoding="utf-8") as json_file:
                data = json.load(json_file)
                if isinstance(data, dict):
                    return data
        except json.JSONDecodeError:
            pass
    return {"last_update": None, "entries": [], "services": {}}


def get_status(*, json_path: Path = DEFAULT_STATUS_JSON) -> Dict:
    """
    Return the latest runtime status payload. This is kept separate from
    update_status so the frontend and API consumers can read without
    mutating the state.
    """
    return _load_status(json_path=json_path)


def read_log(*, log_path: Path = DEFAULT_STATUS_LOG) -> List[str]:
    """
    Convenience helper for tests to access the raw log file.
    """
    if not log_path.exists():
        return []
    with log_path.open("r", encoding="utf-8") as log_file:
        return [line.rstrip("\n") for line in log_file]
