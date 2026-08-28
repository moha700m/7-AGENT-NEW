import { describe, expect, it } from "vitest";
import request from "supertest";
import { and, eq } from "drizzle-orm";
import { schema } from "../server/db";
import { ingestReading } from "../server/ingest";
import { createApp } from "../server/app";
import { createCaller, createTestDb, setupBasic, validPayload } from "./helpers";

describe("استقبال القراءات — الخدمة", () => {
  it("payload صالح مع مفتاح صحيح يُقبل ويحدّث حالة المنطقة", async () => {
    const db = createTestDb();
    const { sensor, deviceKey, zone, clock } = await setupBasic(db);

    const outcome = ingestReading(db, validPayload(sensor.id, clock), deviceKey, clock.t);
    expect(outcome.ok).toBe(true);
    if (!outcome.ok) return;
    expect(outcome.result.newState).toBe("needs_check");

    const zoneRow = db
      .select()
      .from(schema.zones)
      .where(eq(schema.zones.id, zone.id))
      .get()!;
    expect(zoneRow.currentState).toBe("needs_check");
    expect(zoneRow.stateSource).toBe("gateway");
    expect(zoneRow.lastReadingAt).toBe(clock.t);

    const reading = db.select().from(schema.sensorReadings).all()[0]!;
    expect(reading.mode).toBe("live");
    expect(reading.receivedAt).toBe(clock.t);
  });

  it("مفتاح جهاز خاطئ يُرفض ويُسجل الرفض دون تغيير الحالة", async () => {
    const db = createTestDb();
    const { sensor, zone, clock, commander } = await setupBasic(db);

    const outcome = ingestReading(
      db,
      validPayload(sensor.id, clock),
      "rmk_wrong_key",
      clock.t,
    );
    expect(outcome).toMatchObject({ ok: false, reason: "invalid_device_key" });

    const zoneRow = db
      .select()
      .from(schema.zones)
      .where(eq(schema.zones.id, zone.id))
      .get()!;
    expect(zoneRow.currentState).toBe("unknown");

    const { caller } = createCaller(db, commander, clock);
    const log = await caller.eventLog.list({
      buildingId: zone.buildingId,
      eventType: "reading_rejected",
    });
    expect(log.total).toBe(1);
    const payload = JSON.parse(log.items[0]!.payloadJson!);
    expect(payload.reason).toBe("invalid_device_key");
    // لا تسريب لأي مادة سرية في السجل
    expect(log.items[0]!.payloadJson).not.toContain("rmk_");
  });

  it("قيم خارج النطاق تُرفض (motionScore أكبر من 1)", async () => {
    const db = createTestDb();
    const { sensor, deviceKey, clock } = await setupBasic(db);
    const outcome = ingestReading(
      db,
      validPayload(sensor.id, clock, { motionScore: 1.2 }),
      deviceKey,
      clock.t,
    );
    expect(outcome).toMatchObject({ ok: false, reason: "invalid_payload" });
    expect(db.select().from(schema.sensorReadings).all()).toHaveLength(0);
  });

  it("confidence/scores سالبة تُرفض", async () => {
    const db = createTestDb();
    const { sensor, deviceKey, clock } = await setupBasic(db);
    const outcome = ingestReading(
      db,
      validPayload(sensor.id, clock, { presenceScore: -0.1 }),
      deviceKey,
      clock.t,
    );
    expect(outcome).toMatchObject({ ok: false, reason: "invalid_payload" });
  });

  it("جهاز غير معروف يُرفض", async () => {
    const db = createTestDb();
    const { clock, deviceKey } = await setupBasic(db);
    const outcome = ingestReading(
      db,
      validPayload("sensor-ghost", clock),
      deviceKey,
      clock.t,
    );
    expect(outcome).toMatchObject({ ok: false, reason: "unknown_sensor" });
  });

  it("إعادة إرسال تسلسل قديم تُرفض (منع replay)", async () => {
    const db = createTestDb();
    const { sensor, deviceKey, clock } = await setupBasic(db);
    const first = ingestReading(
      db,
      validPayload(sensor.id, clock, { sequence: 5 }),
      deviceKey,
      clock.t,
    );
    expect(first.ok).toBe(true);
    const replay = ingestReading(
      db,
      validPayload(sensor.id, clock, { sequence: 5 }),
      deviceKey,
      clock.t + 1000,
    );
    expect(replay).toMatchObject({ ok: false, reason: "replay_detected" });
  });

  it("وقت مستقبلي بعيد يُرفض (clock_skew)", async () => {
    const db = createTestDb();
    const { sensor, deviceKey, clock } = await setupBasic(db);
    const outcome = ingestReading(
      db,
      validPayload(sensor.id, clock, {
        observedAt: new Date(clock.t + 10 * 60_000).toISOString(),
      }),
      deviceKey,
      clock.t,
    );
    expect(outcome).toMatchObject({ ok: false, reason: "clock_skew" });
  });
});

