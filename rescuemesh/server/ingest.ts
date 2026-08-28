import { z } from "zod";
import { eq } from "drizzle-orm";
import type { DB } from "./db";
import { schema } from "./db";
import { sha256Hex } from "./auth";
import { ENGINE } from "../shared/const";
import { applyReading, logEvent, type ApplyReadingResult } from "./engine";

const { sensors, zones } = schema;

/**
 * عقد payload القادم من بوابة محلية أو جهاز.
 * أي قيمة خارج النطاق تُرفض ولا تغيّر حالة أي منطقة.
 */
export const readingPayloadSchema = z.object({
  sensorId: z.string().min(1).max(64),
  observedAt: z
    .string()
    .refine((s) => !Number.isNaN(Date.parse(s)), { message: "observedAt_invalid" }),
  signalQuality: z.number().min(0).max(1),
  motionScore: z.number().min(0).max(1),
  presenceScore: z.number().min(0).max(1),
  mode: z.enum(["simulation", "live"]).default("live"),
  sequence: z.number().int().nonnegative().optional(),
  metadata: z.record(z.string(), z.unknown()).optional(),
});

export type ReadingPayload = z.infer<typeof readingPayloadSchema>;

export type IngestOutcome =
  | { ok: true; result: ApplyReadingResult; sensorId: string; zoneId: number }
  | { ok: false; reason: IngestRejectReason };

export type IngestRejectReason =
  | "invalid_payload"
  | "unknown_sensor"
  | "sensor_disabled"
  | "invalid_device_key"
  | "clock_skew"
  | "replay_detected";

/**
 * مسار الاستقبال الفعلي: يتحقق من الجهاز والمفتاح والتسلسل والوقت،
 * يسجل سبب الرفض في سجل الأحداث دون كشف أي أسرار، ثم يطبق القراءة.
 */
export function ingestReading(
  db: DB,
  rawPayload: unknown,
  deviceKey: string | undefined,
  now = Date.now(),
): IngestOutcome {
  const parsed = readingPayloadSchema.safeParse(rawPayload);

  if (!parsed.success) {
    // إن استطعنا معرفة الجهاز من payload الناقص نسجل الرفض في سجل مبناه
    const maybeId =
      typeof rawPayload === "object" && rawPayload !== null
        ? (rawPayload as Record<string, unknown>).sensorId
        : undefined;
    if (typeof maybeId === "string") {
      const sensor = db.select().from(sensors).where(eq(sensors.id, maybeId)).get();
      if (sensor) {
        logEvent(db, {
          buildingId: sensor.buildingId,
          zoneId: sensor.zoneId,
          sensorId: sensor.id,
          eventType: "reading_rejected",
          payload: { reason: "invalid_payload", issues: parsed.error.issues.length },
          source: "gateway",
          now,
        });
      }
    }
    return { ok: false, reason: "invalid_payload" };
  }

  const payload = parsed.data;
  const sensor = db.select().from(sensors).where(eq(sensors.id, payload.sensorId)).get();
  if (!sensor) {
    console.warn(`[rescuemesh] قراءة مرفوضة: جهاز غير معروف (${payload.sensorId})`);
    return { ok: false, reason: "unknown_sensor" };
  }

  const reject = (reason: IngestRejectReason, extra?: Record<string, unknown>) => {
    logEvent(db, {
      buildingId: sensor.buildingId,
      zoneId: sensor.zoneId,
      sensorId: sensor.id,
      eventType: "reading_rejected",
      payload: { reason, ...extra },
      source: "gateway",
      now,
    });
    return { ok: false as const, reason };
  };

  if (sensor.status === "disabled") {
    return reject("sensor_disabled");
  }

  if (!deviceKey || sha256Hex(deviceKey) !== sensor.deviceKeyHash) {
    return reject("invalid_device_key");
  }

  const observedAt = Date.parse(payload.observedAt);
  if (observedAt > now + ENGINE.maxClockSkewMs) {
    return reject("clock_skew", { observedAt });
  }

  if (
    payload.sequence != null &&
    sensor.lastSequence != null &&
    payload.sequence <= sensor.lastSequence
  ) {
    return reject("replay_detected", { sequence: payload.sequence });
  }

  const zone = db.select().from(zones).where(eq(zones.id, sensor.zoneId)).get();
  if (!zone) {
    return reject("unknown_sensor");
  }

  const result = applyReading(db, {
    zone,
    sensor,
    reading: {
      observedAt,
      signalQuality: payload.signalQuality,
      motionScore: payload.motionScore,
      presenceScore: payload.presenceScore,
      sequence: payload.sequence ?? null,
      metadata: payload.metadata ?? null,
    },
    mode: payload.mode,
    source: "gateway",
    now,
  });

  return { ok: true, result, sensorId: sensor.id, zoneId: zone.id };
}
