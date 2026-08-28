import type { EventSource, EventType, ZoneState } from "../../shared/const";

export const STATE_LABELS: Record<ZoneState, string> = {
  unknown: "غير معروف",
  clear: "لا مؤشرات",
  possible_activity: "حركة محتملة",
  needs_check: "يحتاج تفتيشًا",
  offline: "غير متصل",
};

export const STATE_DESCRIPTIONS: Record<ZoneState, string> = {
  unknown: "لم تصل أي قراءة من هذه المنطقة بعد",
  clear: "قراءات سليمة بدرجات حركة ووجود منخفضة",
  possible_activity: "تغيّر متوسط أو متكرر في الإشارة — مؤشر غير مؤكد",
  needs_check: "مؤشر محتمل يحتاج إلى تحقق ميداني — ليس تأكيدًا لوجود شخص",
  offline: "انقطعت القراءات عن هذه المنطقة بعد اتصال سابق",
};

export const SOURCE_LABELS: Record<EventSource, string> = {
  simulation: "محاكاة",
  gateway: "بوابة",
  manual: "يدوي",
  system: "النظام",
};

export const EVENT_TYPE_LABELS: Record<EventType, string> = {
  building_created: "إنشاء مبنى",
  zone_created: "إنشاء منطقة",
  sensor_created: "إضافة جهاز",
  reading_received: "قراءة مستلمة",
  reading_rejected: "قراءة مرفوضة",
  state_changed: "تغيّر حالة",
  sensor_offline: "انقطاع جهاز",
  incident_opened: "فتح حادث",
  incident_updated: "تحديث حادث",
  incident_acknowledged: "تأكيد حادث",
};

export const SIM_EVENT_LABELS = {
  no_activity: "لا نشاط",
  activity_detected: "حركة مكتشفة",
  possible_presence: "وجود محتمل",
  sensor_offline: "فصل الجهاز",
} as const;

const timeFmt = new Intl.DateTimeFormat("ar", {
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  numberingSystem: "latn",
});
const dateTimeFmt = new Intl.DateTimeFormat("ar", {
  day: "numeric",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
  numberingSystem: "latn",
});

export function formatTime(ms: number | null | undefined): string {
  if (!ms) return "—";
  return timeFmt.format(new Date(ms));
}

export function formatDateTime(ms: number | null | undefined): string {
  if (!ms) return "—";
  return dateTimeFmt.format(new Date(ms));
}

export function formatRelative(ms: number | null | undefined, now = Date.now()): string {
  if (!ms) return "—";
  const diff = Math.max(0, now - ms);
  if (diff < 10_000) return "الآن";
  if (diff < 60_000) return `قبل ${Math.floor(diff / 1000)} ث`;
  if (diff < 3_600_000) return `قبل ${Math.floor(diff / 60_000)} د`;
  if (diff < 86_400_000) return `قبل ${Math.floor(diff / 3_600_000)} س`;
  return formatDateTime(ms);
}

export function formatConfidence(value: number | null | undefined): string {
  if (value == null) return "—";
  return `${Math.round(value * 100)}٪`;
}

interface EventDescriptionArgs {
  eventType: string;
  payloadJson: string | null;
  zoneName?: string;
  sensorName?: string;
}

/** يحوّل سطر سجل الأحداث إلى جملة عربية مفهومة */
export function describeEvent(e: EventDescriptionArgs): string {
  let payload: Record<string, unknown> = {};
  try {
    payload = e.payloadJson ? JSON.parse(e.payloadJson) : {};
  } catch {
    /* تجاهل */
  }
  const zone = e.zoneName ? `«${e.zoneName}»` : "منطقة";
  const sensor = e.sensorName ? `«${e.sensorName}»` : "جهاز";

  switch (e.eventType) {
    case "building_created":
      return payload.scenario
        ? "أُنشئ مبنى تجريبي لسيناريو المحاكاة"
        : `أُنشئ المبنى${payload.name ? ` «${payload.name}»` : ""}`;
    case "zone_created":
      return `أُضيفت المنطقة ${zone}`;
    case "sensor_created":
      return `أُضيف الجهاز ${sensor} إلى ${zone}`;
    case "reading_received": {
      const m = typeof payload.motionScore === "number" ? payload.motionScore : null;
      const p = typeof payload.presenceScore === "number" ? payload.presenceScore : null;
      const scores =
        m != null && p != null
          ? ` (حركة ${Math.round(m * 100)}٪ · وجود ${Math.round(p * 100)}٪)`
          : "";
      return `قراءة من ${sensor} في ${zone}${scores}`;
    }
    case "reading_rejected": {
      const reasons: Record<string, string> = {
        invalid_payload: "بيانات خارج النطاق أو ناقصة",
        invalid_device_key: "مفتاح جهاز غير صحيح",
        replay_detected: "تسلسل قديم (إعادة إرسال)",
        clock_skew: "وقت غير منطقي",
        sensor_disabled: "الجهاز معطّل",
      };
      const reason = reasons[String(payload.reason)] ?? String(payload.reason ?? "");
      return `رُفضت قراءة من ${sensor}: ${reason}`;
    }
    case "state_changed": {
      const from = STATE_LABELS[payload.from as ZoneState] ?? payload.from;
      const to = STATE_LABELS[payload.to as ZoneState] ?? payload.to;
      const repeat = payload.escalatedByRepeat ? " (تصعيد بالتكرار)" : "";
      const timeout = payload.reason === "timeout" ? " لتجاوز مهلة الاتصال" : "";
      return `تغيّرت حالة ${zone} من «${from}» إلى «${to}»${repeat}${timeout}`;
    }
    case "sensor_offline":
      return payload.reason === "timeout"
        ? `انقطع الجهاز ${sensor} (تجاوز مهلة الاتصال)`
        : `فُصل الجهاز ${sensor} عبر المحاكاة`;
    case "incident_opened":
      return `فُتح حادث «مؤشر محتمل» في ${zone} — يحتاج تحققًا ميدانيًا`;
    case "incident_updated":
      return `تحديث حادث ${zone}: تكرار المؤشر`;
    case "incident_acknowledged":
      return `أُكّد استلام حادث ${zone}`;
    default:
      return e.eventType;
  }
}
