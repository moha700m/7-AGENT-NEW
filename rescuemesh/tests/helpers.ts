import { eq } from "drizzle-orm";
import { createDb, schema, type DB } from "../server/db";
import { hashPassword } from "../server/auth";
import { appRouter } from "../server/routers";
import { createCallerFactory, type AppContext } from "../server/trpc";
import type { User } from "../drizzle/schema";

export function createTestDb(): DB {
  return createDb(":memory:");
}

/** ساعة قابلة للتحريك لاختبار المهلات دون انتظار حقيقي */
export class TestClock {
  constructor(public t = Date.parse("2026-08-28T12:00:00.000Z")) {}
  now = () => this.t;
  advance(ms: number) {
    this.t += ms;
  }
}

export function createUserDirect(
  db: DB,
  args: { username: string; role?: "admin" | "commander"; password?: string },
): User {
  db.insert(schema.users)
    .values({
      username: args.username,
      passwordHash: hashPassword(args.password ?? "password123"),
      displayName: args.username,
      role: args.role ?? "commander",
      createdAt: Date.now(),
    })
    .run();
  return db
    .select()
    .from(schema.users)
    .where(eq(schema.users.username, args.username))
    .get()!;
}

export interface MockRes {
  cookies: Array<{ name: string; value: string }>;
  cleared: string[];
}

const callerFactory = createCallerFactory(appRouter);

export function createCaller(db: DB, user: User | null, clock = new TestClock()) {
  const mockRes: MockRes = { cookies: [], cleared: [] };
  const ctx: AppContext = {
    db,
    user,
    req: { headers: {} } as AppContext["req"],
    res: {
      cookie: (name: string, value: string) => {
        mockRes.cookies.push({ name, value });
      },
      clearCookie: (name: string) => {
        mockRes.cleared.push(name);
      },
    } as unknown as AppContext["res"],
    now: clock.now,
  };
  return { caller: callerFactory(ctx), mockRes, clock };
}

/** تهيئة قياسية: مشرف + قائدان، ومبنى بمنطقة وجهاز للقائد الأول */
export async function setupBasic(db: DB, clock = new TestClock()) {
  const admin = createUserDirect(db, { username: "admin", role: "admin" });
  const commander = createUserDirect(db, { username: "commander1" });
  const other = createUserDirect(db, { username: "commander2" });

  const { caller } = createCaller(db, commander, clock);
  const building = await caller.building.create({ name: "مبنى الاختبار" });
  const zone = await caller.zone.create({
    buildingId: building.id,
    name: "المدخل",
    x: 10,
    y: 10,
    width: 30,
    height: 30,
    priority: 1,
  });
  const { sensor, deviceKey } = await caller.sensor.create({
    buildingId: building.id,
    zoneId: zone.id,
    name: "حساس المدخل",
    sourceType: "gateway",
  });

  return { admin, commander, other, building, zone, sensor, deviceKey, clock };
}

export function validPayload(
  sensorId: string,
  clock: TestClock,
  overrides: Record<string, unknown> = {},
) {
  return {
    sensorId,
    observedAt: new Date(clock.t).toISOString(),
    signalQuality: 0.86,
    motionScore: 0.64,
    presenceScore: 0.71,
    mode: "live",
    sequence: 1,
    metadata: { firmware: "demo", gateway: "local-gateway-01" },
    ...overrides,
  };
}
