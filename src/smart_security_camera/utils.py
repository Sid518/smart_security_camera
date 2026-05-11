from __future__ import annotations
from pathlib import Path
from datetime import datetime
from collections import deque
import logging


ROOT = Path(__file__).resolve().parents[2]
DATA_DIR = ROOT / "data"
ENCODINGS_PATH = DATA_DIR / "encodings" / "known_faces.pkl"
SNAPSHOTS_DIR = DATA_DIR / "snapshots"
EVENTS_PATH = DATA_DIR / "events.jsonl"
LOGS_DIR = ROOT / "logs"


def ensure_directories() -> None:
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    (DATA_DIR / "encodings").mkdir(parents=True, exist_ok=True)
    SNAPSHOTS_DIR.mkdir(parents=True, exist_ok=True)
    LOGS_DIR.mkdir(parents=True, exist_ok=True)


def timestamp() -> str:
    return datetime.now().strftime("%Y%m%d_%H%M%S")


def make_snapshot_path(prefix: str = "unknown") -> Path:
    return SNAPSHOTS_DIR / f"{prefix}_{timestamp()}.jpg"


class RateLimiter:
    def __init__(self, max_events: int, window_seconds: int = 60):
        self.max_events = max_events
        self.window_seconds = window_seconds
        self.events = deque()

    def allow(self, now_ts: float) -> bool:
        while self.events and now_ts - self.events[0] > self.window_seconds:
            self.events.popleft()
        if len(self.events) < self.max_events:
            self.events.append(now_ts)
            return True
        return False


def setup_logging(log_file: str) -> None:
    ensure_directories()
    root_logger = logging.getLogger()
    if root_logger.handlers:
        return
    logging.basicConfig(
        level=logging.INFO,
        format="%(asctime)s | %(levelname)s | %(message)s",
        handlers=[
            logging.FileHandler(log_file, encoding="utf-8"),
            logging.StreamHandler(),
        ],
    )
