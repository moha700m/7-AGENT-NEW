import { and, eq, inArray, lt, isNotNull, ne } from "drizzle-orm";
import type { DB } from "./db";
import { schema } from "./db";
import {
  ENGINE,
  type EventSource,
  type EventType,
  type ReadingMode,
  type ZoneState,
} from "../shared/const";
import type { Sensor, Zone } from "../drizzle/schema";

const { zones, sensors, sensorReadings, incidents, eventLog } = schema;

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export type Classification =
  | { kind: "low_quality" }
  | {
      kind: "state";
      state: Extract<ZoneState, "clear" | "possible_activity" | "needs_check">;
      confidence: number;
      /** قيمة possibleStreak الجديدة للمنطقة */
      streak: number;
      escalatedByRepeat?: boolean;
    };

/**
 * محرك القواعد الحتمي — النسخة الأولى.
 * قواعد بسيطة قابلة للاختبار، مصممة لتُستبدل لاحقًا بخوارزمية إشارة موثقة
 * بعد جمع بيانات حقيقية. لا تدّعي هذه القواعد أي دقة ميدانية.
 */
export function classifyReading(
  reading: { signalQuality: number; motionScore: number; presenceScore: number },
  possibleStreak: number,
): Classification {
  const { signalQuality: q, motionScore: m, presenceScore: p } = reading;

  if (q < ENGINE.minValidQuality) {
    return { kind: "low_quality" };
  }

  if (m <= ENGINE.clearMotionMax && p <= ENGINE.clearPresenceMax) {
    return {
      kind: "state",
      state: "clear",
      confidence: round2(q * (1 - Math.max(m, p))),
      streak: 0,
    };
  }

  const strongSignal =
    (m >= ENGINE.needsCheckMotionMin || p >= ENGINE.needsCheckPresenceMin) &&
    q >= ENGINE.needsCheckMinQuality;
  if (strongSignal) {
    return {
      kind: "state",
      state: "needs_check",
      confidence: round2(q * Math.max(m, p)),
      streak: 0,
    };
  }

  const newStreak = possibleStreak + 1;
  if (newStreak >= ENGINE.repeatEscalationCount) {
    return {
      kind: "state",
      state: "needs_check",
      confidence: round2(q * Math.max(m, p, 0.6)),
      streak: 0,
      escalatedByRepeat: true,
    };
  }

  return {
    kind: "state",
    state: "possible_activity",
    confidence: round2(q * Math.max(m, p)),
    streak: newStreak,
  };
}

export interface LogEventArgs {
  buildingId: number;
  zoneId?: number | null;
  sensorId?: string | null;
  eventType: EventType;
  payload?: Record<string, unknown>;
  source: EventSource;
  createdBy?: number | null;
  now: number;
}

export function logEvent(db: DB, args: LogEventArgs): void {
  db.insert(eventLog)
    .values({
      buildingId: args.buildingId,
      zoneId: args.zoneId ?? null,
      sensorId: args.sensorId ?? null,
      eventType: args.eventType,
      payloadJson: args.payload ? JSON.stringify(args.payload) : null,
      source: args.source,
      createdAt: args.now,
      createdBy: args.createdBy ?? null,
    })
    .run();
}

function incidentSeverity(confidence: number): "medium" | "high" {
  return confidence >= ENGINE.highSeverityConfidence ? "high" : "medium";
}

/**
 * يفتح حادثًا جديدًا للمنطقة أو يحدّث الحادث المفتوح نفسه —
 * لا يُنشأ حادث مكرر لكل قراءة needs_check.
 */
export function upsertIncident(
  db: DB,
  args: {
    buildingId: number;
    zoneId: number;
    confidence: number;
    source: EventSource;
    createdBy?: number | null;
    now: number;
  },
): { incidentId: number; created: boolean } {
  const existing = db
    .select()
    .from(incidents)
    .where(
      and(
        eq(incidents.zoneId, args.zoneId),
        eq(incidents.type, "possible_presence"),
        inArray(incidents.status, ["open", "acknowledged"]),
      ),
    )
    .limit(1)
    .all()[0];

  if (existing) {
    const confidence = Math.max(existing.confidence, args.confidence);
    db.update(incidents)
      .set({
        lastDetectedAt: args.now,
        confidence,
        severity: incidentSeverity(confidence),
      })
      .where(eq(incidents.id, existing.id))
      .run();
    logEvent(db, {
      buildingId: args.buildingId,
      zoneId: args.zoneId,
      eventType: "incident_updated",
      payload: { incidentId: existing.id, confidence },
      source: args.source,
      createdBy: args.createdBy,
      now: args.now,
    });
    return { incidentId: existing.id, created: false };
  }

  const inserted = db
    .insert(incidents)
    .values({
      buildingId: args.buildingId,
      zoneId: args.zoneId,
      type: "possible_presence",
      severity: incidentSeverity(args.confidence),
      status: "open",
      confidence: args.confidence,
      firstDetectedAt: args.now,
      lastDetectedAt: args.now,
    })
    .run();
  const incidentId = Number(inserted.lastInsertRowid);
  logEvent(db, {
    buildingId: args.buildingId,
    zoneId: args.zoneId,
    eventType: "incident_opened",
    payload: { incidentId, confidence: args.confidence },
    source: args.source,
    createdBy: args.createdBy,
    now: args.now,
  });
  return { incidentId, created: true };
}

