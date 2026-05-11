from src.smart_security_camera.config import load_app_config
from src.smart_security_camera.notifiers import NotificationManager

if __name__ == "__main__":
    config = load_app_config()
    notifier = NotificationManager()
    notifier.send_unknown_alert(
        person_label="Unknown",
        snapshot_path=None,
        message="Test alert from Smart Security Camera."
    )
    print("Test alert sent (if notifier is configured).")
