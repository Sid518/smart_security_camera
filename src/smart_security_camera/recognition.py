from __future__ import annotations
import pickle
from dataclasses import dataclass
from typing import List, Tuple
import cv2
import numpy as np
import face_recognition

from .utils import ENCODINGS_PATH, ensure_directories


@dataclass
class MatchResult:
    name: str
    location: tuple[int, int, int, int]
    is_known: bool
    confidence_text: str


class FaceRegistry:
    def __init__(self, encodings_path=ENCODINGS_PATH):
        self.encodings_path = encodings_path
        ensure_directories()
        self.known_names: List[str] = []
        self.known_encodings: List[np.ndarray] = []
        self._load()

    def _load(self):
        if self.encodings_path.exists():
            with open(self.encodings_path, "rb") as f:
                data = pickle.load(f)
                self.known_names = data.get("names", [])
                self.known_encodings = data.get("encodings", [])

    def _save(self):
        with open(self.encodings_path, "wb") as f:
            pickle.dump({"names": self.known_names, "encodings": self.known_encodings}, f)

    def add_face_from_frame(self, name: str, frame) -> tuple[bool, str]:
        rgb = cv2.cvtColor(frame, cv2.COLOR_BGR2RGB)
        locations = face_recognition.face_locations(rgb, model="hog")
        if not locations:
            return False, "No face found. Try again in better lighting."
        encodings = face_recognition.face_encodings(rgb, locations)
        if not encodings:
            return False, "A face was found, but encoding failed."
        self.known_names.append(name)
        self.known_encodings.append(encodings[0])
        self._save()
        return True, f"Saved face for {name}."

    def recognize_faces(self, frame, tolerance: float) -> List[MatchResult]:
        rgb = cv2.cvtColor(frame, cv2.COLOR_BGR2RGB)
        locations = face_recognition.face_locations(rgb, model="hog")
        encodings = face_recognition.face_encodings(rgb, locations)

        results: List[MatchResult] = []
        for face_encoding, location in zip(encodings, locations):
            name = "Unknown"
            confidence_text = ""
            is_known = False

            if self.known_encodings:
                distances = face_recognition.face_distance(self.known_encodings, face_encoding)
                best_index = int(np.argmin(distances))
                best_distance = float(distances[best_index])

                if best_distance <= tolerance:
                    name = self.known_names[best_index]
                    is_known = True

                confidence_text = f"{(1 - best_distance):.2f}"

            results.append(
                MatchResult(
                    name=name,
                    location=location,
                    is_known=is_known,
                    confidence_text=confidence_text
                )
            )
        return results
