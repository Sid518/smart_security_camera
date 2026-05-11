from __future__ import annotations

import threading
import time
from typing import Optional

import cv2


class CameraManager:
    def __init__(self, config):
        self._lock = threading.Lock()
        self._stop_event = threading.Event()
        self._thread: Optional[threading.Thread] = None
        self._latest_frame = None
        self._online = False

        self.cap = cv2.VideoCapture(config.source, cv2.CAP_DSHOW)
        self.cap.set(cv2.CAP_PROP_FRAME_WIDTH, config.width)
        self.cap.set(cv2.CAP_PROP_FRAME_HEIGHT, config.height)
        self.cap.set(cv2.CAP_PROP_BUFFERSIZE, 1)
        self.cap.set(cv2.CAP_PROP_FPS, 30)
        self.cap.set(cv2.CAP_PROP_FOURCC, cv2.VideoWriter_fourcc(*"MJPG"))

        self._thread = threading.Thread(target=self._capture_loop, name="camera-reader", daemon=True)
        self._thread.start()

    def _capture_loop(self):
        while not self._stop_event.is_set():
            ok, frame = self.cap.read()
            if not ok:
                with self._lock:
                    self._online = False
                time.sleep(0.08)
                continue

            with self._lock:
                self._latest_frame = frame
                self._online = True

    def read(self):
        with self._lock:
            if self._latest_frame is None:
                return None
            return self._latest_frame.copy()

    def is_online(self) -> bool:
        with self._lock:
            return self._online

    def release(self):
        self._stop_event.set()
        if self._thread and self._thread.is_alive():
            self._thread.join(timeout=1)
        self.cap.release()
