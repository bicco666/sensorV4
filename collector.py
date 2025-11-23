#!/usr/bin/env python3
"""
Collector Script: Startet rtl_433 und sendet JSON-Messungen an den Ingest Service.
"""

import subprocess
import json
import asyncio
import websockets
import hashlib
from datetime import datetime, timezone
from pathlib import Path

INGEST_URL = "ws://localhost:8000/ws/collector"
LOGS_DIR = Path("logs")
SENSOR_LOG_PATH = LOGS_DIR / "sensordata.log"
TEMPERATURE_LOG_PATH = LOGS_DIR / "temperature_history.log"
LEGACY_LOG_PATH = LOGS_DIR / "logDevice.log"
FOCUSED_DEVICES = {"101", "189"}


def append_sensor_log(raw_entry, normalized_entry):
    record = {
        "device_id": normalized_entry.get("device_id"),
        "timestamp_utc": normalized_entry.get("timestamp_utc"),
        "raw": raw_entry,
        "normalized": normalized_entry,
    }
    SENSOR_LOG_PATH.parent.mkdir(parents=True, exist_ok=True)
    with SENSOR_LOG_PATH.open("a", encoding="utf-8") as log_file:
        log_file.write("------------\n")
        log_file.write(json.dumps(record, ensure_ascii=False) + "\n")


def append_temperature_log(normalized_entry):
    device_id = str(normalized_entry.get("device_id") or "")
    if device_id not in FOCUSED_DEVICES:
        return

    try:
        temperature = normalized_entry.get("temperature_c")
        humidity = normalized_entry.get("humidity")
        timestamp = normalized_entry.get("timestamp_utc") or datetime.now(timezone.utc).isoformat()

        if humidity is not None:
            try:
                humidity = float(humidity)
            except (ValueError, TypeError):
                humidity = None

        if temperature is not None:
            try:
                temperature = float(temperature)
            except (ValueError, TypeError):
                temperature = None

        line = f"{timestamp},{device_id},{'' if temperature is None else temperature},{'' if humidity is None else humidity}\n"
        TEMPERATURE_LOG_PATH.parent.mkdir(parents=True, exist_ok=True)
        with TEMPERATURE_LOG_PATH.open("a", encoding="utf-8") as focused_file:
            focused_file.write(line)
    except Exception as exc:  # pylint: disable=broad-except
        print(f"✗ Fehler beim Schreiben des Temperatur-Logs: {exc}")

async def send_data(raw_data, normalized_data):
    try:
        payload = {
            "normalized": normalized_data,
            "raw_str": json.dumps(raw_data),
            "normalized_str": json.dumps(normalized_data)
        }
        async with websockets.connect(INGEST_URL) as websocket:
            await websocket.send(json.dumps(payload))
            print(f"✓ Gesendet: {normalized_data['device_id']} - {normalized_data['temperature_c']}°C")
    except Exception as e:
        print(f"✗ WebSocket Fehler: {e}")

def unknown_device_id(raw_line: str) -> str:
    digest = hashlib.sha1(raw_line.encode("utf-8", errors="ignore")).hexdigest()
    return f"unknown:{digest[:8]}"

async def main():
    print("Starte rtl_433 Collector...")
    # Starte rtl_433 mit JSON output
    process = subprocess.Popen(
        ["/usr/bin/rtl_433", "-F", "json"],
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        text=True
    )

    try:
        for line in process.stdout:
            line = line.strip()
            if not line:
                continue
            raw_entry = None
            normalized = None
            try:
                data = json.loads(line)
                raw_entry = data
                device_id = str(data.get("id", data.get("device_id", unknown_device_id(line))))
                protocol = data.get("model") or data.get("protocol") or "unknown"
                rssi = data.get("rssi")
                if rssi is None:
                    rssi = data.get("snr")
                humidity = (
                    data.get("humidity")
                    or data.get("humidity_percentage")
                    or data.get("humidity_rel")
                )
                channel = data.get("channel")
                if channel is not None:
                    channel = str(channel)
                normalized = {
                    "device_id": device_id,
                    "protocol": protocol,
                    "timestamp_utc": data.get("time", datetime.now(timezone.utc).strftime('%Y-%m-%dT%H:%M:%S.%fZ')),
                    "temperature_c": data.get("temperature_C") or data.get("temperature_c"),
                    "battery_ok": data.get("battery_ok"),
                    "rssi_dbm": rssi,
                    "humidity": humidity,
                    "channel": channel,
                    "raw": json.dumps(data)
                }
            except json.JSONDecodeError:
                print(f"Unbekannte Rohdaten erkannt: {line}")
                raw_entry = {"raw": line}
                normalized = {
                    "device_id": unknown_device_id(line),
                    "protocol": "unknown",
                    "timestamp_utc": datetime.now(timezone.utc).strftime('%Y-%m-%dT%H:%M:%S.%fZ'),
                    "temperature_c": None,
                    "battery_ok": None,
                    "rssi_dbm": None,
                    "humidity": None,
                    "channel": None,
                    "raw": line
                }

            print(f"Raw data: {raw_entry}")
            print(f"Normalized: {normalized}")
            append_sensor_log(raw_entry, normalized)
            append_temperature_log(normalized)
            LEGACY_LOG_PATH.parent.mkdir(parents=True, exist_ok=True)
            with LEGACY_LOG_PATH.open("a", encoding="utf-8") as f:
                f.write(json.dumps(raw_entry, ensure_ascii=False) + "\n")
                f.write("--------------------\n")
                f.write(json.dumps(normalized, ensure_ascii=False) + "\n\n")
            await send_data(raw_entry, normalized)
    except KeyboardInterrupt:
        print("Beende Collector...")
    finally:
        process.terminate()

if __name__ == "__main__":
    asyncio.run(main())
