import { StatusBar } from "expo-status-bar";
import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Animated,
  Image,
  Pressable,
  RefreshControl,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from "react-native";
import { WebView } from "react-native-webview";

type StatusPayload = {
  online: boolean;
  lastFrameAt: number | null;
  knownFaces: string[];
  cameraSource: number;
};

type DetectionItem = {
  timestamp: number;
  label: string;
  is_known: boolean;
  confidence: string;
  snapshot_path: string | null;
};

type SnapshotItem = {
  filename: string;
  path: string;
  modifiedAt: number;
  size: number;
};

type ScreenKey = "home" | "live" | "alerts" | "history";

const DEFAULT_BASE_URL = "http://192.168.1.100:8000";
const LOW_BANDWIDTH_REFRESH_MS = 700;
const palette = {
  bg: "#0B0F14",
  bgSecondary: "#121821",
  panel: "rgba(18, 24, 33, 0.82)",
  border: "rgba(0, 229, 255, 0.18)",
  borderAlert: "rgba(255, 59, 48, 0.35)",
  cyan: "#00E5FF",
  blue: "#2979FF",
  red: "#FF3B30",
  green: "#2CE67D",
  white: "#F4F7FB",
  textMuted: "#94A3B8",
  glass: "rgba(255,255,255,0.04)",
};

function usePollingJson<T>(url: string | null, intervalMs: number, initialValue: T) {
  const [data, setData] = useState<T>(initialValue);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!url) {
      return;
    }
    let active = true;
    const load = async () => {
      try {
        const response = await fetch(url);
        if (!response.ok) {
          throw new Error(`Request failed: ${response.status}`);
        }
        const payload = await response.json();
        if (active) {
          setData(payload);
          setError(null);
        }
      } catch (err) {
        if (active) {
          setError(err instanceof Error ? err.message : "Unknown error");
        }
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    };
    void load();
    const timer = setInterval(() => void load(), intervalMs);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [intervalMs, url]);
  return { data, loading, error, setLoading };
}

function useSnapshotFrame(baseUrl: string, enabled: boolean) {
  const [frameUrl, setFrameUrl] = useState(`${baseUrl}/api/live/frame?ts=${Date.now()}`);
  useEffect(() => {
    setFrameUrl(`${baseUrl}/api/live/frame?ts=${Date.now()}`);
    if (!enabled) {
      return;
    }
    const timer = setInterval(() => {
      setFrameUrl(`${baseUrl}/api/live/frame?ts=${Date.now()}`);
    }, LOW_BANDWIDTH_REFRESH_MS);
    return () => clearInterval(timer);
  }, [baseUrl, enabled]);
  return frameUrl;
}

function formatDate(ts: number | null | undefined) {
  if (!ts) return "Not available";
  return new Date(ts * 1000).toLocaleString();
}

function snapshotUri(baseUrl: string, snapshotPath: string | null) {
  if (!snapshotPath) return null;
  const filename = snapshotPath.split(/[\\/]/).pop();
  return filename ? `${baseUrl}/snapshots/${filename}` : null;
}

function usePulse() {
  const pulse = useRef(new Animated.Value(0.55)).current;
  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: 1, duration: 700, useNativeDriver: true }),
        Animated.timing(pulse, { toValue: 0.35, duration: 700, useNativeDriver: true }),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [pulse]);
  return pulse;
}

