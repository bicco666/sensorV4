from fastapi import FastAPI, Depends, HTTPException, WebSocket, Response
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from fastapi.responses import FileResponse
from sqlalchemy.orm import Session
from sqlalchemy import text, func
from pydantic import BaseModel
from datetime import datetime
import json
import sys
from pathlib import Path
import models
import status_reporter

app = FastAPI(title="Temperature Ingest Service")

dashboard_connections = set()

# CORS für lokale Entwicklung
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],  # Für Produktion einschränken
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Serve static files
app.mount("/static", StaticFiles(directory="."), name="static")

FRONTEND_INDEX = Path("frontend/index.html")
LOGS_DIR = Path("logs")
SENSOR_DATA_FILE = LOGS_DIR / "sensordata.log"
GRAPH_LOG_FILE = LOGS_DIR / "sensors_graph_log.json"
TEMPERATURE_LOG_FILE = LOGS_DIR / "temperature_history.log"
LOG_DEVICE_FILE = LOGS_DIR / "logDevice.log"
STATUS_LOG_FILE = LOGS_DIR / "status.log"


@app.get("/")
def serve_frontend():
    if FRONTEND_INDEX.exists():
        return FileResponse(FRONTEND_INDEX)
    return FileResponse("dashboard.html")

@app.get("/remembered.html")
def serve_remembered():
    return FileResponse("remembered.html")
@app.get("/dashboard.html")
def serve_dashboard_html():
    return FileResponse("dashboard.html")

@app.get("/TEMPDATA.html")
def serve_tempdata():
    return FileResponse("TEMPDATA.html")
@app.get("/sensors.html")
def serve_sensors_html():
    return FileResponse("frontend/sensors.html")

@app.get("/vpd.html")
def serve_vpd_html():
    return FileResponse("frontend/vpd.html")

@app.get("/vpd.js")
def serve_vpd_js():
    return FileResponse("frontend/vpd.js")

@app.get("/TEMPDATA.js")
def serve_tempdata_js():
    return FileResponse("TEMPDATA.js")

@app.get("/logDevice.log")
def serve_log():
    return FileResponse(LOG_DEVICE_FILE)


@app.get("/status.log")
def serve_status_log():
    return FileResponse(STATUS_LOG_FILE)


@app.get("/sensordata.log")
def serve_sensor_log():
    if SENSOR_DATA_FILE.exists():
        return FileResponse(SENSOR_DATA_FILE)
    return Response("", media_type="text/plain")


@app.get("/logs/sensordata.log")
def serve_logs_sensordata_log():
    if SENSOR_DATA_FILE.exists():
        return FileResponse(SENSOR_DATA_FILE)
    return Response("", media_type="text/plain")


@app.get("/sensors_graph_log.json")
def serve_sensors_graph_log():
    if GRAPH_LOG_FILE.exists():
        return FileResponse(GRAPH_LOG_FILE)
    return Response("", media_type="application/json")


@app.get("/temperature_history.log")
def serve_temperature_history():
    if TEMPERATURE_LOG_FILE.exists():
        return FileResponse(TEMPERATURE_LOG_FILE)
    return Response("", media_type="text/plain")


@app.get("/api/runtime-status")
def runtime_status():
    return status_reporter.get_status()


@app.get("/api/sensors")
def list_sensors(db: Session = Depends(models.get_db)):
    latest_measurements = (
        db.query(
            models.Measurement.device_id.label("device_id"),
            func.max(models.Measurement.timestamp_utc).label("last_seen"),
        )
        .group_by(models.Measurement.device_id)
        .subquery()
    )

    rows = (
        db.query(
            models.Measurement.device_id,
            models.Measurement.protocol,
            models.Measurement.timestamp_utc,
            models.Measurement.temperature_c,
            models.Measurement.battery_ok,
            models.Measurement.rssi_dbm,
            models.Measurement.humidity,
            models.Measurement.channel,
            models.Measurement.raw,
        )
        .join(
            latest_measurements,
            (models.Measurement.device_id == latest_measurements.c.device_id)
            & (models.Measurement.timestamp_utc == latest_measurements.c.last_seen),
        )
        .all()
    )

    sensors = []
    now = datetime.utcnow()
    for row in rows:
        last_seen = row.timestamp_utc
        recency = (now - last_seen).total_seconds()
        if recency <= 300:
            status = "online"
        elif recency <= 900:
            status = "stale"
        else:
            status = "offline"

        humidity = row.humidity
        channel = row.channel
        raw_payload = row.raw
        parsed_raw = None
        if raw_payload:
            try:
                parsed_raw = json.loads(raw_payload)
            except (json.JSONDecodeError, TypeError):
                parsed_raw = None

        if humidity is None and isinstance(parsed_raw, dict):
            for key in ("humidity", "humidity_percentage", "humidity_rel"):
                value = parsed_raw.get(key)
                if value is not None:
                    try:
                        humidity = float(value)
                    except (ValueError, TypeError):
                        pass
                    break

        if channel is None and isinstance(parsed_raw, dict):
            ch_value = parsed_raw.get("channel")
            if ch_value is not None:
                channel = str(ch_value)

        sensors.append(
            {
                "id": row.device_id,
                "sensor_type": row.protocol,
                "last_seen": last_seen.isoformat(),
                "status": status,
                "latest": {
                    "temperature_c": row.temperature_c,
                    "battery_ok": row.battery_ok,
                    "rssi_dbm": row.rssi_dbm,
                    "humidity": humidity,
                    "channel": channel,
                    "raw": raw_payload,
                },
            }
        )

    return sensors

