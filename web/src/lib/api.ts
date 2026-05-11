import type { DashboardPayload, SnapshotItem, StatusPayload } from "../types";

const API_BASE = import.meta.env.VITE_API_BASE_URL?.replace(/\/$/, "") ?? "";

export function apiUrl(path: string) {
  return `${API_BASE}${path}`;
}

export function websocketUrl() {
  const base = API_BASE || window.location.origin;
  const url = new URL(base);
  url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
  url.pathname = "/ws/live";
  return url.toString();
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(apiUrl(path), {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...(init?.headers ?? {}),
    },
  });

  if (!response.ok) {
    const payload = await response.text();
    throw new Error(payload || `Request failed with ${response.status}`);
  }

  return (await response.json()) as T;
}

export function fetchDashboard() {
  return request<DashboardPayload>("/api/dashboard");
}

export function startMonitoring() {
  return request<StatusPayload>("/api/actions/monitoring/start", { method: "POST" });
}

export function stopMonitoring() {
  return request<StatusPayload>("/api/actions/monitoring/stop", { method: "POST" });
}

export function reconnectFeed() {
  return request<{ queued: boolean; reconnectAttempts: number }>("/api/actions/reconnect", { method: "POST" });
}

export function captureSnapshot() {
  return request<SnapshotItem>("/api/actions/snapshot", { method: "POST" });
}
