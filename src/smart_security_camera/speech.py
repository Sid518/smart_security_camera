import threading

try:
    import pyttsx3
except Exception:
    pyttsx3 = None


class SpeechEngine:
    def __init__(self, enabled: bool = True, rate: int = 180):
        self.enabled = enabled and pyttsx3 is not None
        self.rate = rate
        self.engine = None
        if self.enabled:
            try:
                self.engine = pyttsx3.init()
                self.engine.setProperty("rate", rate)
            except Exception:
                self.enabled = False
                self.engine = None

    def speak(self, text: str) -> None:
        if not self.enabled or not self.engine:
            print(f"[AUDIO DISABLED] {text}")
            return

        def _run():
            try:
                self.engine.say(text)
                self.engine.runAndWait()
            except Exception:
                print(f"[AUDIO ERROR] {text}")

        thread = threading.Thread(target=_run, daemon=True)
        thread.start()
