import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import { count } from "drizzle-orm";
import path from "node:path";
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import * as schema from "../drizzle/schema";
import { hashPassword } from "./auth";

export { schema };

const MIGRATIONS_FOLDER = fileURLToPath(new URL("../drizzle/migrations", import.meta.url));

export type DB = ReturnType<typeof createDb>;

/**
 * ينشئ اتصال SQLite ويطبق الهجرات.
 * قاعدة بيانات ملفية مضمّنة = تشغيل محلي كامل دون خدمات خارجية،
 * وهو ما يخدم متطلب العمل عند انقطاع الإنترنت.
 */
export function createDb(file = process.env.DB_FILE ?? "data/rescuemesh.db") {
  if (file !== ":memory:") {
    fs.mkdirSync(path.dirname(path.resolve(file)), { recursive: true });
  }
  const sqlite = new Database(file);
  sqlite.pragma("journal_mode = WAL");
  sqlite.pragma("foreign_keys = ON");
  const db = drizzle(sqlite, { schema });
  migrate(db, { migrationsFolder: MIGRATIONS_FOLDER });
  return db;
}

/**
 * يزرع مستخدم مشرف أولي إذا كانت قاعدة البيانات فارغة.
 * كلمة المرور من SEED_ADMIN_PASSWORD أو قيمة تطوير افتراضية موثقة في README.
 */
export function seedAdmin(db: DB): void {
  const [row] = db.select({ n: count() }).from(schema.users).all();
  if (row && row.n > 0) return;
  const password = process.env.SEED_ADMIN_PASSWORD ?? "admin1234";
  db.insert(schema.users)
    .values({
      username: "admin",
      passwordHash: hashPassword(password),
      displayName: "مشرف النظام",
      role: "admin",
      createdAt: Date.now(),
    })
    .run();
  console.log(
    `[rescuemesh] أُنشئ مستخدم مشرف أولي: admin / ${
      process.env.SEED_ADMIN_PASSWORD ? "(كلمة المرور من SEED_ADMIN_PASSWORD)" : password
    } — غيّر كلمة المرور في أي بيئة غير تجريبية.`,
  );
}
