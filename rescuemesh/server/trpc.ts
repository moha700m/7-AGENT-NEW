import { initTRPC, TRPCError } from "@trpc/server";
import type { CreateExpressContextOptions } from "@trpc/server/adapters/express";
import { eq } from "drizzle-orm";
import type { DB } from "./db";
import { schema } from "./db";
import {
  SESSION_COOKIE,
  getSessionSecret,
  parseCookies,
  verifySession,
} from "./auth";
import type { User } from "../drizzle/schema";

export interface AppContext {
  db: DB;
  user: User | null;
  req: CreateExpressContextOptions["req"];
  res: CreateExpressContextOptions["res"];
  /** مصدر الوقت — قابل للحقن في الاختبارات */
  now: () => number;
}

export function createContextFactory(db: DB, now: () => number = Date.now) {
  const secret = getSessionSecret();
  return function createContext({ req, res }: CreateExpressContextOptions): AppContext {
    const cookies = parseCookies(req.headers.cookie);
    const uid = verifySession(cookies[SESSION_COOKIE], secret, now());
    const user =
      uid != null
        ? (db.select().from(schema.users).where(eq(schema.users.id, uid)).get() ?? null)
        : null;
    return { db, user, req, res, now };
  };
}

const t = initTRPC.context<AppContext>().create();

export const router = t.router;
export const createCallerFactory = t.createCallerFactory;
export const publicProcedure = t.procedure;

export const protectedProcedure = t.procedure.use(({ ctx, next }) => {
  if (!ctx.user) {
    throw new TRPCError({ code: "UNAUTHORIZED", message: "unauthorized" });
  }
  return next({ ctx: { ...ctx, user: ctx.user } });
});

export const adminProcedure = protectedProcedure.use(({ ctx, next }) => {
  if (ctx.user.role !== "admin") {
    throw new TRPCError({ code: "FORBIDDEN", message: "admin_only" });
  }
  return next();
});
