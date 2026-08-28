import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { and, count, desc, eq, gte, inArray, lte, max } from "drizzle-orm";
import { schema, type DB } from "./db";
import {
  adminProcedure,
  protectedProcedure,
  publicProcedure,
  router,
  type AppContext,
} from "./trpc";
import {
  SESSION_COOKIE,
  generateDeviceKey,
  generateSensorId,
  getSessionSecret,
  hashPassword,
  sha256Hex,
  signSession,
  verifyPassword,
} from "./auth";
import { logEvent, sweepOffline } from "./engine";
import { ingestReading } from "./ingest";
import {
  SCENARIO_EVENTS,
  SCENARIO_SENSORS,
  SCENARIO_ZONES,
  emitSimulationEvent,
} from "./simulation";
import {
  EVENT_SOURCES,
  EVENT_TYPES,
  SIMULATION_EVENT_TYPES,
  ZONE_STATES,
  type ZoneState,
} from "../shared/const";
import type { User } from "../drizzle/schema";

const { users, buildings, zones, sensors, incidents, eventLog } = schema;

function sanitizeUser(user: User) {
  return {
    id: user.id,
    username: user.username,
    displayName: user.displayName,
    role: user.role,
  };
}

/** يعيد المبنى إذا كان المستخدم مالكه أو مشرفًا، وإلا NOT_FOUND (دون كشف الوجود) */
function requireBuilding(ctx: AppContext & { user: User }, buildingId: number) {
  const building = ctx.db
    .select()
    .from(buildings)
    .where(eq(buildings.id, buildingId))
    .get();
  if (!building || (building.ownerId !== ctx.user.id && ctx.user.role !== "admin")) {
    throw new TRPCError({ code: "NOT_FOUND", message: "building_not_found" });
  }
  return building;
}

function requireZone(ctx: AppContext & { user: User }, zoneId: number) {
  const zone = ctx.db.select().from(zones).where(eq(zones.id, zoneId)).get();
  if (!zone) throw new TRPCError({ code: "NOT_FOUND", message: "zone_not_found" });
  const building = requireBuilding(ctx, zone.buildingId);
  return { zone, building };
}

const zoneGeometrySchema = z
  .object({
    x: z.number().min(0).max(100),
    y: z.number().min(0).max(100),
    width: z.number().min(2).max(100),
    height: z.number().min(2).max(100),
  })
  .refine((g) => g.x + g.width <= 100 && g.y + g.height <= 100, {
    message: "zone_out_of_bounds",
  });

const authRouter = router({
  me: publicProcedure.query(({ ctx }) => (ctx.user ? sanitizeUser(ctx.user) : null)),

  login: publicProcedure
    .input(z.object({ username: z.string().min(1), password: z.string().min(1) }))
    .mutation(({ ctx, input }) => {
      const user = ctx.db
        .select()
        .from(users)
        .where(eq(users.username, input.username.toLowerCase().trim()))
        .get();
      if (!user || !verifyPassword(input.password, user.passwordHash)) {
        throw new TRPCError({ code: "UNAUTHORIZED", message: "invalid_credentials" });
      }
      const token = signSession(user.id, getSessionSecret(), ctx.now());
      ctx.res.cookie(SESSION_COOKIE, token, {
        httpOnly: true,
        sameSite: "lax",
        maxAge: 7 * 24 * 60 * 60 * 1000,
        path: "/",
      });
      return sanitizeUser(user);
    }),

  logout: publicProcedure.mutation(({ ctx }) => {
    ctx.res.clearCookie(SESSION_COOKIE, { path: "/" });
    return { ok: true };
  }),

  createUser: adminProcedure
    .input(
      z.object({
        username: z
          .string()
          .min(3)
          .max(30)
          .regex(/^[a-z0-9_-]+$/, "username_invalid"),
        password: z.string().min(8).max(100),
        displayName: z.string().min(1).max(50),
        role: z.enum(["admin", "commander"]),
      }),
    )
    .mutation(({ ctx, input }) => {
      const existing = ctx.db
        .select()
        .from(users)
        .where(eq(users.username, input.username))
        .get();
      if (existing) {
        throw new TRPCError({ code: "CONFLICT", message: "username_taken" });
      }
      const inserted = ctx.db
        .insert(users)
        .values({
          username: input.username,
          passwordHash: hashPassword(input.password),
          displayName: input.displayName,
          role: input.role,
          createdAt: ctx.now(),
        })
        .run();
      const user = ctx.db
        .select()
        .from(users)
        .where(eq(users.id, Number(inserted.lastInsertRowid)))
        .get()!;
      return sanitizeUser(user);
    }),
});

