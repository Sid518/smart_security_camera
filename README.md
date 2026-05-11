# Smart Security Camera

Production-style browser surveillance dashboard built on top of the existing Python camera and recognition pipeline.

## What changed

The project now has two primary application surfaces:

- `src/smart_security_camera/` - Python backend for camera capture, motion analysis, face recognition, snapshots, event persistence, MJPEG live streaming, and realtime WebSocket updates
- `web/` - React + Vite + Tailwind web dashboard optimized for desktop and mobile browsers

The older Expo client still exists in `mobile-app/`, but the new browser dashboard is now the main product experience.

## Updated architecture

```text
smart_security_camera/
├── config.yaml
├── data/
│   ├── encodings/
│   ├── events.jsonl
│   └── snapshots/
├── logs/
├── mobile-app/
├── src/
│   └── smart_security_camera/
│       ├── api.py
│       ├── app.py
│       ├── camera.py
│       ├── config.py
│       ├── notifiers.py
│       ├── recognition.py
│       ├── service.py
│       ├── speech.py
│       ├── storage.py
│       └── utils.py
├── tests/
├── web/
│   ├── public/
│   ├── src/
│   ├── dist/
│   └── package.json
├── run.py
├── run_mobile_api.py
└── requirements.txt
```

## Core capabilities

- Continuous live browser feed using MJPEG streaming
- Motion/activity detection with realtime state updates
- Face recognition integrated with the existing enrolled-face pipeline
- Manual snapshot capture and automatic unknown-person captures
- Persistent event log stored in `data/events.jsonl`
- Realtime dashboard updates over WebSocket
- Mobile-first responsive tactical dashboard UI

## Live feed pipeline

The backend keeps the webcam open in a dedicated service thread:

1. OpenCV reads frames from the configured camera source
2. Frames are analyzed for motion and face recognition
3. A polished overlay frame is JPEG-encoded for browser delivery
4. `/api/live/stream` serves the feed as MJPEG for low-latency continuous rendering in standard browsers
5. `/ws/live` pushes status, activity, and event updates to the dashboard in realtime

This avoids the fake "refreshing snapshot" feeling and gives the browser a continuous live-monitor experience.

## Mobile responsiveness

The web dashboard is designed mobile-first:

- live feed stays at the top on smaller screens
- quick actions become large touch targets
- panels stack vertically without overflow
- event log and snapshot sections remain readable on narrow widths
- safe-area padding is included for phone browsers and home-screen installs

## Setup

### Backend

1. Create and activate a virtual environment if needed
2. Install Python dependencies:

```bash
pip install -r requirements.txt
```

3. Configure your environment variables in `.env`
4. Enroll known faces if needed:

```bash
python enroll_face.py --name Siddhartha
```

### Frontend

Install web dependencies:

```bash
cd web
npm install
```

## Run locally

### 1. Start the backend

```bash
venv\Scripts\python.exe run_mobile_api.py
```

The API runs on `http://localhost:8000`.

### 2. Start the web dashboard in development

```bash
cd web
npm run dev
```

Open the Vite URL shown in the terminal, usually `http://localhost:5173`.

### 3. Build the web dashboard

```bash
cd web
npm run build
```

After a build, the FastAPI backend can also serve the production frontend from `web/dist`.

## Environment and configuration

Important settings live in:

- `config.yaml` for camera, recognition, display, audio, and logging options
- `.env` for Telegram and email notifier credentials

If the camera source changes, update:

```yaml
camera:
  source: 0
```

## Main API routes

- `GET /api/dashboard`
- `GET /api/status`
- `GET /api/activity`
- `GET /api/events`
- `GET /api/alerts`
- `GET /api/history/snapshots`
- `POST /api/actions/snapshot`
- `POST /api/actions/monitoring/start`
- `POST /api/actions/monitoring/stop`
- `POST /api/actions/reconnect`
- `GET /api/live/frame`
- `GET /api/live/stream`
- `WS /ws/live`

Snapshots are served from:

- `GET /snapshots/<filename>`

## Verification

Backend tests:

```bash
venv\Scripts\python.exe -m unittest discover -s tests -v
```

Frontend build:

```bash
cd web
npm run build
```

## Notes

- The backend remains Python-based because the existing camera, OpenCV, and face-recognition pipeline was the strongest foundation to preserve
- The new frontend is the primary product UI and is built to work well on desktop and mobile browsers
- For a single-origin production-style local demo, build the frontend first and then load the backend on port `8000`
