import type { ReactNode } from "react";
import { useMemo, useRef } from "react";

import { useSurveillanceData } from "./hooks/useSurveillanceData";
import { apiUrl } from "./lib/api";
import type { ActivityBox, EventItem, SnapshotItem } from "./types";

function formatTimestamp(timestamp: number | null | undefined) {
  if (!timestamp) return "Awaiting telemetry";
  return new Date(timestamp * 1000).toLocaleString();
}

function formatRelative(timestamp: number | null | undefined) {
  if (!timestamp) return "Pending";
  const seconds = Math.max(0, Math.floor(Date.now() / 1000 - timestamp));
  if (seconds < 60) return `${seconds}s ago`;
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m ago`;
  return `${Math.floor(seconds / 3600)}h ago`;
}

function humanizeState(state: string) {
  return state.replace(/_/g, " ");
}

function snapshotUrl(path: string | null | undefined) {
  if (!path) return null;
  const filename = path.split(/[\\/]/).pop();
  return filename ? apiUrl(`/snapshots/${filename}`) : null;
}

function badgeTone(state: string) {
  if (state === "camera_offline" || state === "reconnecting") return "border-alert/30 bg-alert/10 text-alert";
  if (state === "motion_detected") return "border-motion/30 bg-motion/10 text-motion";
  return "border-signal/30 bg-signal/10 text-signal";
}

function eventTone(severity: string) {
  if (severity === "critical" || severity === "high") return "border-alert/20";
  if (severity === "medium") return "border-motion/20";
  return "border-signal/20";
}

export default function App() {
  const {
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
  } = useSurveillanceData();
  const feedFrameRef = useRef<HTMLDivElement | null>(null);
  const streamUrl = useMemo(() => apiUrl(`/api/live/stream?transport=mjpeg&nonce=${streamNonce}`), [streamNonce]);
  const liveSubject = dashboard.activity.detectedSubjects[0]?.label ?? dashboard.latestDetection?.label ?? "Area clear";

  const goFullscreen = async () => {
    if (!feedFrameRef.current) return;
    if (document.fullscreenElement) {
      await document.exitFullscreen();
      return;
    }
    await feedFrameRef.current.requestFullscreen();
  };

  return (
    <div className="min-h-screen bg-ink text-frost">
      <div className="pointer-events-none fixed inset-0 overflow-hidden">
        <div className="absolute inset-0 bg-[radial-gradient(circle_at_top,rgba(126,145,255,0.11),transparent_28%),radial-gradient(circle_at_85%_25%,rgba(255,255,255,0.03),transparent_22%),linear-gradient(180deg,#06080d_0%,#090d14_42%,#05070b_100%)]" />
        <div className="absolute inset-0 bg-grid bg-[size:88px_88px] opacity-[0.05]" />
        <div className="absolute left-[14%] top-[-8rem] h-64 w-64 rounded-full bg-accent/10 blur-3xl" />
      </div>

      <main className="relative mx-auto flex w-full max-w-[1600px] flex-col gap-5 px-4 pb-[calc(2.2rem+env(safe-area-inset-bottom))] pt-[calc(1rem+env(safe-area-inset-top))] sm:px-6 xl:px-8">
        <header className="rounded-[30px] border border-white/10 bg-[linear-gradient(180deg,rgba(255,255,255,0.045),rgba(255,255,255,0.02))] px-5 py-5 shadow-panel sm:px-6">
          <div className="flex flex-col gap-5 xl:flex-row xl:items-end xl:justify-between">
            <div className="max-w-4xl space-y-3">
              <div className="inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/[0.03] px-3 py-1.5 font-mono text-[11px] uppercase tracking-[0.28em] text-mist">
                Secure Operations Interface
              </div>
              <div className="space-y-2">
                <h1 className="text-[2rem] font-semibold tracking-[0.06em] text-frost sm:text-[2.8rem]">Surveillance Command</h1>
                <p className="max-w-3xl text-sm leading-6 text-mist sm:text-[15px]">
                  Browser-native perimeter monitoring with live video transport, motion telemetry, snapshot capture, and a
                  disciplined operational history designed for desktop and mobile review.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <Metric label="Node state" value={humanizeState(dashboard.status.systemState)} tone={dashboard.status.online ? "signal" : "alert"} />
              <Metric label="Feed mode" value={dashboard.status.streamMode.toUpperCase()} tone="accent" />
              <Metric label="Events" value={String(dashboard.metrics.eventsToday)} tone="motion" />
              <Metric label="Alerts" value={String(dashboard.metrics.activeAlerts)} tone={dashboard.metrics.activeAlerts ? "alert" : "signal"} />
            </div>
          </div>
        </header>

        <section className="grid gap-5 xl:grid-cols-[minmax(0,1.78fr)_400px]">
          <div className="space-y-5">
            <Panel className="overflow-hidden p-0">
              <div className="border-b border-white/10 px-4 py-4 sm:px-6">
                <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                  <div className="space-y-1">
                    <div className="font-mono text-[11px] uppercase tracking-[0.28em] text-mist">Primary camera</div>
                    <div className="flex flex-wrap items-end gap-3">
                      <h2 className="text-xl font-semibold tracking-[0.05em] sm:text-2xl">Perimeter Node {dashboard.status.cameraSource}</h2>
                      <div className={`rounded-full border px-3 py-1.5 font-mono text-[11px] uppercase tracking-[0.24em] ${badgeTone(dashboard.activity.state)}`}>
                        {humanizeState(dashboard.activity.state)}
                      </div>
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <MetaChip label={`${dashboard.status.resolution.width} x ${dashboard.status.resolution.height}`} />
                    <MetaChip label={dashboard.status.monitoringEnabled ? "Monitoring armed" : "Standby"} />
                    <MetaChip label={`Recovery ${dashboard.status.reconnectAttempts}`} />
                  </div>
                </div>
              </div>

              <div ref={feedFrameRef} className="relative aspect-[16/10] overflow-hidden bg-[#030508] sm:aspect-[16/9]">
                <img
                  alt="Live camera stream"
                  className="h-full w-full object-cover"
                  src={streamUrl}
                  onLoad={() => setFeedState("feed_active")}
                  onError={() => setFeedState("reconnecting")}
                />
                <div className="absolute inset-0 bg-[linear-gradient(180deg,rgba(4,6,10,0.72)_0%,rgba(4,6,10,0.12)_36%,rgba(4,6,10,0.56)_100%)]" />
                <div className="absolute inset-[14px] rounded-[28px] border border-white/10" />
                <div className="absolute inset-0 bg-[linear-gradient(transparent_0%,rgba(255,255,255,0.02)_49%,transparent_100%)] bg-[length:100%_4px] opacity-[0.08]" />

                <div className="absolute inset-x-0 top-0 flex flex-col gap-3 p-4 sm:flex-row sm:items-start sm:justify-between sm:p-5">
                  <div className="max-w-sm rounded-[24px] border border-white/10 bg-black/35 px-4 py-3 shadow-panel">
                    <div className="flex items-center gap-2">
                      <span className={`h-2.5 w-2.5 rounded-full ${dashboard.status.online ? "bg-signal animate-pulseLine" : "bg-alert"}`} />
                      <span className="font-mono text-[11px] uppercase tracking-[0.24em] text-frost">
                        {feedState === "feed_active" ? "Live recording" : humanizeState(feedState)}
                      </span>
                    </div>
                    <p className="mt-2 text-[13px] text-mist">Latest frame {formatRelative(dashboard.status.lastFrameAt)}</p>
                  </div>

                  <div className="rounded-[24px] border border-white/10 bg-black/35 px-4 py-3 shadow-panel sm:text-right">
                    <div className="font-mono text-[11px] uppercase tracking-[0.24em] text-mist">Tracked subject</div>
                    <div className="mt-1 text-base font-medium tracking-[0.04em] text-frost">{liveSubject}</div>
                    <div className="mt-1 text-xs text-mist">{formatTimestamp(dashboard.activity.updatedAt ?? dashboard.status.lastFrameAt)}</div>
                  </div>
                </div>

                <div className="absolute inset-x-0 bottom-0 p-4 sm:p-5">
                  <div className="grid gap-3 rounded-[26px] border border-white/10 bg-black/35 p-4 shadow-panel backdrop-blur-[2px] lg:grid-cols-[1.2fr_1fr]">
                    <div className="space-y-3">
                      <div className="font-mono text-[11px] uppercase tracking-[0.24em] text-mist">Motion telemetry</div>
                      <div className="flex items-end gap-3">
                        <div className="text-4xl font-semibold leading-none tracking-[0.04em] text-frost">{Math.round(dashboard.activity.motionScore * 100)}%</div>
                        <div className="pb-1 text-xs uppercase tracking-[0.2em] text-mist">
                          {dashboard.activity.motionActive ? "Scene active" : "Scene stable"}
                        </div>
                      </div>
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <TelemetryStat label="Faces" value={String(dashboard.activity.faceBoxes.length)} />
                      <TelemetryStat label="Motion" value={String(dashboard.activity.motionBoxes.length)} />
                      <TelemetryStat label="Snapshots" value={String(dashboard.metrics.snapshotsSaved)} />
                      <TelemetryStat label="Alerts" value={String(dashboard.metrics.activeAlerts)} />
                    </div>
                  </div>
                </div>
              </div>
            </Panel>

            <div className="grid gap-5 lg:grid-cols-[minmax(0,1.14fr)_minmax(320px,0.86fr)]">
              <Panel>
                <SectionTitle eyebrow="Command layer" title="Operator controls" subtitle="Purpose-built actions with cleaner motion, better tap targets, and restrained emphasis." />
                <div className="mt-5 grid grid-cols-2 gap-3 xl:grid-cols-4">
                  <ActionButton label={dashboard.status.monitoringEnabled ? "Stop monitoring" : "Start monitoring"} hint="Detection pipeline" onClick={toggleMonitoring} />
                  <ActionButton label="Capture snapshot" hint="Save evidence" onClick={takeSnapshot} />
                  <ActionButton label="Reconnect feed" hint="Recover transport" onClick={triggerReconnect} />
                  <ActionButton label="Full screen" hint="Expand view" onClick={goFullscreen} />
                </div>
                <div className="mt-4 flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
                  <StatusPill label={actionState ?? "Operator channel stable"} />
                  <button
                    className="rounded-full border border-white/10 px-4 py-2 text-sm text-frost transition hover:border-accent/40 hover:bg-white/[0.03] hover:text-accent"
                    onClick={() => {
                      void refresh();
                      setStreamNonce((value) => value + 1);
                    }}
                  >
                    Refresh dashboard
                  </button>
                </div>
              </Panel>

              <Panel>
                <SectionTitle eyebrow="System posture" title="Node diagnostics" subtitle="Structured status blocks for a calmer, more credible operating surface." />
                <div className="mt-5 space-y-3">
                  <StatusRow label="Camera link" value={dashboard.status.online ? "Online" : "Offline"} />
                  <StatusRow label="Detection state" value={humanizeState(dashboard.activity.state)} />
                  <StatusRow label="Last frame" value={formatTimestamp(dashboard.status.lastFrameAt)} />
                  <StatusRow label="Known identities" value={dashboard.status.knownFaces.length ? dashboard.status.knownFaces.join(", ") : "No enrolled identities"} />
                </div>
              </Panel>
            </div>
          </div>

          <div className="space-y-5">
            <Panel>
              <SectionTitle eyebrow="Targeting layer" title="Live activity map" subtitle="Motion and subject surfaces styled like an intelligence brief, not a debug panel." />
              <div className="mt-5 space-y-3">
                {dashboard.activity.faceBoxes.length === 0 && dashboard.activity.motionBoxes.length === 0 ? <EmptyBlock label="No active overlays" detail="The monitored area is currently quiet." /> : null}
                {dashboard.activity.faceBoxes.map((item, index) => (
                  <OverlayItem key={`${item.label}-${index}`} item={item} />
                ))}
                {dashboard.activity.motionBoxes.map((item, index) => (
                  <OverlayItem key={`${item.label}-motion-${index}`} item={item} />
                ))}
              </div>
            </Panel>

            <Panel className="min-h-[360px]">
              <SectionTitle eyebrow="Operations log" title="Recent events" subtitle="Cleaner chronology with refined severity cues and stronger reading rhythm." />
              <div className="mt-5 space-y-3">
                {dashboard.events.length === 0 ? <EmptyBlock label="No events yet" detail="Events will appear here as monitoring activity comes in." /> : null}
                {dashboard.events.map((event) => (
                  <EventRow key={event.id} event={event} />
                ))}
              </div>
            </Panel>
          </div>
        </section>

        <section className="grid gap-5 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,0.8fr)]">
          <Panel>
            <SectionTitle eyebrow="Evidence archive" title="Snapshot gallery" subtitle="Sharper gallery framing with calmer metadata and better mobile scanability." />
            <div className="mt-5 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
              {dashboard.snapshots.length === 0 ? <EmptyBlock label="No snapshots saved" detail="Manual captures and automatic detections will populate this archive." /> : null}
              {dashboard.snapshots.map((item) => (
                <SnapshotCard key={item.filename} item={item} />
              ))}
            </div>
          </Panel>

          <Panel>
            <SectionTitle eyebrow="Priority channel" title="Alert queue" subtitle="High-severity detections and system faults isolated for fast review." />
            <div className="mt-5 space-y-3">
              {dashboard.alerts.length === 0 ? <EmptyBlock label="Queue clear" detail="No escalated incidents require review right now." /> : null}
              {dashboard.alerts.map((event) => (
                <EventRow key={event.id} event={event} compact />
              ))}
            </div>
          </Panel>
        </section>

        {loading ? (
          <section className="grid gap-4 lg:grid-cols-3">
            {Array.from({ length: 3 }).map((_, index) => (
              <div key={index} className="h-28 animate-pulse rounded-[28px] border border-white/10 bg-white/[0.03]" />
            ))}
          </section>
        ) : null}

        {error ? <div className="rounded-[28px] border border-alert/30 bg-alert/10 px-5 py-4 text-sm text-alert shadow-panel">{error}</div> : null}
      </main>
    </div>
  );
}

function Panel({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <section className={`rounded-[30px] border border-white/10 bg-white/[0.035] p-4 shadow-panel sm:p-5 ${className}`}>{children}</section>;
}

function SectionTitle({ eyebrow, title, subtitle }: { eyebrow: string; title: string; subtitle: string }) {
  return (
    <div>
      <p className="font-mono text-[11px] uppercase tracking-[0.28em] text-mist">{eyebrow}</p>
      <h3 className="mt-2 text-[1.35rem] font-semibold tracking-[0.05em] text-frost">{title}</h3>
      <p className="mt-1 text-sm leading-6 text-mist">{subtitle}</p>
    </div>
  );
}

function Metric({ label, value, tone }: { label: string; value: string; tone: "signal" | "accent" | "motion" | "alert" }) {
  const tones = { signal: "text-signal", accent: "text-accent", motion: "text-motion", alert: "text-alert" };
  return (
    <div className="rounded-[22px] border border-white/10 bg-black/20 px-4 py-3">
      <div className="text-[11px] uppercase tracking-[0.22em] text-mist">{label}</div>
      <div className={`mt-2 text-lg font-semibold tracking-[0.04em] ${tones[tone]}`}>{value}</div>
    </div>
  );
}

function MetaChip({ label }: { label: string }) {
  return <div className="rounded-full border border-white/10 bg-white/[0.04] px-3 py-1.5 font-mono text-[11px] uppercase tracking-[0.18em] text-mist">{label}</div>;
}

function TelemetryStat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-[18px] border border-white/10 bg-white/[0.04] px-3 py-2.5">
      <div className="text-[11px] uppercase tracking-[0.18em] text-mist">{label}</div>
      <div className="mt-1.5 text-sm font-medium tracking-[0.04em] text-frost">{value}</div>
    </div>
  );
}

function ActionButton({ label, hint, onClick }: { label: string; hint: string; onClick: () => void | Promise<void> }) {
  return (
    <button
      className="group rounded-[22px] border border-white/10 bg-[linear-gradient(180deg,rgba(255,255,255,0.05),rgba(255,255,255,0.025))] px-4 py-4 text-left transition duration-200 hover:-translate-y-0.5 hover:border-accent/35 hover:bg-accent/10"
      onClick={() => void onClick()}
    >
      <div className="text-sm font-medium tracking-[0.03em] text-frost transition group-hover:text-accent">{label}</div>
      <div className="mt-1 text-[11px] uppercase tracking-[0.18em] text-mist">{hint}</div>
    </button>
  );
}

function StatusPill({ label }: { label: string }) {
  return <div className="rounded-full border border-white/10 bg-white/[0.03] px-4 py-2 text-sm text-mist">{label}</div>;
}

function StatusRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-start justify-between gap-4 rounded-[22px] border border-white/10 bg-black/20 px-4 py-3.5">
      <span className="text-sm text-mist">{label}</span>
      <span className="max-w-[64%] text-right text-sm font-medium tracking-[0.03em] text-frost">{value}</span>
    </div>
  );
}

function OverlayItem({ item }: { item: ActivityBox }) {
  const tone = item.kind === "motion" ? "border-motion/20 bg-motion/10" : item.isKnown ? "border-signal/20 bg-signal/10" : "border-alert/20 bg-alert/10";
  return (
    <div className={`rounded-[22px] border px-4 py-3 ${tone}`}>
      <div className="flex items-start justify-between gap-3">
        <div>
          <div className="text-sm font-medium tracking-[0.03em] text-frost">{item.label}</div>
          <div className="mt-1 text-[11px] uppercase tracking-[0.18em] text-mist">{item.kind === "motion" ? "Motion region" : item.isKnown ? "Recognized face" : "Unknown face"}</div>
        </div>
        <div className="text-right font-mono text-[11px] text-mist">
          <div>{item.box.left}, {item.box.top}</div>
          <div>{item.box.right}, {item.box.bottom}</div>
        </div>
      </div>
    </div>
  );
}

function EventRow({ event, compact = false }: { event: EventItem; compact?: boolean }) {
  const dotTone = event.severity === "critical" || event.severity === "high" ? "bg-alert" : event.severity === "medium" ? "bg-motion" : "bg-signal";
  return (
    <article className={`rounded-[22px] border bg-black/20 px-4 py-3.5 ${eventTone(event.severity)}`}>
      <div className="flex gap-3">
        <div className={`mt-1 h-2.5 w-2.5 shrink-0 rounded-full ${dotTone}`} />
        <div className="flex min-w-0 flex-1 items-start justify-between gap-3">
          <div>
            <div className="text-sm font-medium tracking-[0.03em] text-frost">{event.title}</div>
            <div className="mt-1 text-sm leading-6 text-mist">{event.description}</div>
          </div>
          <div className="shrink-0 text-right">
            <div className="font-mono text-[11px] uppercase tracking-[0.18em] text-mist">{event.type}</div>
            <div className="mt-2 text-xs text-mist">{compact ? formatRelative(event.timestamp) : formatTimestamp(event.timestamp)}</div>
          </div>
        </div>
      </div>
    </article>
  );
}

function SnapshotCard({ item }: { item: SnapshotItem }) {
  const src = snapshotUrl(item.path);
  return (
    <article className="group overflow-hidden rounded-[24px] border border-white/10 bg-black/20 transition duration-200 hover:-translate-y-0.5 hover:border-white/15">
      <div className="relative aspect-[4/3] overflow-hidden bg-[#080b10]">
        {src ? <img alt={item.filename} className="h-full w-full object-cover transition duration-500 group-hover:scale-[1.03]" src={src} /> : null}
        <div className="absolute inset-0 bg-[linear-gradient(180deg,transparent_0%,rgba(4,6,10,0.12)_55%,rgba(4,6,10,0.58)_100%)]" />
        <div className="absolute bottom-3 left-3 rounded-full border border-white/10 bg-black/35 px-3 py-1 font-mono text-[10px] uppercase tracking-[0.18em] text-mist">
          {item.event?.status ?? "archive"}
        </div>
      </div>
      <div className="space-y-2 p-4">
        <div className="text-sm font-medium tracking-[0.03em] text-frost">{item.event?.title ?? item.filename}</div>
        <div className="text-sm text-mist">{formatTimestamp(item.modifiedAt)}</div>
      </div>
    </article>
  );
}

function EmptyBlock({ label, detail }: { label: string; detail: string }) {
  return (
    <div className="rounded-[22px] border border-dashed border-white/12 bg-white/[0.02] px-4 py-5">
      <div className="text-sm font-medium tracking-[0.03em] text-frost">{label}</div>
      <div className="mt-1 text-sm leading-6 text-mist">{detail}</div>
    </div>
  );
}