export interface ApplyReadingArgs {
  zone: Zone;
  sensor: Sensor;
  reading: {
    observedAt: number;
    signalQuality: number;
    motionScore: number;
    presenceScore: number;
    sequence?: number | null;
    metadata?: Record<string, unknown> | null;
  };
  mode: ReadingMode;
  source: EventSource;
  createdBy?: number | null;
  now: number;
}

export interface ApplyReadingResult {
  readingId: number;
  previousState: ZoneState;
  newState: ZoneState;
  stateChanged: boolean;
  lowQuality: boolean;
  confidence: number;
  incidentId?: number;
}

/**
 * يحفظ القراءة، يحدّث الجهاز، يصنّف الحالة، يسجل الانتقال ويدير الحوادث —
 * كل ذلك في معاملة واحدة. الواجهة لا تعدّل الحالة مباشرة أبدًا.
 */
export function applyReading(db: DB, args: ApplyReadingArgs): ApplyReadingResult {
  const { zone, sensor, reading, mode, source, createdBy, now } = args;

  return db.transaction((tx) => {
    const insertedReading = tx
      .insert(sensorReadings)
      .values({
        sensorId: sensor.id,
        zoneId: zone.id,
        receivedAt: now,
        observedAt: reading.observedAt,
        signalQuality: reading.signalQuality,
        motionScore: reading.motionScore,
        presenceScore: reading.presenceScore,
        rawMetadataJson: reading.metadata ? JSON.stringify(reading.metadata) : null,
        mode,
        sequence: reading.sequence ?? null,
      })
      .run();
    const readingId = Number(insertedReading.lastInsertRowid);

    tx.update(sensors)
      .set({
        lastSeenAt: now,
        status: "active",
        updatedAt: now,
        ...(reading.sequence != null ? { lastSequence: reading.sequence } : {}),
      })
      .where(eq(sensors.id, sensor.id))
      .run();

    logEvent(tx as unknown as DB, {
      buildingId: zone.buildingId,
      zoneId: zone.id,
      sensorId: sensor.id,
      eventType: "reading_received",
      payload: {
        readingId,
        signalQuality: reading.signalQuality,
        motionScore: reading.motionScore,
        presenceScore: reading.presenceScore,
        mode,
      },
      source,
      createdBy,
      now,
    });

    const classification = classifyReading(reading, zone.possibleStreak);

    if (classification.kind === "low_quality") {
      tx.update(zones)
        .set({ lastReadingAt: now, updatedAt: now })
        .where(eq(zones.id, zone.id))
        .run();
      return {
        readingId,
        previousState: zone.currentState,
        newState: zone.currentState,
        stateChanged: false,
        lowQuality: true,
        confidence: zone.stateConfidence,
      };
    }

    let targetState: ZoneState = classification.state;

    // حالة needs_check لا تنخفض تلقائيًا إلى possible_activity؛
    // تنخفض فقط عند قراءة clear سليمة أو انقطاع الاتصال أو إجراء يدوي.
    const sticky =
      zone.currentState === "needs_check" && targetState === "possible_activity";
    if (sticky) targetState = "needs_check";

    const stateChanged = targetState !== zone.currentState;
    const confidence = classification.confidence;

    tx.update(zones)
      .set({
        currentState: targetState,
        stateConfidence: sticky ? zone.stateConfidence : confidence,
        stateSource: source,
        possibleStreak: classification.streak,
        lastReadingAt: now,
        updatedAt: now,
        ...(stateChanged ? { stateChangedAt: now } : {}),
      })
      .where(eq(zones.id, zone.id))
      .run();

    if (stateChanged) {
      logEvent(tx as unknown as DB, {
        buildingId: zone.buildingId,
        zoneId: zone.id,
        sensorId: sensor.id,
        eventType: "state_changed",
        payload: {
          from: zone.currentState,
          to: targetState,
          confidence,
          escalatedByRepeat: classification.escalatedByRepeat ?? false,
        },
        source,
        createdBy,
        now,
      });
    }

    let incidentId: number | undefined;
    if (classification.state === "needs_check") {
      const result = upsertIncident(tx as unknown as DB, {
        buildingId: zone.buildingId,
        zoneId: zone.id,
        confidence,
        source,
        createdBy,
        now,
      });
      incidentId = result.incidentId;
    }

    return {
      readingId,
      previousState: zone.currentState,
      newState: targetState,
      stateChanged,
      lowQuality: false,
      confidence: sticky ? zone.stateConfidence : confidence,
      incidentId,
    };
  });
}