const buildingRouter = router({
  list: protectedProcedure.query(({ ctx }) => {
    const rows =
      ctx.user.role === "admin"
        ? ctx.db.select().from(buildings).orderBy(desc(buildings.createdAt)).all()
        : ctx.db
            .select()
            .from(buildings)
            .where(eq(buildings.ownerId, ctx.user.id))
            .orderBy(desc(buildings.createdAt))
            .all();
    return rows.map((b) => {
      const zoneRows = ctx.db
        .select({ state: zones.currentState, n: count() })
        .from(zones)
        .where(eq(zones.buildingId, b.id))
        .groupBy(zones.currentState)
        .all();
      const zonesTotal = zoneRows.reduce((acc, r) => acc + r.n, 0);
      const needsCheck = zoneRows.find((r) => r.state === "needs_check")?.n ?? 0;
      return { ...b, zonesTotal, needsCheck };
    });
  }),

  create: protectedProcedure
    .input(
      z.object({
        name: z.string().min(1).max(100),
        description: z.string().max(500).optional(),
        floorPlanUrl: z
          .string()
          .max(500_000)
          .refine(
            (s) =>
              s === "" ||
              /^https?:\/\//.test(s) ||
              s.startsWith("data:image/"),
            { message: "floor_plan_url_invalid" },
          )
          .optional(),
      }),
    )
    .mutation(({ ctx, input }) => {
      const now = ctx.now();
      const inserted = ctx.db
        .insert(buildings)
        .values({
          ownerId: ctx.user.id,
          name: input.name,
          description: input.description ?? null,
          floorPlanUrl: input.floorPlanUrl || null,
          createdAt: now,
          updatedAt: now,
        })
        .run();
      const buildingId = Number(inserted.lastInsertRowid);
      logEvent(ctx.db, {
        buildingId,
        eventType: "building_created",
        payload: { name: input.name },
        source: "manual",
        createdBy: ctx.user.id,
        now,
      });
      return ctx.db.select().from(buildings).where(eq(buildings.id, buildingId)).get()!;
    }),

  get: protectedProcedure
    .input(z.object({ id: z.number().int().positive() }))
    .query(({ ctx, input }) => {
      const building = requireBuilding(ctx, input.id);
      sweepOffline(ctx.db, building.id, ctx.now());
      const zoneRows = ctx.db
        .select()
        .from(zones)
        .where(eq(zones.buildingId, building.id))
        .orderBy(zones.priority, zones.name)
        .all();
      const sensorRows = ctx.db
        .select()
        .from(sensors)
        .where(eq(sensors.buildingId, building.id))
        .all()
        .map(({ deviceKeyHash: _omit, ...rest }) => rest);
      return { building, zones: zoneRows, sensors: sensorRows };
    }),
});

const zoneRouter = router({
  create: protectedProcedure
    .input(
      z
        .object({
          buildingId: z.number().int().positive(),
          name: z.string().min(1).max(60),
          label: z.string().max(120).optional(),
          priority: z.number().int().min(1).max(5).default(3),
        })
        .and(zoneGeometrySchema),
    )
    .mutation(({ ctx, input }) => {
      const building = requireBuilding(ctx, input.buildingId);
      const now = ctx.now();
      const inserted = ctx.db
        .insert(zones)
        .values({
          buildingId: building.id,
          name: input.name,
          label: input.label ?? null,
          x: input.x,
          y: input.y,
          width: input.width,
          height: input.height,
          priority: input.priority,
          createdAt: now,
          updatedAt: now,
        })
        .run();
      const zoneId = Number(inserted.lastInsertRowid);
      logEvent(ctx.db, {
        buildingId: building.id,
        zoneId,
        eventType: "zone_created",
        payload: { name: input.name },
        source: "manual",
        createdBy: ctx.user.id,
        now,
      });
      return ctx.db.select().from(zones).where(eq(zones.id, zoneId)).get()!;
    }),
});

