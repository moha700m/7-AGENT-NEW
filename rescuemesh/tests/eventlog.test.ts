import { describe, expect, it } from "vitest";
import { createCaller, createTestDb, setupBasic } from "./helpers";

describe("سجل الأحداث — فلاتر وترقيم", () => {
  async function seedEvents(db: ReturnType<typeof createTestDb>) {
    const base = await setupBasic(db);
    const { caller } = createCaller(db, base.commander, base.clock);
    // 40 حدث محاكاة => 40 قراءة + انتقالات حالة
    for (let i = 0; i < 40; i++) {
      base.clock.advance(1000);
      await caller.simulation.emitEvent({
        zoneId: base.zone.id,
        eventType: i % 2 === 0 ? "no_activity" : "activity_detected",
      });
    }
    return { ...base, caller };
  }

  it("الترقيم يعمل: limit/offset/total متسقة وبترتيب زمني تنازلي", async () => {
    const db = createTestDb();
    const { caller, building } = await seedEvents(db);

    const page1 = await caller.eventLog.list({
      buildingId: building.id,
      limit: 10,
      offset: 0,
    });
    const page2 = await caller.eventLog.list({
      buildingId: building.id,
      limit: 10,
      offset: 10,
    });

    expect(page1.items).toHaveLength(10);
    expect(page2.items).toHaveLength(10);
    expect(page1.total).toBe(page2.total);
    expect(page1.total).toBeGreaterThan(40);
    const ids1 = new Set(page1.items.map((e) => e.id));
    expect(page2.items.every((e) => !ids1.has(e.id))).toBe(true);
    // تنازلي زمنيًا
    const times = page1.items.map((e) => e.createdAt);
    expect([...times].sort((a, b) => b - a)).toEqual(times);
  });

  it("فلترة حسب النوع والمصدر والمنطقة والفترة الزمنية", async () => {
    const db = createTestDb();
    const { caller, building, zone, clock } = await seedEvents(db);

    const readings = await caller.eventLog.list({
      buildingId: building.id,
      eventType: "reading_received",
      limit: 100,
    });
    expect(readings.total).toBe(40);
    expect(readings.items.every((e) => e.eventType === "reading_received")).toBe(true);

    const simulationOnly = await caller.eventLog.list({
      buildingId: building.id,
      source: "simulation",
      limit: 100,
    });
    expect(simulationOnly.items.every((e) => e.source === "simulation")).toBe(true);

    const manualOnly = await caller.eventLog.list({
      buildingId: building.id,
      source: "manual",
      limit: 100,
    });
    // إنشاء المبنى والمنطقة والجهاز أحداث يدوية
    expect(manualOnly.total).toBe(3);

    const byZone = await caller.eventLog.list({
      buildingId: building.id,
      zoneId: zone.id,
      eventType: "state_changed",
      limit: 100,
    });
    expect(byZone.total).toBeGreaterThan(0);
    expect(byZone.items.every((e) => e.zoneId === zone.id)).toBe(true);

    // فترة زمنية: آخر 5 ثوانٍ فقط
    const recent = await caller.eventLog.list({
      buildingId: building.id,
      from: clock.t - 5000,
      limit: 100,
    });
    expect(recent.total).toBeLessThan(readings.total + 10);
    expect(recent.items.every((e) => e.createdAt >= clock.t - 5000)).toBe(true);
  });
});