class MeasurementData(BaseModel):
    device_id: str
    protocol: str
    timestamp_utc: str  # ISO8601
    temperature_c: float = None
    battery_ok: bool = None
    rssi_dbm: float = None
    humidity: float = None
    channel: str = None
    raw: str = None

class RememberedDeviceData(BaseModel):
    notes: str = None

@app.post("/ingest")
def ingest_measurement(data: MeasurementData, db: Session = Depends(models.get_db)):
    try:
        timestamp = datetime.fromisoformat(data.timestamp_utc.replace('Z', '+00:00'))
    except ValueError:
        raise HTTPException(status_code=400, detail="Invalid timestamp format")

    measurement = models.Measurement(
        device_id=data.device_id,
        protocol=data.protocol,
        timestamp_utc=timestamp,
        temperature_c=data.temperature_c,
        battery_ok=data.battery_ok,
        rssi_dbm=data.rssi_dbm,
        humidity=data.humidity,
        channel=data.channel,
        raw=data.raw
    )
    db.add(measurement)
    db.commit()
    db.refresh(measurement)
    return {"status": "ok", "id": measurement.id}

@app.get("/health")
def health():
    return {"status": "healthy"}

@app.get("/api/devices")
def get_devices(db: Session = Depends(models.get_db)):
    devices = db.query(models.Measurement.device_id).distinct().all()
    return [{"id": d[0]} for d in devices]

@app.get("/api/devices/{device_id}/latest")
def get_latest(device_id: str, db: Session = Depends(models.get_db)):
    measurement = db.query(models.Measurement).filter(
        models.Measurement.device_id == device_id
    ).order_by(models.Measurement.timestamp_utc.desc()).first()
    if not measurement:
        raise HTTPException(status_code=404, detail="Device not found")
    return {
        "device_id": measurement.device_id,
        "protocol": measurement.protocol,
        "timestamp_utc": measurement.timestamp_utc.isoformat(),
        "temperature_c": measurement.temperature_c,
        "battery_ok": measurement.battery_ok,
        "rssi_dbm": measurement.rssi_dbm,
        "humidity": measurement.humidity,
        "channel": measurement.channel,
        "raw": measurement.raw
    }

@app.get("/api/devices/{device_id}/history")
def get_history(device_id: str, limit: int = 100, db: Session = Depends(models.get_db)):
    measurements = db.query(models.Measurement).filter(
        models.Measurement.device_id == device_id
    ).order_by(models.Measurement.timestamp_utc.desc()).limit(limit).all()
    return [{
        "device_id": m.device_id,
        "protocol": m.protocol,
        "timestamp_utc": m.timestamp_utc.isoformat(),
        "temperature_c": m.temperature_c,
        "battery_ok": m.battery_ok,
        "rssi_dbm": m.rssi_dbm,
        "raw": m.raw
    } for m in measurements]

@app.post("/api/scan")
def scan_devices():
    import subprocess
    import json
    devices = set()
    scan_duration = 90  # seconds
    try:
        # Starte rtl_433 für längeres Zeitfenster
        process = subprocess.run(
            ["/usr/bin/rtl_433", "-F", "json", "-T", str(scan_duration)],
            capture_output=True,
            text=True,
            timeout=scan_duration + 5
        )
        lines = process.stdout.strip().split('\n')
        for line in lines:
            if line:
                try:
                    data = json.loads(line)
                    device_id = str(data.get("id", data.get("device_id", "unknown")))
                    model = data.get("model", "unknown")
                    devices.add(f"{model} (ID: {device_id})")
                except json.JSONDecodeError:
                    pass
    except subprocess.TimeoutExpired:
        pass
    except Exception as e:
        return {"error": str(e)}
    return {"devices": list(devices)}

