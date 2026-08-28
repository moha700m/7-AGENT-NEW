import {
  sqliteTable,
  text,
  integer,
  real,
  index,
} from "drizzle-orm/sqlite-core";

/**
 * كل الأوقات مخزنة كأعداد صحيحة (Unix epoch ms) بوقت الخادم.
 * لا نخزن بيانات CSI خام ولا بيانات شخصية — فقط درجات مشتقة وميتاداتا محدودة.
 */

export const users = sqliteTable("users", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  username: text("username").notNull().unique(),
  passwordHash: text("password_hash").notNull(),
  displayName: text("display_name").notNull(),
  role: text("role", { enum: ["admin", "commander"] })
    .notNull()
    .default("commander"),
  createdAt: integer("created_at").notNull(),
});

export const buildings = sqliteTable(
  "buildings",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    ownerId: integer("owner_id")
      .notNull()
      .references(() => users.id),
    name: text("name").notNull(),
    description: text("description"),
    floorPlanUrl: text("floor_plan_url"),
    status: text("status", { enum: ["active", "archived"] })
      .notNull()
      .default("active"),
    createdAt: integer("created_at").notNull(),
    updatedAt: integer("updated_at").notNull(),
  },
  (t) => [index("buildings_owner_idx").on(t.ownerId)],
);

export const zones = sqliteTable(
  "zones",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    buildingId: integer("building_id")
      .notNull()
      .references(() => buildings.id),
    name: text("name").notNull(),
    label: text("label"),
    /** إحداثيات نسبية داخل المخطط بنسبة مئوية 0..100 */
    x: real("x").notNull(),
    y: real("y").notNull(),
    width: real("width").notNull(),
    height: real("height").notNull(),
    /** أولوية التفتيش 1 (قصوى) إلى 5 (منخفضة) */
    priority: integer("priority").notNull().default(3),
    currentState: text("current_state", {
      enum: ["unknown", "clear", "possible_activity", "needs_check", "offline"],
    })
      .notNull()
      .default("unknown"),
    stateConfidence: real("state_confidence").notNull().default(0),
    stateSource: text("state_source", {
      enum: ["simulation", "gateway", "manual", "system"],
    }),
    stateChangedAt: integer("state_changed_at"),
    lastReadingAt: integer("last_reading_at"),
    /** عداد قراءات possible_activity المتتالية (للتصعيد المتكرر) */
    possibleStreak: integer("possible_streak").notNull().default(0),
    createdAt: integer("created_at").notNull(),
    updatedAt: integer("updated_at").notNull(),
  },
  (t) => [index("zones_building_idx").on(t.buildingId)],
);

export const sensors = sqliteTable(
  "sensors",
  {
    /** معرّف نصي يُستخدم في payload البوابة، مثل sensor-a1b2c3 */
    id: text("id").primaryKey(),
    buildingId: integer("building_id")
      .notNull()
      .references(() => buildings.id),
    zoneId: integer("zone_id")
      .notNull()
      .references(() => zones.id),
    name: text("name").notNull(),
    sourceType: text("source_type", { enum: ["simulated", "gateway"] })
      .notNull()
      .default("simulated"),
    /** sha256 لمفتاح الجهاز — لا يُخزن المفتاح الصريح أبدًا */
    deviceKeyHash: text("device_key_hash").notNull(),
    status: text("status", { enum: ["active", "offline", "disabled"] })
      .notNull()
      .default("active"),
    lastSeenAt: integer("last_seen_at"),
    /** آخر تسلسل مستلم لمنع إعادة إرسال payload قديم */
    lastSequence: integer("last_sequence"),
    createdAt: integer("created_at").notNull(),
    updatedAt: integer("updated_at").notNull(),
  },
  (t) => [
    index("sensors_building_idx").on(t.buildingId),
    index("sensors_zone_idx").on(t.zoneId),
  ],
);

export const sensorReadings = sqliteTable(
  "sensor_readings",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    sensorId: text("sensor_id")
      .notNull()
      .references(() => sensors.id),
    zoneId: integer("zone_id")
      .notNull()
      .references(() => zones.id),
    /** وقت استلام الخادم — المرجع الموثوق */
    receivedAt: integer("received_at").notNull(),
    /** الوقت المبلّغ من الجهاز */
    observedAt: integer("observed_at").notNull(),
    signalQuality: real("signal_quality").notNull(),
    motionScore: real("motion_score").notNull(),
    presenceScore: real("presence_score").notNull(),
    rawMetadataJson: text("raw_metadata_json"),
    mode: text("mode", { enum: ["simulation", "live"] }).notNull(),
    sequence: integer("sequence"),
  },
  (t) => [
    index("readings_zone_time_idx").on(t.zoneId, t.receivedAt),
    index("readings_sensor_time_idx").on(t.sensorId, t.receivedAt),
  ],
);

export const incidents = sqliteTable(
  "incidents",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    buildingId: integer("building_id")
      .notNull()
      .references(() => buildings.id),
    zoneId: integer("zone_id")
      .notNull()
      .references(() => zones.id),
    type: text("type", { enum: ["possible_presence"] })
      .notNull()
      .default("possible_presence"),
    severity: text("severity", { enum: ["medium", "high"] }).notNull(),
    status: text("status", { enum: ["open", "acknowledged"] })
      .notNull()
      .default("open"),
    confidence: real("confidence").notNull(),
    firstDetectedAt: integer("first_detected_at").notNull(),
    lastDetectedAt: integer("last_detected_at").notNull(),
    acknowledgedBy: integer("acknowledged_by").references(() => users.id),
    acknowledgedAt: integer("acknowledged_at"),
    notes: text("notes"),
  },
  (t) => [
    index("incidents_building_status_idx").on(t.buildingId, t.status),
    index("incidents_zone_idx").on(t.zoneId),
  ],
);

export const eventLog = sqliteTable(
  "event_log",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    buildingId: integer("building_id")
      .notNull()
      .references(() => buildings.id),
    zoneId: integer("zone_id").references(() => zones.id),
    sensorId: text("sensor_id").references(() => sensors.id),
    eventType: text("event_type").notNull(),
    payloadJson: text("payload_json"),
    source: text("source", {
      enum: ["simulation", "gateway", "manual", "system"],
    }).notNull(),
    createdAt: integer("created_at").notNull(),
    createdBy: integer("created_by").references(() => users.id),
  },
  (t) => [
    index("event_log_building_time_idx").on(t.buildingId, t.createdAt),
    index("event_log_zone_idx").on(t.zoneId),
    index("event_log_type_idx").on(t.eventType),
  ],
);

export type User = typeof users.$inferSelect;
export type Building = typeof buildings.$inferSelect;
export type Zone = typeof zones.$inferSelect;
export type Sensor = typeof sensors.$inferSelect;
export type SensorReading = typeof sensorReadings.$inferSelect;
export type Incident = typeof incidents.$inferSelect;
export type EventLogRow = typeof eventLog.$inferSelect;
