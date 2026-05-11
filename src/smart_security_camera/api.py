from __future__ import annotations

import asyncio
import json
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Optional

from fastapi import FastAPI, HTTPException, Query, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse, Response, StreamingResponse
from fastapi.staticfiles import StaticFiles

from .service import SecurityCameraService
from .utils import SNAPSHOTS_DIR


WEB_DIST_DIR = Path(__file__).resolve().parents[2] / "web" / "dist"


def build_stream(service: SecurityCameraService):
    boundary = "frame"
    last_sequence = 0

    while True:
        packet = service.wait_for_frame(last_sequence=last_sequence, timeout=1.0)
        if packet is None:
            continue

        last_sequence = packet.sequence
        yield (
            b"--" + boundary.encode("ascii") + b"\r\n"
            b"Content-Type: image/jpeg\r\n"
            b"Cache-Control: no-cache, private\r\n"
            b"Pragma: no-cache\r\n\r\n" + packet.jpeg_bytes + b"\r\n"
        )


def create_api(service: Optional[SecurityCameraService] = None) -> FastAPI:
    camera_service = service

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        nonlocal camera_service
        if camera_service is None:
            camera_service = SecurityCameraService()
        camera_service.start()
        try:
            yield
        finally:
            camera_service.stop()

    app = FastAPI(title="Smart Security Camera API", version="2.0.0", lifespan=lifespan)
    app.add_middleware(
        CORSMiddleware,
        allow_origins=["*"],
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    if SNAPSHOTS_DIR.exists():
        app.mount("/snapshots", StaticFiles(directory=SNAPSHOTS_DIR), name="snapshots")

    if WEB_DIST_DIR.exists():
        app.mount("/assets", StaticFiles(directory=WEB_DIST_DIR / "assets"), name="web-assets")

    def get_service() -> SecurityCameraService:
        if camera_service is None:
            raise HTTPException(status_code=503, detail="Camera service is not running.")
        return camera_service

    @app.get("/health")
    def health():
        return {"status": "ok"}

    @app.get("/api/dashboard")
    def dashboard():
        return get_service().get_dashboard()

    @app.get("/api/status")
    def status():
        return get_service().get_status()

    @app.get("/api/activity")
    def activity():
        return get_service().get_activity()

    @app.get("/api/detections/latest")
    def latest_detection():
        data = get_service().get_latest_detection()
        if not data:
            return JSONResponse({"message": "No detections yet."}, status_code=404)
        return data

    @app.get("/api/events")
    def events(
        limit: int = Query(default=40, ge=1, le=200),
        event_type: Optional[str] = Query(default=None, alias="type"),
    ):
        return {"items": get_service().get_events(limit=limit, event_type=event_type)}

    @app.get("/api/alerts")
    def alerts(limit: int = Query(default=20, ge=1, le=100)):
        return {"items": get_service().get_alerts(limit)}

    @app.get("/api/history/snapshots")
    def snapshots(limit: int = Query(default=50, ge=1, le=200)):
        return {"items": get_service().list_snapshots(limit)}

    @app.post("/api/actions/snapshot")
    def capture_snapshot():
        snapshot = get_service().capture_snapshot()
        if snapshot is None:
            raise HTTPException(status_code=409, detail="No camera frame available yet.")
        return snapshot

    @app.post("/api/actions/monitoring/start")
    def start_monitoring():
        return get_service().set_monitoring(True)

    @app.post("/api/actions/monitoring/stop")
    def stop_monitoring():
        return get_service().set_monitoring(False)

    @app.post("/api/actions/reconnect")
    def reconnect():
        return get_service().request_reconnect()

    @app.get("/api/live/frame")
    def live_frame():
        frame = get_service().get_latest_frame()
        if frame is None:
            raise HTTPException(status_code=503, detail="Camera frame is not available yet.")
        return Response(
            content=frame,
            media_type="image/jpeg",
            headers={
                "Cache-Control": "no-cache, no-store, must-revalidate",
                "Pragma": "no-cache",
                "Expires": "0",
            },
        )

    @app.get("/api/live/stream")
    def live_stream():
        return StreamingResponse(
            build_stream(get_service()),
            media_type="multipart/x-mixed-replace; boundary=frame",
            headers={
                "Cache-Control": "no-cache, no-store, must-revalidate",
                "Pragma": "no-cache",
                "Expires": "0",
                "Connection": "keep-alive",
            },
        )

    @app.websocket("/ws/live")
    async def live_updates(websocket: WebSocket):
        service = get_service()
        await websocket.accept()
        loop = asyncio.get_running_loop()
        queue: asyncio.Queue[dict] = asyncio.Queue()

        def on_message(message: dict) -> None:
            loop.call_soon_threadsafe(queue.put_nowait, message)

        service.subscribe(on_message)
        await websocket.send_json({"channel": "status", "payload": service.get_status()})
        await websocket.send_json({"channel": "activity", "payload": service.get_activity()})
        await websocket.send_json({"channel": "bootstrap", "payload": service.get_dashboard()})

        try:
            while True:
                message = await queue.get()
                await websocket.send_text(json.dumps(message))
        except WebSocketDisconnect:
            service.unsubscribe(on_message)
        except Exception:
            service.unsubscribe(on_message)
            raise

    @app.get("/{full_path:path}")
    def web_app(full_path: str):
        if not WEB_DIST_DIR.exists():
            raise HTTPException(status_code=404, detail="Web client has not been built yet.")
        target = WEB_DIST_DIR / full_path
        if full_path and target.exists() and target.is_file():
            return FileResponse(target)
        return FileResponse(WEB_DIST_DIR / "index.html")

    return app


app = create_api()
