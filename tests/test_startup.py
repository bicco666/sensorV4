import json
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

PROJECT_ROOT = Path(__file__).resolve().parents[1]
if str(PROJECT_ROOT) not in sys.path:
    sys.path.insert(0, str(PROJECT_ROOT))

import status_reporter  # noqa: E402


class StatusReporterTestCase(unittest.TestCase):
    def test_update_status_writes_log_and_json(self):
        with tempfile.TemporaryDirectory() as tmpdir:
            log_path = Path(tmpdir) / "status.log"
            json_path = Path(tmpdir) / "status.json"

            entry = status_reporter.update_status(
                "Backend gestartet",
                service="backend",
                state="running",
                log_path=log_path,
                json_path=json_path,
            )

            self.assertTrue(log_path.exists())
            log_content = log_path.read_text(encoding="utf-8").strip()
            self.assertIn("Backend gestartet", log_content)
            self.assertIn("backend", log_content)

            payload = json.loads(json_path.read_text(encoding="utf-8"))
            self.assertEqual(payload["last_update"], entry.timestamp_utc)
            self.assertEqual(payload["services"]["backend"], "running")
            self.assertEqual(payload["entries"][-1]["message"], "Backend gestartet")


class RuntimeStatusEndpointTestCase(unittest.TestCase):
    def test_runtime_status_endpoint_returns_payload(self):
        from fastapi.testclient import TestClient
        import ingest_service

        mock_payload = {
            "last_update": "2024-11-20T10:00:00+00:00",
            "entries": [],
            "services": {"system": "ready"},
        }

        with patch.object(
            ingest_service.status_reporter,
            "get_status",
            return_value=mock_payload,
        ):
            with TestClient(ingest_service.app) as client:
                response = client.get("/api/runtime-status")

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), mock_payload)


class SensorsEndpointTestCase(unittest.TestCase):
    def setUp(self):
        import models

        models.create_tables()
        self.session = models.SessionLocal()
        self.session.query(models.Measurement).filter(
            models.Measurement.device_id == "test-device"
        ).delete()
        self.session.commit()

    def tearDown(self):
        self.session.query(models.Measurement).filter(
            models.Measurement.device_id == "test-device"
        ).delete()
        self.session.commit()
        self.session.close()

    def test_sensors_endpoint_returns_latest_summary(self):
        from datetime import datetime, timezone, timedelta
        from fastapi.testclient import TestClient
        import ingest_service
        import models

        now = datetime.now(timezone.utc)
        measurement = models.Measurement(
            device_id="test-device",
            protocol="test-protocol",
            timestamp_utc=now - timedelta(seconds=60),
            temperature_c=23.4,
            battery_ok=True,
            rssi_dbm=-42.0,
            humidity=58.2,
            channel="A",
            raw="{\"humidity\":58.2}",
        )
        self.session.add(measurement)
        self.session.commit()

        with TestClient(ingest_service.app) as client:
            response = client.get("/api/sensors")
        data = response.json()

        self.assertEqual(response.status_code, 200)
        self.assertIsInstance(data, list)
        self.assertGreaterEqual(len(data), 1)

        summary = next((item for item in data if item["id"] == "test-device"), None)
        self.assertIsNotNone(summary)
        self.assertEqual(summary["sensor_type"], "test-protocol")
        self.assertEqual(summary["status"], "online")
        self.assertAlmostEqual(summary["latest"]["temperature_c"], 23.4, places=2)
        self.assertAlmostEqual(summary["latest"]["humidity"], 58.2, places=2)
        self.assertEqual(summary["latest"]["channel"], "A")


class SensorLogRouteTestCase(unittest.TestCase):
    def test_sensor_log_route_handles_missing_file(self):
        from fastapi.testclient import TestClient
        import ingest_service

        from tempfile import TemporaryDirectory
        from pathlib import Path

        with TemporaryDirectory() as tmpdir:
            fake_path = Path(tmpdir) / "sensordata.log"
            with patch.object(ingest_service, "SENSOR_DATA_FILE", fake_path):
                with TestClient(ingest_service.app) as client:
                    response = client.get("/sensordata.log")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.text, "")

    def test_sensor_log_route_serves_existing_file(self):
        from fastapi.testclient import TestClient
        import ingest_service

        from tempfile import TemporaryDirectory
        from pathlib import Path

        with TemporaryDirectory() as tmpdir:
            fake_path = Path(tmpdir) / "sensordata.log"
            fake_path.write_text("------------\n{\"device_id\":\"123\"}\n", encoding="utf-8")
            with patch.object(ingest_service, "SENSOR_DATA_FILE", fake_path):
                with TestClient(ingest_service.app) as client:
                    response = client.get("/sensordata.log")
        self.assertEqual(response.status_code, 200)
        self.assertIn("\"device_id\":\"123\"", response.text)


if __name__ == "__main__":
    unittest.main()