@app.get("/api/status")
def get_status(db: Session = Depends(models.get_db)):
    status = {}

    # RTL-SDR check
    try:
        import subprocess
        result = subprocess.run(["rtl_test", "-t", "1"], capture_output=True, text=True, timeout=10)
        if "usb_claim_interface error -6" in result.stderr:
            status["rtl_sdr"] = "Permissions-Problem (error -6)"
        elif "Found" in result.stderr:
            lines = result.stderr.split('\n')
            for line in lines:
                if "Found" in line and "device" in line:
                    num = line.split("Found")[1].split("device")[0].strip()
                    status["rtl_sdr"] = f"Verfügbar ({num} Gerät(e))"
                    break
            else:
                status["rtl_sdr"] = "Verfügbar (Anzahl unbekannt)"
        else:
            status["rtl_sdr"] = "Nicht verfügbar oder Fehler"
    except Exception as e:
        status["rtl_sdr"] = f"Fehler: {str(e)}"

    # rtl_433 check
    try:
        result = subprocess.run(["/usr/bin/rtl_433", "--help"], capture_output=True, text=True, timeout=5)
        if result.returncode == 0:
            status["rtl_433"] = "Verfügbar"
        else:
            status["rtl_433"] = "Nicht verfügbar"
    except Exception as e:
        status["rtl_433"] = f"Fehler: {str(e)}"

    # DB check
    try:
        db.execute(text("SELECT 1"))
        device_count = db.query(models.Measurement.device_id).distinct().count()
        status["database"] = f"Verfügbar ({device_count} Gerät(e))"
    except Exception as e:
        status["database"] = f"Fehler: {str(e)}"

    # Collector/Service check
    status["service"] = "Läuft (dieser Endpoint antwortet)"
    status["collector"] = "Status unbekannt (läuft extern)"

    # Letzte Messung
    try:
        last_measurement = db.query(models.Measurement).order_by(models.Measurement.timestamp_utc.desc()).first()
        if last_measurement:
            status["last_measurement"] = f"{last_measurement.device_id}: {last_measurement.temperature_c}°C ({last_measurement.timestamp_utc.strftime('%H:%M:%S')})"
        else:
            status["last_measurement"] = "Keine Messungen"
    except Exception as e:
        status["last_measurement"] = f"Fehler: {str(e)}"

    return status

@app.post("/api/broadband_scan")
def broadband_scan():
    """Führt Breitband-Scan mit mehreren Frequenzen durch."""
    import subprocess
    import json
    devices = []
    frequencies = [433920000, 868000000, 315000000, 915000000]  # Frequenzen in Hz

    for freq in frequencies:
        try:
            # Starte rtl_433 für 10 Sekunden pro Frequenz
            process = subprocess.run(
                ["/usr/bin/rtl_433", "-f", str(freq), "-F", "json", "-T", "10"],
                capture_output=True,
                text=True,
                timeout=15
            )
            lines = process.stdout.strip().split('\n')
            for line in lines:
                if line.strip():
                    try:
                        data = json.loads(line)
                        device = {
                            "model": data.get("model", "unknown"),
                            "frequency": freq / 1000000,  # in MHz
                            "id": str(data.get("id", data.get("device_id", "unknown"))),
                            "rssi": data.get("rssi", None)
                        }
                        devices.append(device)
                    except json.JSONDecodeError:
                        pass
        except subprocess.TimeoutExpired:
            pass
        except Exception as e:
            # Fehler für diese Frequenz ignorieren
            pass

    return {"devices": devices}

@app.post("/api/diagnose")
def run_diagnose():
    """Führt Diagnose aus und gibt Ergebnis zurück."""
    import subprocess
    import json
    result = {"issues": [], "sensors": [], "status": "OK"}

    # RTL-SDR
    try:
        proc = subprocess.run(["rtl_test", "-t", "1"], capture_output=True, text=True, timeout=10)
        if "usb_claim_interface error -6" in proc.stderr:
            result["issues"].append("RTL-SDR Permissions")
    except:
        result["issues"].append("RTL-SDR")

    # rtl_433
    try:
        proc = subprocess.run(["/usr/bin/rtl_433", "-F", "json", "-T", "5"], capture_output=True, text=True, timeout=10)
        lines = proc.stdout.strip().split('\n')
        sensors = [line for line in lines if line.strip() and 'model' in line]
        result["sensors"] = sensors
        if not sensors:
            result["issues"].append("Keine Sensoren erkannt")
    except:
        result["issues"].append("rtl_433")

    if result["issues"]:
        result["status"] = "Probleme gefunden"

    return result
