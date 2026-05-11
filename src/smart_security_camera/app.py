from __future__ import annotations
import logging
import time
from pathlib import Path

import cv2

from .camera import CameraManager
from .config import load_app_config
from .notifiers import NotificationManager
from .recognition import FaceRegistry
from .speech import SpeechEngine
from .utils import make_snapshot_path, RateLimiter, setup_logging, ensure_directories


class SmartSecurityCameraApp:
    def __init__(self):
        self.config = load_app_config()
        ensure_directories()
        setup_logging(self.config.logging.file)

        self.camera = CameraManager(self.config.camera)
        self.registry = FaceRegistry()
        self.notifier = NotificationManager()
        self.speech = SpeechEngine(
            enabled=self.config.audio.enabled,
            rate=self.config.audio.rate
        )

        self.frame_index = 0
        self.last_unknown_alert_ts = 0.0
        self.last_spoken_by_name = {}
        self.snapshot_rate_limiter = RateLimiter(
            max_events=self.config.alerts.max_unknown_snapshots_per_minute,
            window_seconds=60
        )

    def _should_speak_name(self, name: str, cooldown_seconds: int = 15) -> bool:
        now = time.time()
        last_time = self.last_spoken_by_name.get(name, 0.0)
        if now - last_time >= cooldown_seconds:
            self.last_spoken_by_name[name] = now
            return True
        return False

    def _handle_known(self, name: str):
        greeting = self.config.alerts.known_greeting_template.format(name=name)
        if self._should_speak_name(name):
            logging.info("Known person recognized: %s", name)
            self.speech.speak(greeting)

    def _handle_unknown(self, frame):
        now = time.time()
        if now - self.last_unknown_alert_ts < self.config.alerts.unknown_alert_cooldown_seconds:
            return

        if not self.snapshot_rate_limiter.allow(now):
            return

        snapshot_path = None
        if self.config.alerts.save_unknown_snapshots:
            path = make_snapshot_path("unknown")
            cv2.imwrite(str(path), frame)
            snapshot_path = str(path)

        self.speech.speak(self.config.alerts.question_text)
        self.notifier.send_unknown_alert(
            person_label="Unknown",
            snapshot_path=snapshot_path,
            message="Someone is trying to enter the premises and was not recognized."
        )
        self.last_unknown_alert_ts = now
        logging.warning("Unknown person detected. Snapshot: %s", snapshot_path)

    def _draw_results(self, frame, results):
        if not self.config.display.draw_boxes:
            return frame

        for result in results:
            top, right, bottom, left = result.location
            color = (0, 255, 0) if result.is_known else (0, 0, 255)
            label = result.name if result.is_known else "Unknown"
            cv2.rectangle(frame, (left, top), (right, bottom), color, 2)
            cv2.rectangle(frame, (left, bottom - 35), (right, bottom), color, cv2.FILLED)
            cv2.putText(
                frame,
                label,
                (left + 6, bottom - 8),
                cv2.FONT_HERSHEY_DUPLEX,
                0.7,
                (255, 255, 255),
                1
            )
        return frame

    def run(self):
        logging.info("Smart Security Camera started.")
        if not self.registry.known_names:
            logging.warning("No known faces enrolled yet. Run enroll_face.py first.")

        while True:
            frame = self.camera.read()
            if frame is None:
                logging.error("Could not read frame from camera.")
                break

            self.frame_index += 1
            results = []

            if self.frame_index % self.config.camera.process_every_n_frames == 0:
                results = self.registry.recognize_faces(frame, self.config.recognition.tolerance)

                for result in results:
                    if result.is_known:
                        self._handle_known(result.name)
                    else:
                        self._handle_unknown(frame)

            output_frame = self._draw_results(frame.copy(), results)

            if self.config.display.show_window:
                cv2.imshow("Smart Security Camera", output_frame)
                key = cv2.waitKey(1) & 0xFF
                if key == ord("q"):
                    break

        self.camera.release()
        cv2.destroyAllWindows()
        logging.info("Smart Security Camera stopped.")
