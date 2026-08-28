import type { DB } from "./db";
import type { Sensor, Zone } from "../drizzle/schema";
import {
  SIMULATION_PROFILES,
  type SimulationEventType,
} from "../shared/const";
import {
  applyReading,
  simulateSensorOffline,
  type ApplyReadingResult,
} from "./engine";

export type SimulationOutcome =
  | { kind: "reading"; result: ApplyReadingResult }
  | { kind: "sensor_offline"; zoneWentOffline: boolean };

/**
 * ينفّذ حدث محاكاة واحدًا. كل ما ينتج عنه موسوم source=simulation
 * ولا يختلط أبدًا بقراءات فعلية (mode=live).
 */
export function emitSimulationEvent(
  db: DB,
  args: {
    zone: Zone;
    sensor: Sensor;
    eventType: SimulationEventType;
    createdBy: number;
    now: number;
  },
): SimulationOutcome {
  const { zone, sensor, eventType, createdBy, now } = args;

  if (eventType === "sensor_offline") {
    const { zoneWentOffline } = simulateSensorOffline(db, {
      zone,
      sensor,
      createdBy,
      now,
    });
    return { kind: "sensor_offline", zoneWentOffline };
  }

  const profile = SIMULATION_PROFILES[eventType];
  const result = applyReading(db, {
    zone,
    sensor,
    reading: {
      observedAt: now,
      signalQuality: profile.signalQuality,
      motionScore: profile.motionScore,
      presenceScore: profile.presenceScore,
      metadata: { simulationEvent: eventType },
    },
    mode: "simulation",
    source: "simulation",
    createdBy,
    now,
  });
  return { kind: "reading", result };
}

/** تخطيط المبنى التجريبي الثابت لسيناريو العشرين حدثًا */
export const SCENARIO_ZONES = [
  { key: "A", name: "المدخل", x: 4, y: 8, width: 44, height: 38, priority: 1 },
  { key: "B", name: "الممر", x: 52, y: 8, width: 44, height: 38, priority: 3 },
  { key: "C", name: "الغرفة 1", x: 4, y: 52, width: 44, height: 40, priority: 2 },
  { key: "D", name: "الغرفة 2", x: 52, y: 52, width: 44, height: 40, priority: 1 },
] as const;

export type ScenarioZoneKey = (typeof SCENARIO_ZONES)[number]["key"];

export const SCENARIO_SENSORS: Record<ScenarioZoneKey, string[]> = {
  A: ["حساس المدخل 1", "حساس المدخل 2"],
  B: ["حساس الممر"],
  C: ["حساس الغرفة 1"],
  D: ["حساس الغرفة 2"],
};

export interface ScenarioEvent {
  zone: ScenarioZoneKey;
  /** فهرس الجهاز داخل المنطقة (الافتراضي 0) */
  sensorIndex?: number;
  event: SimulationEventType;
}

/**
 * سيناريو ثابت من عشرين حدثًا على أربع مناطق.
 * النتيجة المتوقعة (تُختبر آليًا في tests/scenario.test.ts):
 * A: clear، B: clear، C: possible_activity، D: needs_check،
 * جهاز واحد offline، وحادث واحد مفتوح دون تكرار.
 */
export const SCENARIO_EVENTS: ScenarioEvent[] = [
  { zone: "A", sensorIndex: 0, event: "no_activity" },
  { zone: "A", sensorIndex: 0, event: "no_activity" },
  { zone: "A", sensorIndex: 0, event: "no_activity" },
  { zone: "A", sensorIndex: 0, event: "no_activity" },
  { zone: "A", sensorIndex: 1, event: "no_activity" },
  { zone: "A", sensorIndex: 1, event: "no_activity" },
  { zone: "B", event: "activity_detected" },
  { zone: "B", event: "activity_detected" },
  { zone: "B", event: "no_activity" },
  { zone: "B", event: "no_activity" },
  { zone: "B", event: "no_activity" },
  { zone: "C", event: "activity_detected" },
  { zone: "C", event: "activity_detected" },
  { zone: "D", event: "possible_presence" },
  { zone: "D", event: "possible_presence" },
  { zone: "D", event: "possible_presence" },
  { zone: "D", event: "activity_detected" },
  { zone: "D", event: "possible_presence" },
  { zone: "A", sensorIndex: 0, event: "no_activity" },
  { zone: "A", sensorIndex: 1, event: "sensor_offline" },
];
