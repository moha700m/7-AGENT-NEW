import { describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { schema } from "../server/db";
import { ENGINE } from "../shared/const";
import { createCaller, createTestDb, setupBasic } from "./helpers";

describe("انتقالات حالة المنطقة عبر المحاكاة", () => {
  it("no_activity => clear ثم activity_detected => possible_activity", async () => {
    const db = createTestDb();
    const { zone, commander, clock } = await setupBasic(db);
    const { caller } = createCaller(db, commander, clock);

    const r1 = await caller.simulation.emitEvent({
      zoneId: zone.id,
      eventType: "no_activity",
    });
    expect(r1).toMatchObject({
      kind: "reading",
      result: { newState: "clear", stateChanged: true },
    });

    clock.advance(1000);
    const r2 = await caller.simulation.emitEvent({
      zoneId: zone.id,
      eventType: "activity_detected",
    });
    expect(r2).toMatchObject({ kind: "reading", result: { newState: "possible_activity" } });

    const zoneRow = db
      .select()
      .from(schema.zones)
      .where(eq(schema.zones.id, zone.id))
      .get()!;
    expect(zoneRow.currentState).toBe("possible_activity");
    expect(zoneRow.stateSource).toBe("simulation");
  });

  it("possible_presence => needs_check ويفتح حادثًا واحدًا فقط مهما تكررت القراءات", async () => {
    const db = createTestDb();
    const { zone, building, commander, clock } = await setupBasic(db);
    const { caller } = createCaller(db, commander, clock);

    for (let i = 0; i < 4; i++) {
      clock.advance(1000);
      await caller.simulation.emitEvent({
        zoneId: zone.id,
        eventType: "possible_presence",
      });
    }

    const incidents = await caller.incident.list({ buildingId: building.id });
    expect(incidents).toHaveLength(1);
    expect(incidents[0]!.status).toBe("open");
    // آخر كشف تحدّث مع تكرار القراءات
    expect(incidents[0]!.lastDetectedAt).toBeGreaterThan(incidents[0]!.firstDetectedAt);

    const opened = await caller.eventLog.list({
      buildingId: building.id,
      eventType: "incident_opened",
    });
    expect(opened.total).toBe(1);
  });

  it("ثلاث قراءات activity_detected متتالية تُصعّد إلى needs_check", async () => {
    const db = createTestDb();
    const { zone, building, commander, clock } = await setupBasic(db);
    const { caller } = createCaller(db, commander, clock);

    for (let i = 0; i < ENGINE.repeatEscalationCount; i++) {
      clock.advance(1000);
      await caller.simulation.emitEvent({
        zoneId: zone.id,
        eventType: "activity_detected",
      });
    }

    const zoneRow = db
      .select()
      .from(schema.zones)
      .where(eq(schema.zones.id, zone.id))
      .get()!;
    expect(zoneRow.currentState).toBe("needs_check");
    const incidents = await caller.incident.list({ buildingId: building.id });
    expect(incidents).toHaveLength(1);
  });

  it("needs_check لا تنخفض إلى possible_activity تلقائيًا لكنها تعود clear بقراءة سليمة", async () => {
    const db = createTestDb();
    const { zone, commander, clock } = await setupBasic(db);
    const { caller } = createCaller(db, commander, clock);

    await caller.simulation.emitEvent({ zoneId: zone.id, eventType: "possible_presence" });
    clock.advance(1000);
    await caller.simulation.emitEvent({ zoneId: zone.id, eventType: "activity_detected" });

    let zoneRow = db
      .select()
      .from(schema.zones)
      .where(eq(schema.zones.id, zone.id))
      .get()!;
    expect(zoneRow.currentState).toBe("needs_check");

    clock.advance(1000);
    await caller.simulation.emitEvent({ zoneId: zone.id, eventType: "no_activity" });
    zoneRow = db
      .select()
      .from(schema.zones)
      .where(eq(schema.zones.id, zone.id))
      .get()!;
    expect(zoneRow.currentState).toBe("clear");
  });

  it("فصل الجهاز الوحيد يحوّل المنطقة إلى offline", async () => {
    const db = createTestDb();
    const { zone, sensor, commander, clock } = await setupBasic(db);
    const { caller } = createCaller(db, commander, clock);

    await caller.simulation.emitEvent({ zoneId: zone.id, eventType: "no_activity" });
    clock.advance(1000);
    const r = await caller.simulation.emitEvent({
      zoneId: zone.id,
      sensorId: sensor.id,
      eventType: "sensor_offline",
    });
    expect(r).toMatchObject({ kind: "sensor_offline", zoneWentOffline: true });

    const zoneRow = db
      .select()
      .from(schema.zones)
      .where(eq(schema.zones.id, zone.id))
      .get()!;
    expect(zoneRow.currentState).toBe("offline");
  });
});

describe("مهلة الاتصال (offline sweep)", () => {
  it("تجاوز المهلة يحول الجهاز والمنطقة إلى offline عند أول استعلام", async () => {
    const db = createTestDb();
    const { zone, building, commander, clock } = await setupBasic(db);
    const { caller } = createCaller(db, commander, clock);

    await caller.simulation.emitEvent({ zoneId: zone.id, eventType: "no_activity" });

    clock.advance(ENGINE.offlineTimeoutMs + 1000);
    const summary = await caller.dashboard.summary({ buildingId: building.id });

    expect(summary.byState.offline).toBe(1);
    expect(summary.sensorsOffline).toBe(1);

    const offlineEvents = await caller.eventLog.list({
      buildingId: building.id,
      eventType: "sensor_offline",
    });
    expect(offlineEvents.total).toBe(1);
    expect(offlineEvents.items[0]!.source).toBe("system");
  });

  it("منطقة لم تصلها قراءة قط تبقى unknown ولا تتحول إلى offline", async () => {
    const db = createTestDb();
    const { building, commander, clock } = await setupBasic(db);
    const { caller } = createCaller(db, commander, clock);

    clock.advance(ENGINE.offlineTimeoutMs * 2);
    const summary = await caller.dashboard.summary({ buildingId: building.id });
    expect(summary.byState.unknown).toBe(1);
    expect(summary.byState.offline).toBe(0);
  });
});

describe("الحوادث", () => {
  it("تأكيد استلام حادث بملاحظة، ورفض التأكيد المكرر", async () => {
    const db = createTestDb();
    const { zone, building, commander, clock } = await setupBasic(db);
    const { caller } = createCaller(db, commander, clock);

    await caller.simulation.emitEvent({ zoneId: zone.id, eventType: "possible_presence" });
    const [incident] = await caller.incident.list({ buildingId: building.id });

    const acked = await caller.incident.acknowledge({
      incidentId: incident!.id,
      note: "أُرسل فريق للتحقق الميداني",
    });
    expect(acked.status).toBe("acknowledged");
    expect(acked.acknowledgedBy).toBe(commander.id);
    expect(acked.notes).toContain("فريق");

    await expect(
      caller.incident.acknowledge({ incidentId: incident!.id }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
  });

  it("مستخدم آخر لا يستطيع تأكيد حادث ليس له", async () => {
    const db = createTestDb();
    const { zone, building, commander, other, clock } = await setupBasic(db);
    const { caller } = createCaller(db, commander, clock);
    await caller.simulation.emitEvent({ zoneId: zone.id, eventType: "possible_presence" });
    const [incident] = await caller.incident.list({ buildingId: building.id });

    const otherCaller = createCaller(db, other, clock).caller;
    await expect(
      otherCaller.incident.acknowledge({ incidentId: incident!.id }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
  });
});