const sensorRouter = router({
  create: protectedProcedure
    .input(
      z.object({
        buildingId: z.number().int().positive(),
        zoneId: z.number().int().positive(),
        name: z.string().min(1).max(60),
        sourceType: z.enum(["simulated", "gateway"]).default("simulated"),
      }),
    )
    .mutation(({ ctx, input }) => {
      const building = requireBuilding(ctx, input.buildingId);
      const zone = ctx.db.select().from(zones).where(eq(zones.id, input.zoneId)).get();
      if (!zone || zone.buildingId !== building.id) {
        throw new TRPCError({ code: "NOT_FOUND", message: "zone_not_found" });
      }
      const now = ctx.now();
      const deviceKey = generateDeviceKey();
      const id = generateSensorId();
      ctx.db
        .insert(sensors)
        .values({
          id,
          buildingId: building.id,
          zoneId: zone.id,
          name: input.name,
          sourceType: input.sourceType,
          deviceKeyHash: sha256Hex(deviceKey),
          createdAt: now,
          updatedAt: now,
        })
        .run();
      logEvent(ctx.db, {
        buildingId: building.id,
        zoneId: zone.id,
        sensorId: id,
        eventType: "sensor_created",
        payload: { name: input.name, sourceType: input.sourceType },
        source: "manual",
        createdBy: ctx.user.id,
        now,
      });
      const { deviceKeyHash: _omit, ...sensor } = ctx.db
        .select()
        .from(sensors)
        .where(eq(sensors.id, id))
        .get()!;
      // يُعاد المفتاح مرة واحدة فقط هنا ولا يمكن استرجاعه لاحقًا
      return { sensor, deviceKey };
    }),

  /**
   * استقبال قراءة عبر tRPC (نفس منطق POST /api/ingest).
   * إجراء عام لأن البوابة لا تملك جلسة مستخدم — الحماية عبر مفتاح الجهاز.
   */
  ingestReading: publicProcedure
    .input(z.object({ deviceKey: z.string().optional(), payload: z.unknown() }))
    .mutation(({ ctx, input }) => {
      const outcome = ingestReading(ctx.db, input.payload, input.deviceKey, ctx.now());
      if (!outcome.ok) {
        throw new TRPCError({ code: "BAD_REQUEST", message: outcome.reason });
      }
      return outcome;
    }),
});

