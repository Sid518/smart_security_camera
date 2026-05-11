import argparse
import cv2
from src.smart_security_camera.camera import CameraManager
from src.smart_security_camera.config import load_app_config
from src.smart_security_camera.recognition import FaceRegistry
from src.smart_security_camera.utils import ensure_directories


def main():
    parser = argparse.ArgumentParser(description="Enroll a known face.")
    parser.add_argument("--name", required=True, help="Name of the person to enroll")
    args = parser.parse_args()

    config = load_app_config()
    ensure_directories()

    camera = CameraManager(config.camera)
    registry = FaceRegistry()

    print("Camera opened. Press 'c' to capture the face. Press 'q' to quit.")
    while True:
        frame = camera.read()
        if frame is None:
            print("Could not read frame from camera.")
            break

        display = frame.copy()
        cv2.putText(display, f"Enrolling: {args.name}", (20, 30), cv2.FONT_HERSHEY_SIMPLEX, 0.9, (0, 255, 0), 2)
        cv2.putText(display, "Press c to capture | q to quit", (20, 65), cv2.FONT_HERSHEY_SIMPLEX, 0.7, (255, 255, 255), 2)
        cv2.imshow("Enroll Face", display)

        key = cv2.waitKey(1) & 0xFF
        if key == ord("c"):
            success, message = registry.add_face_from_frame(args.name, frame)
            print(message)
            if success:
                break
        elif key == ord("q"):
            break

    camera.release()
    cv2.destroyAllWindows()


if __name__ == "__main__":
    main()
