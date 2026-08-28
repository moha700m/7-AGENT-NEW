import { describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { schema } from "../server/db";
import { SCENARIO_EVENTS } from "../server/simulation";
import { createCaller, createTestDb, createUserDirect, TestClock } from "./helpers";

/**
 * اختبار التكامل المحاكى: سيناريو ثابت من عشرين حدثًا على أربع مناطق.
 * النتائج المتوقعة قابلة للمقارنة آليًا كما تنص وثيقة المتطلبات:
 * منطقتان clear، منطقة possible_activity، منطقة needs_check، وجهاز واحد offline.
 */
describe("سيناريو التكامل المحاكى (20 حدثًا / 4 مناطق)", () => {
  it("ينتهي بالحالات المتوقعة بالضبط", async () => {
    const db = createTestDb();
    const clock = new TestClock();
    const user = createUserDirect(db, { username: "scenario-leader" });
    const { caller } = createCaller(db, user, clock);

    expect(SCENARIO_EVENTS).toHaveLength(20);

    const { buildingId, eventsEmitted } = await caller.simulation.runScenario();
    expect(eventsEmitted).toBe(20);

    const summary = await caller.dashboard.summary({ buildingId });
    expect(summary.zonesTotal).toBe(4);
    expect(summary.byState).toEqual({
      unknown: 0,
      clear: 2,
      possible_activity: 1,
      needs_check: 1,
      offline: 0,
    });
    expect(summary.sensorsTotal).toBe(5);
    expect(summary.sensorsOffline).toBe(1);
    expect(summary.openIncidents).toBe(1);

    const view = await caller.building.get({ id: buildingId });
    const byName = Object.fromEntries(view.zones.map((z) => [z.name, z.currentState]));
    expect(byName).toEqual({
      "المدخل": "clear",
      "الممر": "clear",
      "الغرفة 1": "possible_activity",
      "الغرفة 2": "needs_check",
    });

    // حادث واحد فقط رغم تكرار قراءات needs_check في الغرفة 2
    const incidents = await caller.incident.list({ buildingId });
    expect(incidents).toHaveLength(1);
    expect(incidents[0]!.zoneName).toBe("الغرفة 2");
    expect(incidents[0]!.status).toBe("open");

    // كل القراءات موسومة simulation ولا قراءة live واحدة
    const readings = db
      .select()
      .from(schema.sensorReadings)
      .where(eq(schema.sensorReadings.mode, "simulation"))
      .all();
    const liveReadings = db
      .select()
      .from(schema.sensorReadings)
      .where(eq(schema.sensorReadings.mode, "live"))
      .all();
    // 19 قراءة (الحدث العشرون هو فصل جهاز وليس قراءة)
    expect(readings).toHaveLength(19);
    expect(liveReadings).toHaveLength(0);

    // كل أحداث السيناريو مصدرها simulation
    const events = await caller.eventLog.list({
      buildingId,
      source: "simulation",
      limit: 100,
    });
    expect(events.total).toBeGreaterThanOrEqual(20);
  });

  it("السيناريو قابل للتكرار: تشغيلان ينتجان النتيجة نفسها", async () => {
    const db = createTestDb();
    const clock = new TestClock();
    const user = createUserDirect(db, { username: "scenario-leader" });
    const { caller } = createCaller(db, user, clock);

    const run1 = await caller.simulation.runScenario();
    clock.advance(60_000);
    const run2 = await caller.simulation.runScenario();

    const s1 = await caller.dashboard.summary({ buildingId: run1.buildingId });
    const s2 = await caller.dashboard.summary({ buildingId: run2.buildingId });
    expect(s2.byState).toEqual(s1.byState);
    expect(s2.sensorsOffline).toBe(s1.sensorsOffline);
  });
});
