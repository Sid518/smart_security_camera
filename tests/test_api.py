from __future__ import annotations

import unittest

from fastapi.testclient import TestClient

from src.smart_security_camera.api import build_stream, create_api
from src.smart_security_camera.service import FramePacket


class StubService:
    def start(self):
        return None

    def stop(self):
        return None

    def get_status(self):
        return {
            "online": True,
            "feedActive": True,
            "monitoringEnabled": True,
            "systemState": "monitoring",
            "lastFrameAt": 1712851200.0,
            "knownFaces": ["Siddhartha"],
            "cameraSource": 0,
            "streamMode": "mjpeg",
            "activeSubjects": [],
            "reconnectAttempts": 0,
            "resolution": {"width": 1280, "height": 720},
        }

    def get_activity(self):
        return {
            "state": "monitoring",
            "motionActive": False,
            "motionScore": 0.0,
            "detectedSubjects": [],
            "motionBoxes": [],
            "faceBoxes": [],
            "updatedAt": 1712851200.0,
        }

    def get_latest_detection(self):
        return {
            "timestamp": 1712851200.0,
            "label": "Unknown",
            "is_known": False,
            "confidence": "0.66",
            "snapshot_path": "data/snapshots/unknown.jpg",
        }

    def get_events(self, limit: int = 50, event_type: str | None = None):
        return [
            {
                "id": "evt_1",
                "timestamp": 1712851200.0,
                "type": event_type or "motion",
                "status": "motion_detected",
                "severity": "medium",
                "title": "Motion activity detected",
                "description": "Movement detected in 1 region.",
                "snapshotPath": None,
                "metadata": {},
            }
        ]

    def get_alerts(self, limit: int = 20):
        return self.get_events(limit=limit, event_type="recognition")

    def list_snapshots(self, limit: int = 50):
        return [
            {
                "filename": "unknown.jpg",
                "path": "data/snapshots/unknown.jpg",
                "modifiedAt": 1712851200.0,
                "size": 12345,
            }
        ]

    def get_dashboard(self):
        return {
            "status": self.get_status(),
            "activity": self.get_activity(),
            "latestDetection": self.get_latest_detection(),
            "events": self.get_events(),
            "snapshots": self.list_snapshots(),
            "alerts": self.get_alerts(),
            "metrics": {"eventsToday": 1, "snapshotsSaved": 1, "activeAlerts": 1},
        }

    def capture_snapshot(self):
        return self.list_snapshots()[0]

    def set_monitoring(self, enabled: bool):
        return self.get_status() | {"monitoringEnabled": enabled}

    def request_reconnect(self):
        return {"queued": True, "reconnectAttempts": 1}

    def get_latest_frame(self):
        return b"fake-jpeg-bytes"

    def wait_for_frame(self, last_sequence: int = 0, timeout: float = 1.0):
        return FramePacket(sequence=last_sequence + 1, jpeg_bytes=b"fake-jpeg-bytes", captured_at=1712851200.0)


class ApiTests(unittest.TestCase):
    def setUp(self):
        self.client = TestClient(create_api(service=StubService()))

    def test_health_endpoint(self):
        response = self.client.get("/health")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), {"status": "ok"})

    def test_status_endpoint(self):
        response = self.client.get("/api/status")
        self.assertEqual(response.status_code, 200)
        self.assertTrue(response.json()["online"])

    def test_latest_detection_endpoint(self):
        response = self.client.get("/api/detections/latest")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["label"], "Unknown")

    def test_events_endpoint(self):
        response = self.client.get("/api/events")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["items"][0]["type"], "motion")

    def test_live_frame_endpoint(self):
        response = self.client.get("/api/live/frame")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.content, b"fake-jpeg-bytes")

    def test_live_stream_endpoint(self):
        first_chunk = next(build_stream(StubService()))
        self.assertIn(b"Content-Type: image/jpeg", first_chunk)
        self.assertIn(b"fake-jpeg-bytes", first_chunk)


if __name__ == "__main__":
    unittest.main()
