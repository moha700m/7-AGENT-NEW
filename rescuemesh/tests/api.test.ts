import { describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { schema } from "../server/db";
import {
  createCaller,
  createTestDb,
  createUserDirect,
  setupBasic,
} from "./helpers";

describe("المصادقة", () => {
  it("تسجيل دخول صحيح يعيد المستخدم ويضبط كوكي الجلسة", async () => {
    const db = createTestDb();
    createUserDirect(db, { username: "leader", password: "secret-pass-1" });
    const { caller, mockRes } = createCaller(db, null);
    const user = await caller.auth.login({
      username: "leader",
      password: "secret-pass-1",
    });
    expect(user.username).toBe("leader");
    expect(user).not.toHaveProperty("passwordHash");
    expect(mockRes.cookies.some((c) => c.name === "rm_session")).toBe(true);
  });

  it("كلمة مرور خاطئة تُرفض", async () => {
    const db = createTestDb();
    createUserDirect(db, { username: "leader", password: "secret-pass-1" });
    const { caller } = createCaller(db, null);
    await expect(
      caller.auth.login({ username: "leader", password: "wrong" }),
    ).rejects.toMatchObject({ code: "UNAUTHORIZED" });
  });

  it("إنشاء مستخدم متاح للمشرف فقط", async () => {
    const db = createTestDb();
    const admin = createUserDirect(db, { username: "admin", role: "admin" });
    const commander = createUserDirect(db, { username: "cmd" });

    const adminCaller = createCaller(db, admin).caller;
    const created = await adminCaller.auth.createUser({
      username: "newuser",
      password: "password-123",
      displayName: "مستخدم جديد",
      role: "commander",
    });
    expect(created.username).toBe("newuser");

    const commanderCaller = createCaller(db, commander).caller;
    await expect(
      commanderCaller.auth.createUser({
        username: "hacker",
        password: "password-123",
        displayName: "x",
        role: "admin",
      }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });
});

describe("المباني والصلاحيات", () => {
  it("غير المسجل لا يصل إلى أي إجراء محمي", async () => {
    const db = createTestDb();
    const { caller } = createCaller(db, null);
    await expect(caller.building.list()).rejects.toMatchObject({
      code: "UNAUTHORIZED",
    });
  });

  it("المستخدم المصرح ينشئ مبنى ويراه في قائمته", async () => {
    const db = createTestDb();
    const user = createUserDirect(db, { username: "cmd" });
    const { caller } = createCaller(db, user);
    const building = await caller.building.create({
      name: "مبنى أ",
      description: "وصف",
    });
    expect(building.ownerId).toBe(user.id);
    const list = await caller.building.list();
    expect(list.map((b) => b.id)).toContain(building.id);
  });

  it("لا يمكن الوصول إلى مبنى مستخدم آخر، والمشرف يستطيع", async () => {
    const db = createTestDb();
    const { building, other, admin } = await setupBasic(db);

    const otherCaller = createCaller(db, other).caller;
    await expect(otherCaller.building.get({ id: building.id })).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
    await expect(
      otherCaller.dashboard.summary({ buildingId: building.id }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(
      otherCaller.eventLog.list({ buildingId: building.id }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });

    const adminCaller = createCaller(db, admin).caller;
    const viewed = await adminCaller.building.get({ id: building.id });
    expect(viewed.building.id).toBe(building.id);
  });
});

describe("المناطق", () => {
  it("منطقة خارج حدود المخطط تُرفض", async () => {
    const db = createTestDb();
    const user = createUserDirect(db, { username: "cmd" });
    const { caller } = createCaller(db, user);
    const building = await caller.building.create({ name: "مبنى" });

    await expect(
      caller.zone.create({
        buildingId: building.id,
        name: "خارج الحدود",
        x: 80,
        y: 10,
        width: 30,
        height: 20,
      }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });

    await expect(
      caller.zone.create({
        buildingId: building.id,
        name: "سالب",
        x: -5,
        y: 10,
        width: 20,
        height: 20,
      }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
  });

  it("منطقة صالحة تُنشأ بحالة unknown وتسجل حدثًا", async () => {
    const db = createTestDb();
    const user = createUserDirect(db, { username: "cmd" });
    const { caller } = createCaller(db, user);
    const building = await caller.building.create({ name: "مبنى" });
    const zone = await caller.zone.create({
      buildingId: building.id,
      name: "الممر",
      x: 0,
      y: 0,
      width: 100,
      height: 40,
    });
    expect(zone.currentState).toBe("unknown");
    const log = await caller.eventLog.list({
      buildingId: building.id,
      eventType: "zone_created",
    });
    expect(log.total).toBe(1);
  });
});

describe("الأجهزة", () => {
  it("إنشاء جهاز يعيد المفتاح مرة واحدة ويخزن hash فقط", async () => {
    const db = createTestDb();
    const { sensor, deviceKey, building, commander } = await setupBasic(db);
    expect(deviceKey).toMatch(/^rmk_[0-9a-f]{32}$/);

    const row = db
      .select()
      .from(schema.sensors)
      .where(eq(schema.sensors.id, sensor.id))
      .get()!;
    expect(row.deviceKeyHash).not.toContain(deviceKey);
    expect(row.deviceKeyHash).toMatch(/^[0-9a-f]{64}$/);

    // building.get لا يسرب hash المفتاح
    const { caller } = createCaller(db, commander);
    const view = await caller.building.get({ id: building.id });
    expect(view.sensors[0]).not.toHaveProperty("deviceKeyHash");
  });

  it("لا يمكن إنشاء جهاز في منطقة مبنى آخر", async () => {
    const db = createTestDb();
    const { zone, other } = await setupBasic(db);
    const otherCaller = createCaller(db, other).caller;
    const otherBuilding = await otherCaller.building.create({ name: "مبنى آخر" });
    await expect(
      otherCaller.sensor.create({
        buildingId: otherBuilding.id,
        zoneId: zone.id,
        name: "تسلل",
      }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
  });
});