const simulationRouter = router({
  emitEvent: protectedProcedure
    .input(
      z.object({
        zoneId: z.number().int().positive(),
        sensorId: z.string().optional(),
        eventType: z.enum(SIMULATION_EVENT_TYPES),
      }),
    )
    .mutation(({ ctx, input }) => {
      const { zone } = requireZone(ctx, input.zoneId);
      let sensor;
      if (input.sensorId) {
        sensor = ctx.db
          .select()
          .from(sensors)
          .where(and(eq(sensors.id, input.sensorId), eq(sensors.zoneId, zone.id)))
          .get();
      } else {
        sensor = ctx.db
          .select()
          .from(sensors)
          .where(and(eq(sensors.zoneId, zone.id), eq(sensors.status, "active")))
          .get() ??
          ctx.db
            .select()
            .from(sensors)
            .where(and(eq(sensors.zoneId, zone.id), eq(sensors.status, "offline")))
            .get();
      }
      if (!sensor) {
        throw new TRPCError({
          code: "PRECONDITION_FAILED",
          message: "no_sensor_in_zone",
        });
      }
      return emitSimulationEvent(ctx.db, {
        zone,
        sensor,
        eventType: input.eventType,
        createdBy: ctx.user.id,
        now: ctx.now(),
      });
    }),

  /**
   * ينشئ مبنى تجريبيًا كاملًا ويشغّل سيناريو العشرين حدثًا الثابت.
   * النتيجة حتمية وتُختبر آليًا.
   */
  runScenario: protectedProcedure.mutation(({ ctx }) => {
    const now = ctx.now();
    const inserted = ctx.db
      .insert(buildings)
      .values({
        ownerId: ctx.user.id,
        name: "مبنى تجريبي — سيناريو محاكاة",
        description:
          "أُنشئ تلقائيًا لتشغيل سيناريو المحاكاة الثابت (20 حدثًا على 4 مناطق). كل بياناته اصطناعية.",
        createdAt: now,
        updatedAt: now,
      })
      .run();
    const buildingId = Number(inserted.lastInsertRowid);
    logEvent(ctx.db, {
      buildingId,
      eventType: "building_created",
      payload: { scenario: true },
      source: "simulation",
      createdBy: ctx.user.id,
      now,
    });

    const zoneIdByKey = new Map<string, number>();
    const sensorIdsByKey = new Map<string, string[]>();
    for (const zoneDef of SCENARIO_ZONES) {
      const zoneInserted = ctx.db
        .insert(zones)
        .values({
          buildingId,
          name: zoneDef.name,
          label: `منطقة ${zoneDef.key}`,
          x: zoneDef.x,
          y: zoneDef.y,
          width: zoneDef.width,
          height: zoneDef.height,
          priority: zoneDef.priority,
          createdAt: now,
          updatedAt: now,
        })
        .run();
      const zoneId = Number(zoneInserted.lastInsertRowid);
      zoneIdByKey.set(zoneDef.key, zoneId);
      const ids: string[] = [];
      for (const sensorName of SCENARIO_SENSORS[zoneDef.key]) {
        const sensorId = generateSensorId();
        ctx.db
          .insert(sensors)
          .values({
            id: sensorId,
            buildingId,
            zoneId,
            name: sensorName,
            sourceType: "simulated",
            deviceKeyHash: sha256Hex(generateDeviceKey()),
            createdAt: now,
            updatedAt: now,
          })
          .run();
        ids.push(sensorId);
      }
      sensorIdsByKey.set(zoneDef.key, ids);
    }

    // توزيع الأحداث على آخر 100 ثانية حتى لا تتجاوز مهلة الاتصال فور الإنشاء
    const stepMs = 5_000;
    const baseTime = now - SCENARIO_EVENTS.length * stepMs;
    SCENARIO_EVENTS.forEach((event, i) => {
      const zoneId = zoneIdByKey.get(event.zone)!;
      const zone = ctx.db.select().from(zones).where(eq(zones.id, zoneId)).get()!;
      const sensorId = sensorIdsByKey.get(event.zone)![event.sensorIndex ?? 0]!;
      const sensor = ctx.db.select().from(sensors).where(eq(sensors.id, sensorId)).get()!;
      emitSimulationEvent(ctx.db, {
        zone,
        sensor,
        eventType: event.event,
        createdBy: ctx.user.id,
        now: baseTime + (i + 1) * stepMs,
      });
    });

    return { buildingId, eventsEmitted: SCENARIO_EVENTS.length };
  }),
});

const incidentRouter = router({
  list: protectedProcedure
    .input(
      z.object({
        buildingId: z.number().int().positive(),
        status: z.enum(["open", "acknowledged"]).optional(),
        zoneId: z.number().int().positive().optional(),
      }),
    )
    .query(({ ctx, input }) => {
      requireBuilding(ctx, input.buildingId);
      const conditions = [eq(incidents.buildingId, input.buildingId)];
      if (input.status) conditions.push(eq(incidents.status, input.status));
      if (input.zoneId) conditions.push(eq(incidents.zoneId, input.zoneId));
      return ctx.db
        .select({
          incident: incidents,
          zoneName: zones.name,
        })
        .from(incidents)
        .innerJoin(zones, eq(incidents.zoneId, zones.id))
        .where(and(...conditions))
        .orderBy(desc(incidents.lastDetectedAt))
        .all()
        .map((r) => ({ ...r.incident, zoneName: r.zoneName }));
    }),

  acknowledge: protectedProcedure
    .input(
      z.object({
        incidentId: z.number().int().positive(),
        note: z.string().max(500).optional(),
      }),
    )
    .mutation(({ ctx, input }) => {
      const incident = ctx.db
        .select()
        .from(incidents)
        .where(eq(incidents.id, input.incidentId))
        .get();
      if (!incident) {
        throw new TRPCError({ code: "NOT_FOUND", message: "incident_not_found" });
      }
      requireBuilding(ctx, incident.buildingId);
      if (incident.status === "acknowledged") {
        throw new TRPCError({ code: "BAD_REQUEST", message: "already_acknowledged" });
      }
      const now = ctx.now();
      ctx.db
        .update(incidents)
        .set({
          status: "acknowledged",
          acknowledgedBy: ctx.user.id,
          acknowledgedAt: now,
          notes: input.note ?? null,
        })
        .where(eq(incidents.id, incident.id))
        .run();
      logEvent(ctx.db, {
        buildingId: incident.buildingId,
        zoneId: incident.zoneId,
        eventType: "incident_acknowledged",
        payload: { incidentId: incident.id, hasNote: Boolean(input.note) },
        source: "manual",
        createdBy: ctx.user.id,
        now,
      });
      return ctx.db.select().from(incidents).where(eq(incidents.id, incident.id)).get()!;
    }),
});

