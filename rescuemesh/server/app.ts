import express, {
  type NextFunction,
  type Request,
  type Response,
} from "express";
import { createExpressMiddleware } from "@trpc/server/adapters/express";
import type { DB } from "./db";
import { appRouter } from "./routers";
import { createContextFactory } from "./trpc";
import { ingestReading, type IngestRejectReason } from "./ingest";

const REJECT_STATUS: Record<IngestRejectReason, number> = {
  invalid_payload: 400,
  unknown_sensor: 404,
  sensor_disabled: 403,
  invalid_device_key: 401,
  clock_skew: 400,
  replay_detected: 409,
};

/**
 * ينشئ تطبيق Express بكل مسارات الـ API.
 * لا يتضمن تقديم ملفات الواجهة — تلك مسؤولية index.ts حسب بيئة التشغيل.
 */
export function createApp(db: DB, now: () => number = Date.now) {
  const app = express();
  app.disable("x-powered-by");
  app.use(express.json({ limit: "256kb" }));

  // JSON غير صالح من بوابة أو عميل → 400 واضح بدل انهيار الطلب
  app.use((err: unknown, _req: Request, res: Response, next: NextFunction) => {
    if (
      err &&
      typeof err === "object" &&
      "type" in err &&
      (err as { type?: string }).type === "entity.parse.failed"
    ) {
      res.status(400).json({ ok: false, reason: "invalid_json" });
      return;
    }
    next(err);
  });

  app.get("/api/health", (_req, res) => {
    res.json({ ok: true, service: "rescuemesh", time: new Date(now()).toISOString() });
  });

  /**
   * مسار استقبال البوابة المحلية:
   * POST /api/ingest مع Authorization: Bearer <deviceKey> وجسم JSON بعقد القراءة.
   */
  app.post("/api/ingest", (req, res) => {
    const auth = req.headers.authorization;
    const deviceKey = auth?.startsWith("Bearer ") ? auth.slice(7) : undefined;
    const outcome = ingestReading(db, req.body, deviceKey, now());
    if (!outcome.ok) {
      res.status(REJECT_STATUS[outcome.reason]).json({ ok: false, reason: outcome.reason });
      return;
    }
    res.json({
      ok: true,
      sensorId: outcome.sensorId,
      zoneId: outcome.zoneId,
      state: outcome.result.newState,
      stateChanged: outcome.result.stateChanged,
      lowQuality: outcome.result.lowQuality,
    });
  });

  app.use(
    "/api/trpc",
    createExpressMiddleware({
      router: appRouter,
      createContext: createContextFactory(db, now),
    }),
  );

  return app;
}
