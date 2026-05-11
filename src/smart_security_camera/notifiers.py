from __future__ import annotations
import os
import smtplib
import requests
from email.message import EmailMessage
from typing import Optional

from .config import get_env


class TelegramNotifier:
    def __init__(self):
        self.bot_token = get_env("TELEGRAM_BOT_TOKEN")
        self.chat_id = get_env("TELEGRAM_CHAT_ID")

    @property
    def enabled(self) -> bool:
        return bool(self.bot_token and self.chat_id)

    def send_message(self, text: str) -> None:
        if not self.enabled:
            return
        url = f"https://api.telegram.org/bot{self.bot_token}/sendMessage"
        requests.post(url, json={"chat_id": self.chat_id, "text": text}, timeout=15)

    def send_photo(self, image_path: str, caption: str) -> None:
        if not self.enabled:
            return
        url = f"https://api.telegram.org/bot{self.bot_token}/sendPhoto"
        with open(image_path, "rb") as f:
            requests.post(
                url,
                data={"chat_id": self.chat_id, "caption": caption},
                files={"photo": f},
                timeout=30
            )


class EmailNotifier:
    def __init__(self):
        self.smtp_host = get_env("SMTP_HOST")
        self.smtp_port = int(get_env("SMTP_PORT", "587"))
        self.username = get_env("SMTP_USERNAME")
        self.password = get_env("SMTP_PASSWORD")
        self.alert_to = get_env("ALERT_EMAIL_TO")

    @property
    def enabled(self) -> bool:
        return bool(self.smtp_host and self.username and self.password and self.alert_to)

    def send_message(self, subject: str, body: str, image_path: Optional[str] = None) -> None:
        if not self.enabled:
            return

        msg = EmailMessage()
        msg["Subject"] = subject
        msg["From"] = self.username
        msg["To"] = self.alert_to
        msg.set_content(body)

        if image_path and os.path.exists(image_path):
            with open(image_path, "rb") as f:
                data = f.read()
            msg.add_attachment(data, maintype="image", subtype="jpeg", filename=os.path.basename(image_path))

        with smtplib.SMTP(self.smtp_host, self.smtp_port, timeout=20) as server:
            server.starttls()
            server.login(self.username, self.password)
            server.send_message(msg)


class NotificationManager:
    def __init__(self):
        self.telegram = TelegramNotifier()
        self.email = EmailNotifier()
        self.owner_phone_label = get_env("OWNER_PHONE_LABEL", "Dad")

    def send_unknown_alert(self, person_label: str, snapshot_path: Optional[str], message: str) -> None:
        text = (
            f"🚨 Unknown person detected\n"
            f"Label: {person_label}\n"
            f"Message: {message}\n"
            f"Notify: {self.owner_phone_label}"
        )

        if snapshot_path and self.telegram.enabled:
            self.telegram.send_photo(snapshot_path, text)
        elif self.telegram.enabled:
            self.telegram.send_message(text)

        if self.email.enabled:
            self.email.send_message(
                subject="Unknown person detected",
                body=text,
                image_path=snapshot_path,
            )