export function offlineTimeoutMs(): number {
  const fromEnv = Number(process.env.OFFLINE_TIMEOUT_MS);
  return Number.isFinite(fromEnv) && fromEnv > 0 ? fromEnv : ENGINE.offlineTimeoutMs;
}

/**
 * يحوّل الأجهزة والمناطق التي تجاوزت مهلة الاتصال إلى offline.
 * المناطق التي لم تصلها أي قراءة تبقى unknown — فـ offline يعني فقدان اتصال سابق.
 */
export function sweepOffline(
  db: DB,
  buildingId: number,
  now: number,
  timeoutMs = offlineTimeoutMs(),
): { sensorsMarked: number; zonesMarked: number } {
  const cutoff = now - timeoutMs;

  const overdueSensors = db
    .select()
    .from(sensors)
    .where(
      and(
        eq(sensors.buildingId, buildingId),
        eq(sensors.status, "active"),
        isNotNull(sensors.lastSeenAt),
        lt(sensors.lastSeenAt, cutoff),
      ),
    )
    .all();

  for (const sensor of overdueSensors) {
    db.update(sensors)
      .set({ status: "offline", updatedAt: now })
      .where(eq(sensors.id, sensor.id))
      .run();
    logEvent(db, {
      buildingId,
      zoneId: sensor.zoneId,
      sensorId: sensor.id,
      eventType: "sensor_offline",
      payload: { reason: "timeout", lastSeenAt: sensor.lastSeenAt },
      source: "system",
      now,
    });
  }

  const overdueZones = db
    .select()
    .from(zones)
    .where(
      and(
        eq(zones.buildingId, buildingId),
        ne(zones.currentState, "offline"),
        isNotNull(zones.lastReadingAt),
        lt(zones.lastReadingAt, cutoff),
      ),
    )
    .all();

  for (const zone of overdueZones) {
    db.update(zones)
      .set({
        currentState: "offline",
        stateConfidence: 0,
        stateSource: "system",
        stateChangedAt: now,
        possibleStreak: 0,
        updatedAt: now,
      })
      .where(eq(zones.id, zone.id))
      .run();
    logEvent(db, {
      buildingId,
      zoneId: zone.id,
      eventType: "state_changed",
      payload: { from: zone.currentState, to: "offline", reason: "timeout" },
      source: "system",
      now,
    });
  }

  return { sensorsMarked: overdueSensors.length, zonesMarked: overdueZones.length };
}

/**
 * فصل جهاز عبر المحاكاة: يوقف الجهاز، وإن لم يبقَ جهاز نشط في المنطقة
 * تتحول المنطقة إلى offline.
 */
export function simulateSensorOffline(
  db: DB,
  args: { zone: Zone; sensor: Sensor; createdBy: number; now: number },
): { zoneWentOffline: boolean } {
  const { zone, sensor, createdBy, now } = args;
  return db.transaction((tx) => {
    tx.update(sensors)
      .set({ status: "offline", updatedAt: now })
      .where(eq(sensors.id, sensor.id))
      .run();
    logEvent(tx as unknown as DB, {
      buildingId: zone.buildingId,
      zoneId: zone.id,
      sensorId: sensor.id,
      eventType: "sensor_offline",
      payload: { reason: "simulation" },
      source: "simulation",
      createdBy,
      now,
    });

    const remainingActive = tx
      .select()
      .from(sensors)
      .where(and(eq(sensors.zoneId, zone.id), eq(sensors.status, "active")))
      .all();

    if (remainingActive.length === 0 && zone.currentState !== "offline") {
      tx.update(zones)
        .set({
          currentState: "offline",
          stateConfidence: 0,
          stateSource: "simulation",
          stateChangedAt: now,
          possibleStreak: 0,
          updatedAt: now,
        })
        .where(eq(zones.id, zone.id))
        .run();
      logEvent(tx as unknown as DB, {
        buildingId: zone.buildingId,
        zoneId: zone.id,
        sensorId: sensor.id,
        eventType: "state_changed",
        payload: { from: zone.currentState, to: "offline", reason: "sensor_offline" },
        source: "simulation",
        createdBy,
        now,
      });
      return { zoneWentOffline: true };
    }
    return { zoneWentOffline: false };
  });
}