describe("استقبال القراءات — HTTP endpoint", () => {
  it("JSON غير صالح يعيد 400 ولا يُسقط الخادم", async () => {
    const db = createTestDb();
    await setupBasic(db);
    const app = createApp(db);
    const res = await request(app)
      .post("/api/ingest")
      .set("content-type", "application/json")
      .send("{ليس json صالحًا");
    expect(res.status).toBe(400);
    expect(res.body.reason).toBe("invalid_json");
  });

  it("بدون مفتاح => 401، ومع payload ناقص => 400", async () => {
    const db = createTestDb();
    const { sensor, deviceKey, clock } = await setupBasic(db);
    const app = createApp(db, clock.now);

    const noKey = await request(app)
      .post("/api/ingest")
      .send(validPayload(sensor.id, clock));
    expect(noKey.status).toBe(401);

    const missingFields = await request(app)
      .post("/api/ingest")
      .set("authorization", `Bearer ${deviceKey}`)
      .send({ sensorId: sensor.id });
    expect(missingFields.status).toBe(400);
    expect(missingFields.body.reason).toBe("invalid_payload");
  });

  it("طلب سليم يعيد الحالة الجديدة", async () => {
    const db = createTestDb();
    const { sensor, deviceKey, clock } = await setupBasic(db);
    const app = createApp(db, clock.now);
    const res = await request(app)
      .post("/api/ingest")
      .set("authorization", `Bearer ${deviceKey}`)
      .send(validPayload(sensor.id, clock, { motionScore: 0.1, presenceScore: 0.1 }));
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ ok: true, state: "clear", stateChanged: true });
  });
});

describe("فصل المحاكاة عن القراءات الفعلية", () => {
  it("قراءات المحاكاة موسومة ولا تختلط بالفعلية", async () => {
    const db = createTestDb();
    const { sensor, deviceKey, zone, clock, commander } = await setupBasic(db);
    const { caller } = createCaller(db, commander, clock);

    await caller.simulation.emitEvent({
      zoneId: zone.id,
      eventType: "activity_detected",
    });
    ingestReading(
      db,
      validPayload(sensor.id, clock, { motionScore: 0.1, presenceScore: 0.05 }),
      deviceKey,
      clock.t + 1000,
    );

    const simReadings = db
      .select()
      .from(schema.sensorReadings)
      .where(eq(schema.sensorReadings.mode, "simulation"))
      .all();
    const liveReadings = db
      .select()
      .from(schema.sensorReadings)
      .where(eq(schema.sensorReadings.mode, "live"))
      .all();
    expect(simReadings).toHaveLength(1);
    expect(liveReadings).toHaveLength(1);

    // كل حدث يحمل مصدرًا واضحًا
    const events = db
      .select()
      .from(schema.eventLog)
      .where(
        and(
          eq(schema.eventLog.buildingId, zone.buildingId),
          eq(schema.eventLog.eventType, "reading_received"),
        ),
      )
      .all();
    expect(events.map((e) => e.source).sort()).toEqual(["gateway", "simulation"]);
  });
});
