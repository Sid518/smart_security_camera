from dataclasses import dataclass
from pathlib import Path
import os
import yaml
from dotenv import load_dotenv


@dataclass
class CameraConfig:
    source: int
    width: int
    height: int
    process_every_n_frames: int


@dataclass
class RecognitionConfig:
    tolerance: float
    min_face_size: int


@dataclass
class AlertsConfig:
    unknown_alert_cooldown_seconds: int
    save_unknown_snapshots: bool
    question_text: str
    known_greeting_template: str
    max_unknown_snapshots_per_minute: int


@dataclass
class DisplayConfig:
    show_window: bool
    draw_boxes: bool


@dataclass
class AudioConfig:
    enabled: bool
    rate: int


@dataclass
class LoggingConfig:
    file: str


@dataclass
class AppConfig:
    camera: CameraConfig
    recognition: RecognitionConfig
    alerts: AlertsConfig
    display: DisplayConfig
    audio: AudioConfig
    logging: LoggingConfig


def load_app_config(config_path: str = "config.yaml") -> AppConfig:
    load_dotenv()
    path = Path(config_path)
    data = yaml.safe_load(path.read_text(encoding="utf-8"))

    return AppConfig(
        camera=CameraConfig(**data["camera"]),
        recognition=RecognitionConfig(**data["recognition"]),
        alerts=AlertsConfig(**data["alerts"]),
        display=DisplayConfig(**data["display"]),
        audio=AudioConfig(**data["audio"]),
        logging=LoggingConfig(**data["logging"]),
    )


def get_env(name: str, default: str = "") -> str:
    return os.getenv(name, default)
