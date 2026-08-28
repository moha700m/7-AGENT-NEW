import crypto from "node:crypto";

/**
 * مصادقة خفيفة بدون اعتماديات خارجية:
 * - كلمات المرور: scrypt مع ملح عشوائي.
 * - الجلسات: توكن موقّع HMAC-SHA256 في كوكي HttpOnly.
 * - مفاتيح الأجهزة: تُخزن sha256 فقط، ولا يُخزن المفتاح الصريح أبدًا.
 */

export const SESSION_COOKIE = "rm_session";
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

const DEV_SECRET = "rescuemesh-dev-secret-change-me";

export function getSessionSecret(): string {
  const secret = process.env.SESSION_SECRET;
  if (!secret) {
    if (process.env.NODE_ENV === "production") {
      console.warn(
        "[rescuemesh] تحذير: SESSION_SECRET غير مضبوط في الإنتاج — يُستخدم سر تطوير افتراضي.",
      );
    }
    return DEV_SECRET;
  }
  return secret;
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const hash = crypto.scryptSync(password, salt, 32).toString("hex");
  return `s2:${salt}:${hash}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const parts = stored.split(":");
  if (parts.length !== 3 || parts[0] !== "s2") return false;
  const [, salt, expected] = parts as [string, string, string];
  const actual = crypto.scryptSync(password, salt, 32).toString("hex");
  const a = Buffer.from(actual, "hex");
  const b = Buffer.from(expected, "hex");
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function hmac(payload: string, secret: string): string {
  return crypto.createHmac("sha256", secret).update(payload).digest("base64url");
}

export function signSession(userId: number, secret: string, now = Date.now()): string {
  const payload = Buffer.from(
    JSON.stringify({ uid: userId, exp: now + SESSION_TTL_MS }),
  ).toString("base64url");
  return `${payload}.${hmac(payload, secret)}`;
}

export function verifySession(
  token: string | undefined,
  secret: string,
  now = Date.now(),
): number | null {
  if (!token) return null;
  const dot = token.lastIndexOf(".");
  if (dot <= 0) return null;
  const payload = token.slice(0, dot);
  const sig = token.slice(dot + 1);
  const expected = hmac(payload, secret);
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expected);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }
  try {
    const data = JSON.parse(Buffer.from(payload, "base64url").toString());
    if (typeof data.uid !== "number" || typeof data.exp !== "number") return null;
    if (data.exp < now) return null;
    return data.uid;
  } catch {
    return null;
  }
}

export function parseCookies(header: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!header) return out;
  for (const part of header.split(";")) {
    const eq = part.indexOf("=");
    if (eq === -1) continue;
    const key = part.slice(0, eq).trim();
    const value = part.slice(eq + 1).trim();
    if (key) out[key] = decodeURIComponent(value);
  }
  return out;
}

export function sha256Hex(value: string): string {
  return crypto.createHash("sha256").update(value).digest("hex");
}

/** يولّد مفتاح جهاز يُعرض مرة واحدة فقط عند الإنشاء */
export function generateDeviceKey(): string {
  return `rmk_${crypto.randomBytes(16).toString("hex")}`;
}

export function generateSensorId(): string {
  return `sensor-${crypto.randomBytes(3).toString("hex")}`;
}