@app.get("/api/remembered_devices")
def get_remembered_devices(db: Session = Depends(models.get_db)):
    devices = db.query(models.RememberedDevice).all()
    return [{"device_id": d.device_id, "added_at": d.added_at.isoformat(), "notes": d.notes} for d in devices]

@app.post("/api/remembered_devices/{device_id}")
def add_remembered_device(device_id: str, data: RememberedDeviceData = None, db: Session = Depends(models.get_db)):
    existing = db.query(models.RememberedDevice).filter(models.RememberedDevice.device_id == device_id).first()
    if existing:
        raise HTTPException(status_code=409, detail="Device already remembered")
    rd = models.RememberedDevice(device_id=device_id, added_at=datetime.utcnow(), notes=data.notes if data else None)
    db.add(rd)
    db.commit()
    return {"status": "added"}

@app.delete("/api/remembered_devices/{device_id}")
def delete_remembered_device(device_id: str, db: Session = Depends(models.get_db)):
    rd = db.query(models.RememberedDevice).filter(models.RememberedDevice.device_id == device_id).first()
    if not rd:
        raise HTTPException(status_code=404, detail="Device not found")
    db.delete(rd)
    db.commit()
    return {"status": "deleted"}

@app.get("/api/remembered_devices/{device_id}/latest")
def get_remembered_device_latest(device_id: str, db: Session = Depends(models.get_db)):
    measurement = db.query(models.Measurement).filter(
        models.Measurement.device_id == device_id
    ).order_by(models.Measurement.timestamp_utc.desc()).first()
    if not measurement:
        raise HTTPException(status_code=404, detail="No measurements found")
    return {
        "device_id": measurement.device_id,
        "protocol": measurement.protocol,
        "timestamp_utc": measurement.timestamp_utc.isoformat(),
        "temperature_c": measurement.temperature_c,
        "battery_ok": measurement.battery_ok,
        "rssi_dbm": measurement.rssi_dbm,
        "raw": measurement.raw
    }

@app.get("/api/remembered_devices/{device_id}/history")
def get_remembered_device_history(device_id: str, limit: int = 100, db: Session = Depends(models.get_db)):
    measurements = db.query(models.Measurement).filter(
        models.Measurement.device_id == device_id
    ).order_by(models.Measurement.timestamp_utc.desc()).limit(limit).all()
    return [{
        "device_id": m.device_id,
        "protocol": m.protocol,
        "timestamp_utc": m.timestamp_utc.isoformat(),
        "temperature_c": m.temperature_c,
        "battery_ok": m.battery_ok,
        "rssi_dbm": m.rssi_dbm,
        "raw": m.raw
    } for m in measurements]

@app.websocket("/ws/dashboard")
async def dashboard_websocket(websocket: WebSocket):
    await websocket.accept()
    dashboard_connections.add(websocket)
    try:
        while True:
            await websocket.receive_text()
    except:
        pass
    finally:
        dashboard_connections.remove(websocket)

@app.websocket("/ws/collector")
async def collector_websocket(websocket: WebSocket):
    await websocket.accept()
    db = models.SessionLocal()
    try:
        while True:
            data = await websocket.receive_json()
            measurement_data = MeasurementData(**data["normalized"])
            timestamp = datetime.fromisoformat(measurement_data.timestamp_utc.replace('Z', '+00:00'))
            measurement = models.Measurement(
                device_id=measurement_data.device_id,
                protocol=measurement_data.protocol,
                timestamp_utc=timestamp,
                temperature_c=measurement_data.temperature_c,
                battery_ok=measurement_data.battery_ok,
                rssi_dbm=measurement_data.rssi_dbm,
                raw=measurement_data.raw
            )
            db.add(measurement)
            db.commit()
            message = {
                "device_id": measurement.device_id,
                "protocol": measurement.protocol,
                "timestamp_utc": measurement.timestamp_utc.isoformat(),
                "temperature_c": measurement.temperature_c,
                "battery_ok": measurement.battery_ok,
                "rssi_dbm": measurement.rssi_dbm,
                "raw": measurement.raw,
                "raw_str": data["raw_str"],
                "normalized_str": data["normalized_str"]
            }
            dead_connections = set()
            for conn in dashboard_connections:
                try:
                    await conn.send_json(message)
                except:
                    dead_connections.add(conn)
            for conn in dead_connections:
                dashboard_connections.remove(conn)
    except:
        pass
    finally:
        db.close()

if __name__ == "__main__":
    import uvicorn
    models.create_tables()  # Create tables on startup
    uvicorn.run(app, host="0.0.0.0", port=8000)
