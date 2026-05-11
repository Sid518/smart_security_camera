from __future__ import annotations

import json
import threading
from collections import deque
from pathlib import Path
from typing import Deque, Optional

from .utils import EVENTS_PATH, ensure_directories


class EventStore:
    def __init__(self, path: Path = EVENTS_PATH, max_items: int = 500) -> None:
        self.path = path
        self.max_items = max_items
        self._lock = threading.Lock()
        self._events: Deque[dict] = deque(maxlen=max_items)
        ensure_directories()
        self._load()

    def _load(self) -> None:
        if not self.path.exists():
            return
        for line in self.path.read_text(encoding="utf-8").splitlines():
            line = line.strip()
            if not line:
                continue
            try:
                self._events.appendleft(json.loads(line))
            except json.JSONDecodeError:
                continue

    def append(self, event: dict) -> dict:
        ensure_directories()
        payload = dict(event)
        with self._lock:
            with self.path.open("a", encoding="utf-8") as handle:
                handle.write(json.dumps(payload) + "\n")
            self._events.appendleft(payload)
        return payload

    def recent(self, limit: int = 50, event_type: Optional[str] = None) -> list[dict]:
        with self._lock:
            items = list(self._events)
        if event_type:
            items = [item for item in items if item.get("type") == event_type]
        return items[:limit]
