export type Subject = {
  label: string;
  isKnown: boolean;
  confidence?: string;
};

export type StatusPayload = {
  online: boolean;
  feedActive: boolean;
  monitoringEnabled: boolean;
  systemState: string;
  lastFrameAt: number | null;
  knownFaces: string[];
  cameraSource: number;
  streamMode: string;
  activeSubjects: Subject[];
  reconnectAttempts: number;
  resolution: {
    width: number;
    height: number;
  };
};

export type ActivityBox = {
  label: string;
  kind: "motion" | "face";
  isKnown?: boolean;
  confidence?: string;
  box: {
    top: number;
    right: number;
    bottom: number;
    left: number;
  };
};

export type ActivityPayload = {
  state: string;
  motionActive: boolean;
  motionScore: number;
  detectedSubjects: Subject[];
  motionBoxes: ActivityBox[];
  faceBoxes: ActivityBox[];
  updatedAt: number | null;
};

export type DetectionPayload = {
  timestamp: number;
  label: string;
  is_known: boolean;
  confidence: string;
  snapshot_path: string | null;
  location?: {
    top: number;
    right: number;
    bottom: number;
    left: number;
  };
};

export type EventItem = {
  id: string;
  timestamp: number;
  type: string;
  status: string;
  severity: "info" | "medium" | "high" | "critical";
  title: string;
  description: string;
  snapshotPath: string | null;
  metadata: Record<string, unknown>;
};

export type SnapshotItem = {
  filename: string;
  path: string;
  modifiedAt: number;
  size: number;
  event?: EventItem;
};

export type DashboardPayload = {
  status: StatusPayload;
  activity: ActivityPayload;
  latestDetection: DetectionPayload | null;
  events: EventItem[];
  snapshots: SnapshotItem[];
  alerts: EventItem[];
  metrics: {
    eventsToday: number;
    snapshotsSaved: number;
    activeAlerts: number;
  };
};
