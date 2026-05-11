from __future__ import annotations

import logging
import threading
import time
import uuid
from dataclasses import dataclass
from pathlib import Path
from typing import Callable, Optional

import cv2

from .camera import CameraManager
from .config import AppConfig, load_app_config
from .notifiers import NotificationManager
from .recognition import FaceRegistry, MatchResult
from .speech import SpeechEngine
from .storage import EventStore
from .utils import RateLimiter, SNAPSHOTS_DIR, ensure_directories, make_snapshot_path, setup_logging


RealtimeCallback = Callable[[dict], None]


@dataclass
class FramePacket:
    sequence: int
    jpeg_bytes: bytes
    captured_at: float


class SecurityCameraService:
    def __init__(self, config: Optional[AppConfig] = None):
        self.config = config or load_app_config()
        ensure_directories()
        setup_logging(self.config.logging.file)
        self.event_store = EventStore()

        self.camera: Optional[CameraManager] = None
        self.registry: Optional[FaceRegistry] = None
        self.notifier: Optional[NotificationManager] = None
        self.speech: Optional[SpeechEngine] = None

        self.frame_index = 0
        self.last_unknown_alert_ts = 0.0
        self.last_motion_event_ts = 0.0
        self.last_spoken_by_name: dict[str, float] = {}
        self.snapshot_rate_limiter = RateLimiter(
            max_events=self.config.alerts.max_unknown_snapshots_per_minute,
            window_seconds=60,
        )

        self._lock = threading.Lock()
        self._frame_condition = threading.Condition(self._lock)
        self._subscribers: list[RealtimeCallback] = []
        self._latest_frame_bytes: Optional[bytes] = None
        self._latest_raw_frame = None
        self._last_frame_ts: Optional[float] = None
        self._frame_sequence = 0
        self._online = False
        self._monitoring_enabled = True
        self._system_state = "loading_stream"
        self._last_state_change_at = time.time()
        self._latest_activity: dict = self._build_default_activity()
        self._latest_subjects: list[dict] = []
        self._latest_motion_boxes: list[dict] = []
        self._latest_face_boxes: list[dict] = []
        self._latest_detection: Optional[dict] = None
        self._reconnect_attempts = 0
        self._reconnect_requested = False
        self._stop_event = threading.Event()
        self._thread: Optional[threading.Thread] = None
        self._motion_reference = None
        self._last_heartbeat_ts = 0.0

    def start(self) -> None:
        if self._thread and self._thread.is_alive():
            return
        self.camera = CameraManager(self.config.camera)
        self.registry = FaceRegistry()
        self.notifier = NotificationManager()
        self.speech = SpeechEngine(
            enabled=self.config.audio.enabled,
            rate=self.config.audio.rate,
        )
        self._stop_event.clear()
        self._thread = threading.Thread(target=self._run_loop, name="camera-service", daemon=True)
        self._thread.start()
        self._emit_event(
            event_type="system",
            status="loading_stream",
            title="Camera service booting",
            description="Initializing live feed and detection pipeline.",
            severity="info",
        )

    def stop(self) -> None:
        self._stop_event.set()
        if self._thread and self._thread.is_alive():
            self._thread.join(timeout=5)
        if self.camera is not None:
            self.camera.release()
        self._set_system_state("offline")

    def subscribe(self, callback: RealtimeCallback) -> None:
        with self._lock:
            self._subscribers.append(callback)

    def unsubscribe(self, callback: RealtimeCallback) -> None:
        with self._lock:
            if callback in self._subscribers:
                self._subscribers.remove(callback)

    def _notify_subscribers(self, message: dict) -> None:
        with self._lock:
            subscribers = list(self._subscribers)
        for callback in subscribers:
            try:
                callback(message)
            except Exception:
                logging.exception("Realtime subscriber callback failed.")

    def _build_default_activity(self) -> dict:
        return {
            "state": "loading_stream",
            "motionActive": False,
            "motionScore": 0.0,
            "detectedSubjects": [],
            "motionBoxes": [],
            "faceBoxes": [],
            "updatedAt": None,
        }

    def _set_system_state(self, state: str) -> None:
        with self._lock:
            if self._system_state == state:
                return
            self._system_state = state
            self._last_state_change_at = time.time()
        self._broadcast_status()

    def _emit_event(
        self,
        event_type: str,
        status: str,
        title: str,
        description: str,
        severity: str = "info",
        snapshot_path: Optional[str] = None,
        metadata: Optional[dict] = None,
    ) -> dict:
        event = self.event_store.append(
            {
                "id": uuid.uuid4().hex,
                "timestamp": time.time(),
                "type": event_type,
                "status": status,
                "severity": severity,
                "title": title,
                "description": description,
                "snapshotPath": snapshot_path,
                "metadata": metadata or {},
            }
        )
        self._notify_subscribers({"channel": "event", "payload": event})
        return event

    def _broadcast_status(self) -> None:
        self._notify_subscribers({"channel": "status", "payload": self.get_status()})

    def _broadcast_activity(self) -> None:
        self._notify_subscribers({"channel": "activity", "payload": self.get_activity()})

    def _should_speak_name(self, name: str, cooldown_seconds: int = 15) -> bool:
        now = time.time()
        last_time = self.last_spoken_by_name.get(name, 0.0)
        if now - last_time >= cooldown_seconds:
            self.last_spoken_by_name[name] = now
            return True
        return False

    def _serialize_face_result(self, result: MatchResult) -> dict:
        top, right, bottom, left = result.location
        return {
            "label": result.name if result.is_known else "Unknown",
            "confidence": result.confidence_text,
            "isKnown": result.is_known,
            "kind": "face",
            "box": {
                "top": top,
                "right": right,
                "bottom": bottom,
                "left": left,
            },
        }

    def _detect_motion(self, frame) -> tuple[list[dict], float]:
        gray = cv2.cvtColor(frame, cv2.COLOR_BGR2GRAY)
        gray = cv2.GaussianBlur(gray, (21, 21), 0)

        if self._motion_reference is None:
            self._motion_reference = gray
            return [], 0.0

        frame_delta = cv2.absdiff(self._motion_reference, gray)
        thresh = cv2.threshold(frame_delta, 25, 255, cv2.THRESH_BINARY)[1]
        thresh = cv2.dilate(thresh, None, iterations=2)
        contours, _ = cv2.findContours(thresh.copy(), cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)

        height, width = frame.shape[:2]
        boxes: list[dict] = []
        covered_area = 0.0
        for contour in contours:
            area = cv2.contourArea(contour)
            if area < 900:
                continue
            x, y, w, h = cv2.boundingRect(contour)
            covered_area += float(w * h)
            boxes.append(
                {
                    "label": "Motion",
                    "kind": "motion",
                    "box": {
                        "top": y,
                        "right": x + w,
                        "bottom": y + h,
                        "left": x,
                    },
                }
            )

        cv2.accumulateWeighted(gray, self._motion_reference, 0.08)
        score = covered_area / float(max(width * height, 1))
        return boxes, round(score, 4)

    def _draw_overlay(self, frame, face_boxes: list[dict], motion_boxes: list[dict]) -> None:
        for subject in motion_boxes:
            box = subject["box"]
            cv2.rectangle(
                frame,
                (box["left"], box["top"]),
                (box["right"], box["bottom"]),
                (86, 116, 255),
                1,
            )

        for subject in face_boxes:
            box = subject["box"]
            color = (89, 222, 179) if subject["isKnown"] else (49, 87, 255)
            cv2.rectangle(
                frame,
                (box["left"], box["top"]),
                (box["right"], box["bottom"]),
                color,
                2,
            )
            cv2.rectangle(
                frame,
                (box["left"], max(box["top"] - 30, 0)),
                (min(box["right"], box["left"] + 220), box["top"]),
                color,
                cv2.FILLED,
            )
            cv2.putText(
                frame,
                subject["label"],
                (box["left"] + 8, max(box["top"] - 10, 12)),
                cv2.FONT_HERSHEY_SIMPLEX,
                0.45,
                (10, 14, 24),
                1,
                cv2.LINE_AA,
            )

        status_label = self.get_status()["systemState"].replace("_", " ").upper()
        cv2.rectangle(frame, (20, 20), (360, 86), (10, 14, 24), cv2.FILLED)
        cv2.rectangle(frame, (20, 20), (360, 86), (68, 83, 104), 1)
        cv2.putText(frame, "OPS SURVEILLANCE NODE", (34, 44), cv2.FONT_HERSHEY_SIMPLEX, 0.52, (214, 223, 236), 1, cv2.LINE_AA)
        cv2.putText(frame, status_label, (34, 68), cv2.FONT_HERSHEY_SIMPLEX, 0.6, (122, 162, 255), 2, cv2.LINE_AA)

    def _encode_frame(self, frame) -> None:
        ok, encoded = cv2.imencode(".jpg", frame, [int(cv2.IMWRITE_JPEG_QUALITY), 84])
        if not ok:
            return
        with self._frame_condition:
            self._latest_frame_bytes = encoded.tobytes()
            self._last_frame_ts = time.time()
            self._frame_sequence += 1
            self._online = True
            self._frame_condition.notify_all()

    def _set_latest_raw_frame(self, frame) -> None:
        with self._lock:
            self._latest_raw_frame = frame.copy()

    def _update_activity(
        self,
        *,
        motion_active: bool,
        motion_score: float,
        motion_boxes: list[dict],
        face_boxes: list[dict],
    ) -> None:
        subjects = [
            {
                "label": item["label"],
                "isKnown": item.get("isKnown", False),
                "confidence": item.get("confidence", ""),
            }
            for item in face_boxes
        ]
        state = "standby" if not self._monitoring_enabled else "motion_detected" if motion_active else "monitoring"
        if not self._online:
            state = "camera_offline"
        with self._lock:
            self._latest_subjects = subjects
            self._latest_motion_boxes = motion_boxes
            self._latest_face_boxes = face_boxes
            self._latest_activity = {
                "state": state,
                "motionActive": motion_active,
                "motionScore": motion_score,
                "detectedSubjects": subjects,
                "motionBoxes": motion_boxes,
                "faceBoxes": face_boxes,
                "updatedAt": time.time(),
            }
        self._broadcast_activity()

    def _record_detection(self, result: MatchResult, snapshot_path: Optional[str] = None) -> dict:
        detection = {
            "timestamp": time.time(),
            "label": result.name if result.is_known else "Unknown",
            "is_known": result.is_known,
            "confidence": result.confidence_text,
            "snapshot_path": snapshot_path,
            "location": {
                "top": result.location[0],
                "right": result.location[1],
                "bottom": result.location[2],
                "left": result.location[3],
            },
        }
        with self._lock:
            self._latest_detection = detection
        return detection

    def _handle_known(self, result: MatchResult) -> None:
        detection = self._record_detection(result)
        greeting = self.config.alerts.known_greeting_template.format(name=result.name)
        if self._should_speak_name(result.name):
            logging.info("Known person recognized: %s", result.name)
            if self.speech is not None:
                self.speech.speak(greeting)
            self._emit_event(
                event_type="recognition",
                status="known_face",
                title=f"{result.name} recognized",
                description=f"Known identity verified at confidence {result.confidence_text or '--'}.",
                severity="info",
                metadata={"detection": detection},
            )

    def _handle_unknown(self, frame, result: MatchResult) -> None:
        snapshot_path = None
        now = time.time()
        should_alert = (
            now - self.last_unknown_alert_ts >= self.config.alerts.unknown_alert_cooldown_seconds
            and self.snapshot_rate_limiter.allow(now)
        )

        if should_alert and self.config.alerts.save_unknown_snapshots:
            path = make_snapshot_path("unknown")
            cv2.imwrite(str(path), frame)
            snapshot_path = str(path)

        detection = self._record_detection(result, snapshot_path=snapshot_path)
        self._emit_event(
            event_type="recognition",
            status="unknown_face",
            title="Unknown subject detected",
            description="Unrecognized person entered the frame.",
            severity="high" if should_alert else "medium",
            snapshot_path=snapshot_path,
            metadata={"detection": detection},
        )

        if not should_alert:
            return

        if self.speech is not None:
            self.speech.speak(self.config.alerts.question_text)
        if self.notifier is not None:
            self.notifier.send_unknown_alert(
                person_label="Unknown",
                snapshot_path=snapshot_path,
                message="Someone is trying to enter the premises and was not recognized.",
            )
        self.last_unknown_alert_ts = now
        logging.warning("Unknown person detected. Snapshot: %s", snapshot_path)

    def _capture_snapshot(self, prefix: str, reason: str) -> Optional[dict]:
        with self._lock:
            if self._latest_raw_frame is None:
                return None
            frame = self._latest_raw_frame.copy()

        path = make_snapshot_path(prefix)
        cv2.imwrite(str(path), frame)
        event = self._emit_event(
            event_type="snapshot",
            status="saved",
            title="Snapshot saved",
            description=reason,
            severity="info",
            snapshot_path=str(path),
        )
        return self._snapshot_payload(path, event)

    def _snapshot_payload(self, path: Path, event: Optional[dict] = None) -> dict:
        payload = {
            "filename": path.name,
            "path": str(path),
            "modifiedAt": path.stat().st_mtime,
            "size": path.stat().st_size,
        }
        if event:
            payload["event"] = event
        return payload

    def _handle_motion_event(self, motion_boxes: list[dict], motion_score: float) -> None:
        now = time.time()
        if not motion_boxes or now - self.last_motion_event_ts < 3:
            return
        self.last_motion_event_ts = now
        self._emit_event(
            event_type="motion",
            status="motion_detected",
            title="Motion activity detected",
            description=f"Movement detected in {len(motion_boxes)} region(s).",
            severity="medium",
            metadata={"motionScore": motion_score, "regions": len(motion_boxes)},
        )

    def _ensure_camera_ready(self) -> bool:
        if self.camera is not None and not self._reconnect_requested:
            return True

        self._set_system_state("reconnecting")
        self._reconnect_attempts += 1
        self._emit_event(
            event_type="system",
            status="reconnecting",
            title="Reconnecting camera feed",
            description="Attempting to restore camera link.",
            severity="medium",
            metadata={"attempt": self._reconnect_attempts},
        )
        try:
            if self.camera is not None:
                self.camera.release()
            self.camera = CameraManager(self.config.camera)
            self._reconnect_requested = False
            return True
        except Exception:
            logging.exception("Failed to reconnect camera.")
            self.camera = None
            return False

    def _run_loop(self) -> None:
        logging.info("Security camera service started.")
        if self.registry is not None and not self.registry.known_names:
            logging.warning("No known faces enrolled yet. Run enroll_face.py first.")

        while not self._stop_event.is_set():
            if not self._ensure_camera_ready() or self.registry is None:
                self._online = False
                self._update_activity(motion_active=False, motion_score=0.0, motion_boxes=[], face_boxes=[])
                time.sleep(1)
                continue

            frame = self.camera.read()
            if frame is None:
                self._online = False
                self._set_system_state("camera_offline")
                self._emit_event(
                    event_type="system",
                    status="camera_offline",
                    title="Camera feed offline",
                    description="No frames received from the camera source.",
                    severity="high",
                )
                logging.error("Could not read frame from camera.")
                self._reconnect_requested = True
                self._update_activity(motion_active=False, motion_score=0.0, motion_boxes=[], face_boxes=[])
                time.sleep(1)
                continue

            self.frame_index += 1
            self._online = True
            self._set_latest_raw_frame(frame)

            motion_boxes, motion_score = self._detect_motion(frame)
            if motion_boxes and self._monitoring_enabled:
                self._handle_motion_event(motion_boxes, motion_score)

            face_boxes: list[dict] = []
            if self._monitoring_enabled and self.frame_index % self.config.camera.process_every_n_frames == 0:
                results = self.registry.recognize_faces(frame, self.config.recognition.tolerance)
                face_boxes = [self._serialize_face_result(result) for result in results]
                for result in results:
                    if result.is_known:
                        self._handle_known(result)
                    else:
                        self._handle_unknown(frame, result)

            self._set_system_state("monitoring" if self._monitoring_enabled else "standby")
            self._update_activity(
                motion_active=bool(motion_boxes) and self._monitoring_enabled,
                motion_score=motion_score,
                motion_boxes=motion_boxes,
                face_boxes=face_boxes,
            )

            display_frame = frame.copy()
            self._draw_overlay(display_frame, face_boxes, motion_boxes if self._monitoring_enabled else [])
            self._encode_frame(display_frame)

            now = time.time()
            if now - self._last_heartbeat_ts >= 2:
                self._last_heartbeat_ts = now
                self._broadcast_status()

        logging.info("Security camera service stopped.")

    def get_latest_frame(self) -> Optional[bytes]:
        with self._lock:
            return self._latest_frame_bytes

    def wait_for_frame(self, last_sequence: int = 0, timeout: float = 1.0) -> Optional[FramePacket]:
        with self._frame_condition:
            if self._frame_sequence <= last_sequence:
                self._frame_condition.wait(timeout=timeout)

            if self._latest_frame_bytes is None:
                return None

            return FramePacket(
                sequence=self._frame_sequence,
                jpeg_bytes=self._latest_frame_bytes,
                captured_at=self._last_frame_ts or time.time(),
            )

    def get_status(self) -> dict:
        with self._lock:
            last_frame_ts = self._last_frame_ts
            online = self._online
            known_names = list(self.registry.known_names) if self.registry is not None else []
            monitoring_enabled = self._monitoring_enabled
            system_state = self._latest_activity["state"] if self._latest_activity["updatedAt"] else self._system_state
            active_subjects = list(self._latest_subjects)
            reconnect_attempts = self._reconnect_attempts

        return {
            "online": online,
            "feedActive": online and last_frame_ts is not None,
            "monitoringEnabled": monitoring_enabled,
            "systemState": system_state,
            "lastFrameAt": last_frame_ts,
            "knownFaces": known_names,
            "cameraSource": self.config.camera.source,
            "streamMode": "mjpeg",
            "activeSubjects": active_subjects,
            "reconnectAttempts": reconnect_attempts,
            "resolution": {
                "width": self.config.camera.width,
                "height": self.config.camera.height,
            },
        }

    def get_activity(self) -> dict:
        with self._lock:
            return dict(self._latest_activity)

    def get_latest_detection(self) -> Optional[dict]:
        with self._lock:
            return dict(self._latest_detection) if self._latest_detection else None

    def get_events(self, limit: int = 50, event_type: Optional[str] = None) -> list[dict]:
        return self.event_store.recent(limit=limit, event_type=event_type)

    def get_alerts(self, limit: int = 20) -> list[dict]:
        return [item for item in self.get_events(limit=limit * 2) if item["severity"] in {"high", "critical"}][:limit]

    def list_snapshots(self, limit: int = 50) -> list[dict]:
        items = []
        snapshot_events = self.get_events(limit=400)
        event_by_path = {
            item.get("snapshotPath"): item
            for item in snapshot_events
            if item.get("snapshotPath")
        }
        for path in sorted(SNAPSHOTS_DIR.glob("*.jpg"), key=lambda candidate: candidate.stat().st_mtime, reverse=True)[:limit]:
            payload = self._snapshot_payload(path)
            event = event_by_path.get(str(path))
            if event:
                payload["event"] = event
            items.append(payload)
        return items

    def get_dashboard(self) -> dict:
        events = self.get_events(limit=12)
        snapshots = self.list_snapshots(limit=8)
        alerts = self.get_alerts(limit=6)
        return {
            "status": self.get_status(),
            "activity": self.get_activity(),
            "latestDetection": self.get_latest_detection(),
            "events": events,
            "snapshots": snapshots,
            "alerts": alerts,
            "metrics": {
                "eventsToday": len(self.get_events(limit=200)),
                "snapshotsSaved": len(list(SNAPSHOTS_DIR.glob("*.jpg"))),
                "activeAlerts": len(alerts),
            },
        }

    def set_monitoring(self, enabled: bool) -> dict:
        with self._lock:
            already = self._monitoring_enabled == enabled
            self._monitoring_enabled = enabled
        self._set_system_state("monitoring" if enabled else "standby")
        if not already:
            self._emit_event(
                event_type="system",
                status="monitoring" if enabled else "standby",
                title="Monitoring resumed" if enabled else "Monitoring paused",
                description="Live recognition and motion analysis are active." if enabled else "Detection logic is paused while the live feed stays available.",
                severity="info",
            )
        self._broadcast_status()
        self._broadcast_activity()
        return self.get_status()

    def request_reconnect(self) -> dict:
        self._reconnect_requested = True
        self._set_system_state("reconnecting")
        self._broadcast_status()
        return {"queued": True, "reconnectAttempts": self._reconnect_attempts}

    def capture_snapshot(self) -> Optional[dict]:
        return self._capture_snapshot("manual", "Operator captured a manual snapshot from the live feed.")
