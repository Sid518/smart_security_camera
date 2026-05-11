import { useEffect, useRef, useState } from "react";

import { captureSnapshot, fetchDashboard, reconnectFeed, startMonitoring, stopMonitoring, websocketUrl } from "../lib/api";
import type { ActivityPayload, DashboardPayload, EventItem, SnapshotItem, StatusPayload } from "../types";

type FeedState = "loading_stream" | "feed_active" | "reconnecting" | "camera_offline";

const DEFAULT_STATUS: StatusPayload = {
  online: false,
  feedActive: false,
  monitoringEnabled: true,
  systemState: "loading_stream",
  lastFrameAt: null,
  knownFaces: [],
  cameraSource: 0,
  streamMode: "mjpeg",
  activeSubjects: [],
  reconnectAttempts: 0,
  resolution: { width: 1280, height: 720 },
};

const DEFAULT_ACTIVITY: ActivityPayload = {
  state: "loading_stream",
  motionActive: false,
  motionScore: 0,
  detectedSubjects: [],
  motionBoxes: [],
  faceBoxes: [],
  updatedAt: null,
};

const DEFAULT_DASHBOARD: DashboardPayload = {
  status: DEFAULT_STATUS,
  activity: DEFAULT_ACTIVITY,
  latestDetection: null,
  events: [],
  snapshots: [],
  alerts: [],
  metrics: { eventsToday: 0, snapshotsSaved: 0, activeAlerts: 0 },
};

function prependUnique<T extends { id?: string; filename?: string }>(list: T[], incoming: T, limit: number) {
  const next = [incoming, ...list.filter((item) => item.id !== incoming.id && item.filename !== incoming.filename)];
  return next.slice(0, limit);
}

export function useSurveillanceData() {
  const [dashboard, setDashboard] = useState<DashboardPayload>(DEFAULT_DASHBOARD);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedState, setFeedState] = useState<FeedState>("loading_stream");
  const [streamNonce, setStreamNonce] = useState(0);
  const [actionState, setActionState] = useState<string | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const reconnectTimerRef = useRef<number | null>(null);

  useEffect(() => {
    let active = true;

    const loadDashboard = async () => {
      try {
        const payload = await fetchDashboard();
        if (!active) return;
        setDashboard(payload);
        setFeedState(payload.status.online ? "feed_active" : "camera_offline");
        setError(null);
      } catch (loadError) {
        if (!active) return;
        setError(loadError instanceof Error ? loadError.message : "Failed to load dashboard.");
        setFeedState("camera_offline");
      } finally {
        if (active) setLoading(false);
      }
    };

    const connect = () => {
      if (!active) return;
      wsRef.current?.close();

      const socket = new WebSocket(websocketUrl());
      wsRef.current = socket;

      socket.onopen = () => {
        if (active) setError(null);
      };

      socket.onmessage = (event) => {
        try {
          const message = JSON.parse(event.data) as { channel: string; payload: unknown };
          if (message.channel === "bootstrap") {
            const payload = message.payload as DashboardPayload;
            setDashboard(payload);
            setFeedState(payload.status.online ? "feed_active" : "camera_offline");
            return;
          }
          if (message.channel === "status") {
            const payload = message.payload as StatusPayload;
            setDashboard((current) => ({ ...current, status: payload }));
            setFeedState(payload.online ? "feed_active" : payload.systemState === "reconnecting" ? "reconnecting" : "camera_offline");
            return;
          }
          if (message.channel === "activity") {
            const payload = message.payload as ActivityPayload;
            setDashboard((current) => ({ ...current, activity: payload }));
            return;
          }
          if (message.channel === "event") {
            const payload = message.payload as EventItem;
            setDashboard((current) => {
              const events = prependUnique(current.events, payload, 18);
              const alerts =
                payload.severity === "high" || payload.severity === "critical"
                  ? prependUnique(current.alerts, payload, 8)
                  : current.alerts;
              return {
                ...current,
                events,
                alerts,
                metrics: {
                  ...current.metrics,
                  eventsToday: current.metrics.eventsToday + 1,
                  activeAlerts: alerts.length,
                },
              };
            });
          }
        } catch {
          setError("Realtime channel delivered malformed data.");
        }
      };

      socket.onclose = () => {
        if (!active) return;
        setFeedState((current) => (current === "camera_offline" ? current : "reconnecting"));
        reconnectTimerRef.current = window.setTimeout(connect, 1800);
      };

      socket.onerror = () => {
        if (!active) return;
        setError("Realtime channel interrupted.");
        socket.close();
      };
    };

    void loadDashboard();
    connect();
    const interval = window.setInterval(() => void loadDashboard(), 15000);

    return () => {
      active = false;
      window.clearInterval(interval);
      if (reconnectTimerRef.current) window.clearTimeout(reconnectTimerRef.current);
      wsRef.current?.close();
    };
  }, []);

  const refresh = async () => {
    setLoading(true);
    const payload = await fetchDashboard();
    setDashboard(payload);
    setFeedState(payload.status.online ? "feed_active" : "camera_offline");
    setLoading(false);
  };

  const toggleMonitoring = async () => {
    setActionState(dashboard.status.monitoringEnabled ? "Pausing monitoring" : "Resuming monitoring");
    try {
      const payload = dashboard.status.monitoringEnabled ? await stopMonitoring() : await startMonitoring();
      setDashboard((current) => ({ ...current, status: payload }));
    } finally {
      setActionState(null);
    }
  };

  const takeSnapshot = async () => {
    setActionState("Saving snapshot");
    try {
      const snapshot = await captureSnapshot();
      setDashboard((current) => ({
        ...current,
        snapshots: prependUnique(current.snapshots, snapshot as SnapshotItem, 12),
        metrics: {
          ...current.metrics,
          snapshotsSaved: current.metrics.snapshotsSaved + 1,
        },
      }));
    } finally {
      setActionState(null);
    }
  };

  const triggerReconnect = async () => {
    setActionState("Reconnecting feed");
    setFeedState("reconnecting");
    try {
      await reconnectFeed();
      setStreamNonce((current) => current + 1);
    } finally {
      setActionState(null);
    }
  };

  return {
    dashboard,
    loading,
    error,
    feedState,
    streamNonce,
    actionState,
    setFeedState,
    setStreamNonce,
    refresh,
    toggleMonitoring,
    takeSnapshot,
    triggerReconnect,
  };
}