export default function App() {
  const [screen, setScreen] = useState<ScreenKey>("home");
  const [baseUrlInput, setBaseUrlInput] = useState(DEFAULT_BASE_URL);
  const [baseUrl, setBaseUrl] = useState(DEFAULT_BASE_URL);
  const [lowBandwidthMode, setLowBandwidthMode] = useState(false);
  const fade = useRef(new Animated.Value(1)).current;

  const statusState = usePollingJson<StatusPayload | null>(`${baseUrl}/api/status`, 5000, null);
  const latestDetectionState = usePollingJson<DetectionItem | { message: string } | null>(
    `${baseUrl}/api/detections/latest`,
    4000,
    null
  );
  const alertsState = usePollingJson<{ items: DetectionItem[] }>(`${baseUrl}/api/alerts`, 7000, { items: [] });
  const historyState = usePollingJson<{ items: SnapshotItem[] }>(
    `${baseUrl}/api/history/snapshots`,
    7000,
    { items: [] }
  );

  useEffect(() => {
    fade.setValue(0.6);
    Animated.timing(fade, { toValue: 1, duration: 220, useNativeDriver: true }).start();
  }, [fade, screen]);

  const latestDetection =
    latestDetectionState.data && "label" in latestDetectionState.data ? latestDetectionState.data : null;

  const onRefresh = () => {
    statusState.setLoading(true);
    latestDetectionState.setLoading(true);
    alertsState.setLoading(true);
    historyState.setLoading(true);
    setBaseUrl(baseUrlInput.trim());
  };

  return (
    <SafeAreaView style={styles.safeArea}>
      <StatusBar style="light" />
      <ScrollView
        contentContainerStyle={styles.scrollContent}
        refreshControl={<RefreshControl refreshing={false} onRefresh={onRefresh} tintColor={palette.cyan} />}
      >
        <HeaderPanel
          online={Boolean(statusState.data?.online)}
          lastFrameAt={statusState.data?.lastFrameAt ?? null}
          latestDetection={latestDetection}
          knownFacesCount={statusState.data?.knownFaces.length ?? 0}
          alertsCount={alertsState.data.items.length}
          baseUrl={baseUrl}
        />
        <GlassCard>
          <ScreenHeader title="Secure uplink" subtitle="Point the mobile console at your local backend node." />
          <TextInput
            autoCapitalize="none"
            autoCorrect={false}
            onChangeText={setBaseUrlInput}
            placeholder="http://192.168.1.100:8000"
            placeholderTextColor={palette.textMuted}
            style={styles.input}
            value={baseUrlInput}
          />
          <Pressable style={styles.primaryButton} onPress={() => setBaseUrl(baseUrlInput.trim())}>
            <Text style={styles.primaryButtonText}>Reconnect system</Text>
          </Pressable>
        </GlassCard>
        <View style={styles.tabs}>
          {[
            ["home", "Overview"],
            ["live", "Live Feed"],
            ["alerts", "Alerts"],
            ["history", "History"],
          ].map(([key, label]) => (
            <Pressable
              key={key}
              onPress={() => setScreen(key as ScreenKey)}
              style={[styles.tab, screen === key ? styles.tabActive : undefined]}
            >
              <Text style={[styles.tabText, screen === key ? styles.tabTextActive : undefined]}>{label}</Text>
            </Pressable>
          ))}
        </View>
        <Animated.View style={{ opacity: fade }}>
          {screen === "home" ? (
            <HomeScreen status={statusState.data} latestDetection={latestDetection} alertsCount={alertsState.data.items.length} />
          ) : null}
          {screen === "live" ? (
            <LiveFeedScreen
              baseUrl={baseUrl}
              online={Boolean(statusState.data?.online)}
              latestDetection={latestDetection}
              cameraSource={statusState.data?.cameraSource ?? 0}
              lowBandwidthMode={lowBandwidthMode}
              onToggleLowBandwidth={setLowBandwidthMode}
            />
          ) : null}
          {screen === "alerts" ? <AlertsScreen alerts={alertsState.data.items} baseUrl={baseUrl} loading={alertsState.loading} /> : null}
          {screen === "history" ? (
            <HistoryScreen items={historyState.data.items} baseUrl={baseUrl} latestDetection={latestDetection} />
          ) : null}
        </Animated.View>
        {statusState.error || latestDetectionState.error || alertsState.error || historyState.error ? (
          <GlassCard style={styles.errorCard}>
            <Text style={styles.errorTitle}>System fault</Text>
            <Text style={styles.errorText}>
              {statusState.error || latestDetectionState.error || alertsState.error || historyState.error}
            </Text>
          </GlassCard>
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}

function HeaderPanel(props: {
  online: boolean;
  lastFrameAt: number | null;
  latestDetection: DetectionItem | null;
  knownFacesCount: number;
  alertsCount: number;
  baseUrl: string;
}) {
  const pulse = usePulse();
  const faceUri = snapshotUri(props.baseUrl, props.latestDetection?.snapshot_path ?? null);
  return (
    <View style={styles.heroShell}>
      <Text style={styles.heroEyebrow}>AI SURVEILLANCE SYSTEM</Text>
      <View style={styles.heroTitleRow}>
        <Text style={styles.heroTitle}>Command Console</Text>
        <StatusBadge online={props.online} pulse={pulse} />
      </View>
      <Text style={styles.heroSubtitle}>
        Real-time monitoring, identity detection, alerting, and archival review from a single tactical interface.
      </Text>
      <View style={styles.heroStats}>
        <MetricCard label="Active cameras" value="1" accent={palette.cyan} />
        <MetricCard label="Detection rate" value={props.online ? "Realtime" : "Paused"} accent={palette.blue} />
        <MetricCard label="Alerts triggered" value={String(props.alertsCount)} accent={props.alertsCount ? palette.red : palette.cyan} />
      </View>
      <View style={styles.lastPersonRow}>
        <View style={styles.lastPersonMeta}>
          <Text style={styles.sectionOverline}>Last detected person</Text>
          <Text style={styles.lastPersonName}>{props.latestDetection?.label ?? "No subject"}</Text>
          <Text style={styles.lastPersonTime}>
            {props.latestDetection ? `Seen ${formatDate(props.latestDetection.timestamp)}` : `Last frame ${formatDate(props.lastFrameAt)}`}
          </Text>
          <Text style={styles.lastPersonTime}>Known faces enrolled: {props.knownFacesCount}</Text>
        </View>
        <View style={styles.facePreview}>
          {faceUri ? <Image source={{ uri: faceUri }} style={styles.facePreviewImage} /> : <Text style={styles.facePreviewText}>AI</Text>}
        </View>
      </View>
    </View>
  );
}

function HomeScreen(props: { status: StatusPayload | null; latestDetection: DetectionItem | null; alertsCount: number }) {
  return (
    <View style={styles.screenSection}>
      <ScreenHeader title="Overview" subtitle="System health, identity events, and sensor status." />
      <View style={styles.grid}>
        <StatPanel title="Node status" value={props.status?.online ? "ONLINE" : "OFFLINE"} detail={`Last frame: ${formatDate(props.status?.lastFrameAt)}`} />
        <StatPanel title="Known faces" value={String(props.status?.knownFaces.length ?? 0)} detail={(props.status?.knownFaces ?? []).join(", ") || "No enrolled identities"} />
        <StatPanel title="Last identity" value={props.latestDetection?.label ?? "Unknown"} detail={props.latestDetection ? `Confidence ${props.latestDetection.confidence || "--"}` : "Waiting for first event"} />
        <StatPanel title="Alert pressure" value={String(props.alertsCount)} detail="Critical unknown-person detections" />
      </View>
    </View>
  );
}

function LiveFeedScreen(props: {
  baseUrl: string;
  online: boolean;
  latestDetection: DetectionItem | null;
  cameraSource: number;
  lowBandwidthMode: boolean;
  onToggleLowBandwidth: (value: boolean) => void;
}) {
  const pulse = usePulse();
  const [streamNonce, setStreamNonce] = useState(0);
  const [paused, setPaused] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [streamError, setStreamError] = useState<string | null>(null);
  const [streamLoading, setStreamLoading] = useState(true);
  const reconnectRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const snapshotUrl = useSnapshotFrame(props.baseUrl, props.lowBandwidthMode && !paused);
  const streamUrl = useMemo(() => `${props.baseUrl}/api/live/stream?transport=mjpeg&nonce=${streamNonce}`, [props.baseUrl, streamNonce]);

  useEffect(() => () => {
    if (reconnectRef.current) {
      clearTimeout(reconnectRef.current);
    }
  }, []);

  const scheduleReconnect = () => {
    if (props.lowBandwidthMode || paused) {
      return;
    }
    if (reconnectRef.current) {
      clearTimeout(reconnectRef.current);
    }
    reconnectRef.current = setTimeout(() => setStreamNonce((value) => value + 1), 1400);
  };

  const subject = props.latestDetection?.label ?? "Scanning";

  return (
    <View style={styles.screenSection}>
      <ScreenHeader title="Live Feed" subtitle="True MJPEG stream with reconnect logic and bandwidth controls." />
      <GlassCard>
        <View style={styles.toggleRow}>
          <Text style={styles.toggleText}>Low bandwidth mode</Text>
          <Switch value={props.lowBandwidthMode} onValueChange={props.onToggleLowBandwidth} trackColor={{ false: "#253041", true: palette.blue }} thumbColor={props.lowBandwidthMode ? palette.cyan : "#D7E2F0"} />
        </View>
        <Text style={styles.panelCopy}>
          {props.lowBandwidthMode ? "Fallback to snapshot polling if the network is weak." : "Streaming via MJPEG WebView for continuous live playback."}
        </Text>
      </GlassCard>
      <View style={[styles.liveFrame, expanded ? styles.liveFrameExpanded : undefined]}>
        {props.lowBandwidthMode ? (
          <Image source={{ uri: snapshotUrl, cache: "reload" }} style={styles.liveMedia} resizeMode="cover" />
        ) : !paused ? (
          <WebView
            key={streamUrl}
            source={{ uri: streamUrl }}
            style={styles.liveMedia}
            originWhitelist={["*"]}
            startInLoadingState
            renderLoading={() => <View style={styles.centerFill}><ActivityIndicator color={palette.cyan} /><Text style={styles.panelCopy}>Synchronizing live stream...</Text></View>}
            onLoadStart={() => { setStreamError(null); setStreamLoading(true); }}
            onLoadEnd={() => setStreamLoading(false)}
            onError={(event) => { setStreamError(event.nativeEvent.description || "Camera offline"); setStreamLoading(false); scheduleReconnect(); }}
            onHttpError={(event) => { setStreamError(`Camera offline (${event.nativeEvent.statusCode})`); setStreamLoading(false); scheduleReconnect(); }}
            allowsInlineMediaPlayback
            bounces={false}
            cacheEnabled={false}
            incognito
            javaScriptEnabled
            mediaPlaybackRequiresUserAction={false}
            scalesPageToFit={false}
            scrollEnabled={false}
            setBuiltInZoomControls={false}
            showsHorizontalScrollIndicator={false}
            showsVerticalScrollIndicator={false}
            injectedJavaScript={"document.body.style.margin='0';document.body.style.overflow='hidden';true;"}
          />
        ) : (
          <View style={styles.centerFill}><Text style={styles.panelCopy}>Stream paused</Text></View>
        )}
        <View style={styles.liveTopOverlay}>
          <View>
            <Text style={styles.overlayTitle}>Camera Node {props.cameraSource}</Text>
            <Text style={styles.overlaySub}>Perimeter surveillance channel</Text>
          </View>
          <View style={styles.liveStatus}>
            <Animated.View style={[styles.liveDot, { opacity: pulse }]} />
            <Text style={styles.liveStatusText}>{props.online && !paused ? "LIVE" : paused ? "PAUSED" : "OFFLINE"}</Text>
          </View>
        </View>
        <View style={[styles.boundingBox, props.latestDetection && !props.latestDetection.is_known ? styles.boundingAlert : styles.boundingNormal]}>
          <Text style={styles.boundingText}>{subject}</Text>
        </View>
        <View style={styles.liveBottomOverlay}>
          <ControlButton label={paused ? "Resume" : "Pause"} onPress={() => setPaused((value) => !value)} />
          <ControlButton label="Refresh" onPress={() => setStreamNonce((value) => value + 1)} />
          <ControlButton label={expanded ? "Window" : "Fullscreen"} onPress={() => setExpanded((value) => !value)} />
        </View>
        {(streamError && !props.lowBandwidthMode) || !props.online ? (
          <View style={styles.streamOverlay}>
            <Text style={styles.errorTitle}>Camera offline</Text>
            <Text style={styles.errorText}>{streamError ?? "No frames received from the backend."}</Text>
          </View>
        ) : null}
        {streamLoading && !props.lowBandwidthMode ? <View style={styles.loadingBadge}><ActivityIndicator color={palette.cyan} /></View> : null}
      </View>
      <View style={styles.infoRow}>
        <InfoTile label="Subject" value={subject} />
        <InfoTile label="Transport" value={props.lowBandwidthMode ? "Snapshot" : "MJPEG"} />
        <InfoTile label="Link" value={props.online ? "Secure" : "Lost"} />
      </View>
    </View>
  );
}

function AlertsScreen(props: { alerts: DetectionItem[]; baseUrl: string; loading: boolean }) {
  return (
    <View style={styles.screenSection}>
      <ScreenHeader title="Alerts" subtitle="Critical unknown-person detections and recent escalations." />
      {props.loading ? <ActivityIndicator color={palette.cyan} /> : null}
      {props.alerts.map((item, index) => (
        <AlertCard key={`${item.timestamp}-${index}`} title="UNKNOWN PERSON DETECTED" detail={`Triggered ${formatDate(item.timestamp)}`} subdetail={`Label: ${item.label}`} imageUri={snapshotUri(props.baseUrl, item.snapshot_path)} />
      ))}
      {!props.loading && props.alerts.length === 0 ? <EmptyState text="No active alerts." /> : null}
    </View>
  );
}

function HistoryScreen(props: { items: SnapshotItem[]; baseUrl: string; latestDetection: DetectionItem | null }) {
  const grouped = useMemo(() => {
    const bucket = new Map<string, SnapshotItem[]>();
    props.items.forEach((item) => {
      const date = new Date(item.modifiedAt * 1000).toLocaleDateString();
      bucket.set(date, [...(bucket.get(date) ?? []), item]);
    });
    return Array.from(bucket.entries());
  }, [props.items]);
  return (
    <View style={styles.screenSection}>
      <ScreenHeader title="History" subtitle="Timeline archive of saved surveillance captures." />
      {grouped.map(([date, items]) => (
        <View key={date} style={styles.screenSection}>
          <Text style={styles.timelineDate}>{date}</Text>
          {items.map((item) => (
            <GlassCard key={item.filename}>
              <Text style={styles.sectionOverline}>{props.latestDetection?.label ?? "Identity log"}</Text>
              <Text style={styles.metricValue}>{formatDate(item.modifiedAt)}</Text>
              <Text style={styles.panelCopy}>{item.filename}</Text>
              <Image source={{ uri: snapshotUri(props.baseUrl, item.path) ?? undefined }} style={styles.timelineImage} />
            </GlassCard>
          ))}
        </View>
      ))}
      {props.items.length === 0 ? <EmptyState text="No archived snapshots yet." /> : null}
    </View>
  );
}

function GlassCard(props: { children: React.ReactNode; style?: object }) { return <View style={[styles.glassCard, props.style]}>{props.children}</View>; }
function ScreenHeader(props: { title: string; subtitle: string }) { return <View><Text style={styles.screenTitle}>{props.title}</Text><Text style={styles.screenSubtitle}>{props.subtitle}</Text></View>; }
function StatusBadge(props: { online: boolean; pulse: Animated.Value }) { return <View style={[styles.statusBadge, props.online ? styles.statusOnline : styles.statusOffline]}><Animated.View style={[styles.statusDot, { opacity: props.pulse, backgroundColor: props.online ? palette.green : palette.red }]} /><Text style={styles.statusText}>{props.online ? "ONLINE" : "OFFLINE"}</Text></View>; }
function MetricCard(props: { label: string; value: string; accent: string }) { return <View style={[styles.metricCard, { borderColor: `${props.accent}55` }]}><Text style={styles.metricLabel}>{props.label}</Text><Text style={[styles.metricValue, { color: props.accent }]}>{props.value}</Text></View>; }
function StatPanel(props: { title: string; value: string; detail: string }) { return <GlassCard style={styles.gridCard}><Text style={styles.sectionOverline}>{props.title}</Text><Text style={styles.largeValue}>{props.value}</Text><Text style={styles.panelCopy}>{props.detail}</Text></GlassCard>; }
function ControlButton(props: { label: string; onPress: () => void }) { return <Pressable style={styles.controlButton} onPress={props.onPress}><Text style={styles.controlButtonText}>{props.label}</Text></Pressable>; }
function InfoTile(props: { label: string; value: string }) { return <GlassCard style={styles.infoTile}><Text style={styles.metricLabel}>{props.label}</Text><Text style={styles.infoValue}>{props.value}</Text></GlassCard>; }
function AlertCard(props: { title: string; detail: string; subdetail: string; imageUri: string | null }) { return <View style={styles.alertCard}><Text style={styles.alertTitle}>{props.title}</Text><Text style={styles.alertDetail}>{props.detail}</Text><Text style={styles.alertDetail}>{props.subdetail}</Text>{props.imageUri ? <Image source={{ uri: props.imageUri }} style={styles.alertImage} /> : null}</View>; }
function EmptyState(props: { text: string }) { return <GlassCard><Text style={styles.panelCopy}>{props.text}</Text></GlassCard>; }

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: palette.bg },
  scrollContent: { padding: 16, paddingBottom: 32, gap: 16 },
  heroShell: { backgroundColor: palette.bgSecondary, borderColor: palette.border, borderRadius: 28, borderWidth: 1, padding: 20 },
  heroEyebrow: { color: palette.cyan, fontSize: 12, fontWeight: "700", letterSpacing: 2 },
  heroTitleRow: { alignItems: "center", flexDirection: "row", justifyContent: "space-between", marginTop: 10 },
  heroTitle: { color: palette.white, fontSize: 31, fontWeight: "800" },
  heroSubtitle: { color: palette.textMuted, fontSize: 14, lineHeight: 21, marginTop: 10 },
  statusBadge: { alignItems: "center", borderRadius: 999, flexDirection: "row", gap: 8, paddingHorizontal: 12, paddingVertical: 8 },
  statusOnline: { backgroundColor: "rgba(44, 230, 125, 0.12)", borderColor: "rgba(44, 230, 125, 0.25)", borderWidth: 1 },
  statusOffline: { backgroundColor: "rgba(255, 59, 48, 0.12)", borderColor: "rgba(255, 59, 48, 0.25)", borderWidth: 1 },
  statusDot: { borderRadius: 99, height: 8, width: 8 },
  statusText: { color: palette.white, fontSize: 12, fontWeight: "800", letterSpacing: 1.4 },
  heroStats: { flexDirection: "row", gap: 10, marginTop: 18 },
  metricCard: { backgroundColor: palette.glass, borderRadius: 18, borderWidth: 1, flex: 1, padding: 12 },
  metricLabel: { color: palette.textMuted, fontSize: 11, fontWeight: "700", textTransform: "uppercase" },
  metricValue: { fontSize: 18, fontWeight: "800", marginTop: 8 },
  lastPersonRow: { alignItems: "center", flexDirection: "row", gap: 16, marginTop: 18 },
  lastPersonMeta: { flex: 1 },
  sectionOverline: { color: palette.cyan, fontSize: 11, fontWeight: "700", letterSpacing: 1.4, textTransform: "uppercase" },
  lastPersonName: { color: palette.white, fontSize: 24, fontWeight: "800", marginTop: 8 },
  lastPersonTime: { color: palette.textMuted, fontSize: 13, marginTop: 5 },
  facePreview: { alignItems: "center", borderColor: palette.border, borderRadius: 22, borderWidth: 1, height: 96, justifyContent: "center", overflow: "hidden", width: 86 },
  facePreviewImage: { height: "100%", width: "100%" },
  facePreviewText: { color: palette.cyan, fontSize: 24, fontWeight: "800" },
  glassCard: { backgroundColor: palette.panel, borderColor: palette.border, borderRadius: 24, borderWidth: 1, padding: 16, gap: 12 },
  input: { backgroundColor: "rgba(255,255,255,0.03)", borderColor: palette.border, borderRadius: 18, borderWidth: 1, color: palette.white, fontSize: 15, paddingHorizontal: 14, paddingVertical: 13 },
  primaryButton: { alignItems: "center", backgroundColor: palette.blue, borderRadius: 18, paddingVertical: 14 },
  primaryButtonText: { color: palette.white, fontSize: 15, fontWeight: "800" },
  tabs: { flexDirection: "row", gap: 8 },
  tab: { backgroundColor: palette.bgSecondary, borderColor: "rgba(255,255,255,0.06)", borderRadius: 999, borderWidth: 1, paddingHorizontal: 15, paddingVertical: 11 },
  tabActive: { borderColor: palette.cyan },
  tabText: { color: palette.textMuted, fontSize: 13, fontWeight: "700" },
  tabTextActive: { color: palette.cyan },
  screenSection: { gap: 12 },
  screenTitle: { color: palette.white, fontSize: 24, fontWeight: "800" },
  screenSubtitle: { color: palette.textMuted, fontSize: 14, lineHeight: 20 },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: 12 },
  gridCard: { minWidth: "47%", width: "47%" },
  largeValue: { color: palette.white, fontSize: 28, fontWeight: "800", marginTop: 10 },
  panelCopy: { color: palette.textMuted, fontSize: 13, lineHeight: 19 },
  toggleRow: { alignItems: "center", flexDirection: "row", justifyContent: "space-between" },
  toggleText: { color: palette.white, fontSize: 15, fontWeight: "700" },
  liveFrame: { aspectRatio: 3 / 4, backgroundColor: "#05080C", borderColor: palette.border, borderRadius: 28, borderWidth: 1, overflow: "hidden", position: "relative" },
  liveFrameExpanded: { aspectRatio: 9 / 16 },
  liveMedia: { backgroundColor: "#05080C", flex: 1 },
  liveTopOverlay: { alignItems: "center", backgroundColor: "rgba(5,8,12,0.5)", flexDirection: "row", justifyContent: "space-between", left: 0, padding: 16, position: "absolute", right: 0, top: 0 },
  overlayTitle: { color: palette.white, fontSize: 16, fontWeight: "800" },
  overlaySub: { color: palette.textMuted, fontSize: 12, marginTop: 3 },
  liveStatus: { alignItems: "center", flexDirection: "row", gap: 8 },
  liveDot: { backgroundColor: palette.red, borderRadius: 99, height: 10, width: 10 },
  liveStatusText: { color: palette.white, fontSize: 12, fontWeight: "800", letterSpacing: 1.3 },
  boundingBox: { borderRadius: 10, borderWidth: 2, left: "16%", minWidth: 110, paddingHorizontal: 10, paddingVertical: 8, position: "absolute", top: "32%" },
  boundingNormal: { borderColor: palette.cyan },
  boundingAlert: { borderColor: palette.red },
  boundingText: { color: palette.white, fontSize: 12, fontWeight: "800" },
  liveBottomOverlay: { bottom: 0, flexDirection: "row", gap: 8, left: 0, padding: 16, position: "absolute", right: 0 },
  controlButton: { backgroundColor: "rgba(11, 15, 20, 0.68)", borderColor: palette.border, borderRadius: 16, borderWidth: 1, paddingHorizontal: 14, paddingVertical: 10 },
  controlButtonText: { color: palette.cyan, fontSize: 13, fontWeight: "800" },
  streamOverlay: { alignItems: "center", backgroundColor: "rgba(10, 14, 18, 0.82)", bottom: 0, justifyContent: "center", left: 0, padding: 18, position: "absolute", right: 0, top: 0 },
  loadingBadge: { alignItems: "center", bottom: 74, left: 0, position: "absolute", right: 0 },
  centerFill: { alignItems: "center", flex: 1, justifyContent: "center", gap: 10 },
  infoRow: { flexDirection: "row", gap: 10 },
  infoTile: { flex: 1 },
  infoValue: { color: palette.white, fontSize: 16, fontWeight: "800", marginTop: 8 },
  alertCard: { backgroundColor: "rgba(255, 59, 48, 0.07)", borderColor: palette.borderAlert, borderRadius: 24, borderWidth: 1, padding: 16 },
  alertTitle: { color: palette.red, fontSize: 15, fontWeight: "800" },
  alertDetail: { color: palette.white, fontSize: 13, lineHeight: 19, marginTop: 8 },
  alertImage: { borderRadius: 18, height: 180, marginTop: 12, width: "100%" },
  timelineDate: { color: palette.cyan, fontSize: 13, fontWeight: "800", letterSpacing: 1.2, textTransform: "uppercase" },
  timelineImage: { borderRadius: 18, height: 180, marginTop: 8, width: "100%" },
  errorCard: { borderColor: palette.borderAlert },
  errorTitle: { color: palette.red, fontSize: 15, fontWeight: "800" },
  errorText: { color: palette.textMuted, fontSize: 14, lineHeight: 20 },
});