const eventLogRouter = router({
  list: protectedProcedure
    .input(
      z.object({
        buildingId: z.number().int().positive(),
        zoneId: z.number().int().positive().optional(),
        sensorId: z.string().optional(),
        eventType: z.enum(EVENT_TYPES).optional(),
        source: z.enum(EVENT_SOURCES).optional(),
        from: z.number().int().optional(),
        to: z.number().int().optional(),
        limit: z.number().int().min(1).max(100).default(30),
        offset: z.number().int().min(0).default(0),
      }),
    )
    .query(({ ctx, input }) => {
      requireBuilding(ctx, input.buildingId);
      const conditions = [eq(eventLog.buildingId, input.buildingId)];
      if (input.zoneId) conditions.push(eq(eventLog.zoneId, input.zoneId));
      if (input.sensorId) conditions.push(eq(eventLog.sensorId, input.sensorId));
      if (input.eventType) conditions.push(eq(eventLog.eventType, input.eventType));
      if (input.source) conditions.push(eq(eventLog.source, input.source));
      if (input.from != null) conditions.push(gte(eventLog.createdAt, input.from));
      if (input.to != null) conditions.push(lte(eventLog.createdAt, input.to));
      const where = and(...conditions);

      const [totalRow] = ctx.db
        .select({ n: count() })
        .from(eventLog)
        .where(where)
        .all();
      const items = ctx.db
        .select()
        .from(eventLog)
        .where(where)
        .orderBy(desc(eventLog.createdAt), desc(eventLog.id))
        .limit(input.limit)
        .offset(input.offset)
        .all();
      return { items, total: totalRow?.n ?? 0 };
    }),
});

const dashboardRouter = router({
  summary: protectedProcedure
    .input(z.object({ buildingId: z.number().int().positive() }))
    .query(({ ctx, input }) => {
      const building = requireBuilding(ctx, input.buildingId);
      const now = ctx.now();
      sweepOffline(ctx.db, building.id, now);

      const zoneRows = ctx.db
        .select()
        .from(zones)
        .where(eq(zones.buildingId, building.id))
        .all();

      const byState = Object.fromEntries(ZONE_STATES.map((s) => [s, 0])) as Record<
        ZoneState,
        number
      >;
      for (const zone of zoneRows) byState[zone.currentState] += 1;

      const needsCheckZones = zoneRows
        .filter((zone) => zone.currentState === "needs_check")
        .sort(
          (a, b) => a.priority - b.priority || (b.stateConfidence - a.stateConfidence),
        )
        .map((zone) => ({
          id: zone.id,
          name: zone.name,
          priority: zone.priority,
          confidence: zone.stateConfidence,
          stateChangedAt: zone.stateChangedAt,
        }));

      const sensorRows = ctx.db
        .select({ status: sensors.status, n: count() })
        .from(sensors)
        .where(eq(sensors.buildingId, building.id))
        .groupBy(sensors.status)
        .all();
      const sensorsTotal = sensorRows.reduce((acc, r) => acc + r.n, 0);
      const sensorsOffline = sensorRows.find((r) => r.status === "offline")?.n ?? 0;

      const [openIncidentsRow] = ctx.db
        .select({ n: count() })
        .from(incidents)
        .where(
          and(eq(incidents.buildingId, building.id), eq(incidents.status, "open")),
        )
        .all();

      const [lastEventRow] = ctx.db
        .select({ t: max(eventLog.createdAt) })
        .from(eventLog)
        .where(eq(eventLog.buildingId, building.id))
        .all();

      return {
        zonesTotal: zoneRows.length,
        byState,
        needsCheckZones,
        sensorsTotal,
        sensorsOffline,
        openIncidents: openIncidentsRow?.n ?? 0,
        lastUpdateAt: lastEventRow?.t ?? null,
        serverNow: now,
      };
    }),
});

export const appRouter = router({
  auth: authRouter,
  building: buildingRouter,
  zone: zoneRouter,
  sensor: sensorRouter,
  simulation: simulationRouter,
  incident: incidentRouter,
  eventLog: eventLogRouter,
  dashboard: dashboardRouter,
});

export type AppRouter = typeof appRouter;
