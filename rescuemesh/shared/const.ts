/**
 * ثوابت مشتركة بين الخادم والواجهة.
 * كل القيم هنا جزء من عقد الـ API، وأي تعديل عليها يجب أن ينعكس في الاختبارات.
 */

export const ZONE_STATES = [
  "unknown",
  "clear",
  "possible_activity",
  "needs_check",
  "offline",
] as const;
export type ZoneState = (typeof ZONE_STATES)[number];

export const EVENT_SOURCES = ["simulation", "gateway", "manual", "system"] as const;
export type EventSource = (typeof EVENT_SOURCES)[number];

export const READING_MODES = ["simulation", "live"] as const;
export type ReadingMode = (typeof READING_MODES)[number];

export const SENSOR_SOURCE_TYPES = ["simulated", "gateway"] as const;
export type SensorSourceType = (typeof SENSOR_SOURCE_TYPES)[number];

export const SENSOR_STATUSES = ["active", "offline", "disabled"] as const;
export type SensorStatus = (typeof SENSOR_STATUSES)[number];

export const INCIDENT_STATUSES = ["open", "acknowledged"] as const;
export type IncidentStatus = (typeof INCIDENT_STATUSES)[number];

export const INCIDENT_SEVERITIES = ["medium", "high"] as const;
export type IncidentSeverity = (typeof INCIDENT_SEVERITIES)[number];

export const USER_ROLES = ["admin", "commander"] as const;
export type UserRole = (typeof USER_ROLES)[number];

export const EVENT_TYPES = [
  "building_created",
  "zone_created",
  "sensor_created",
  "reading_received",
  "reading_rejected",
  "state_changed",
  "sensor_offline",
  "incident_opened",
  "incident_updated",
  "incident_acknowledged",
] as const;
export type EventType = (typeof EVENT_TYPES)[number];

/** أحداث المحاكاة المتاحة من الواجهة */
export const SIMULATION_EVENT_TYPES = [
  "no_activity",
  "activity_detected",
  "possible_presence",
  "sensor_offline",
] as const;
export type SimulationEventType = (typeof SIMULATION_EVENT_TYPES)[number];

/**
 * عتبات محرك القواعد الحتمي (النسخة الأولى).
 * هذه قواعد قابلة للاستبدال لاحقًا بنموذج إشارة موثق — وليست ادعاء دقة ميدانية.
 */
export const ENGINE = {
  /** جودة إشارة أقل من هذا الحد = قراءة منخفضة الجودة لا تُغيّر الحالة */
  minValidQuality: 0.3,
  /** حدود حالة clear */
  clearMotionMax: 0.25,
  clearPresenceMax: 0.25,
  /** حدود حالة needs_check المباشرة */
  needsCheckMotionMin: 0.6,
  needsCheckPresenceMin: 0.65,
  needsCheckMinQuality: 0.5,
  /** عدد قراءات possible_activity المتتالية التي تُصعّد إلى needs_check */
  repeatEscalationCount: 3,
  /** مهلة اعتبار الجهاز/المنطقة offline بالمللي ثانية (قابلة للتهيئة عبر البيئة) */
  offlineTimeoutMs: 120_000,
  /** أقصى انحراف مسموح لوقت observedAt في المستقبل */
  maxClockSkewMs: 2 * 60_000,
  /** حد الثقة الذي يرفع خطورة الحادث إلى high */
  highSeverityConfidence: 0.75,
} as const;

/** القيم الاصطناعية لكل حدث محاكاة — موثقة وثابتة لأغراض الاختبار */
export const SIMULATION_PROFILES: Record<
  Exclude<SimulationEventType, "sensor_offline">,
  { signalQuality: number; motionScore: number; presenceScore: number }
> = {
  no_activity: { signalQuality: 0.9, motionScore: 0.05, presenceScore: 0.05 },
  activity_detected: { signalQuality: 0.85, motionScore: 0.45, presenceScore: 0.35 },
  possible_presence: { signalQuality: 0.8, motionScore: 0.7, presenceScore: 0.75 },
};
