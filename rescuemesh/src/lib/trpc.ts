import { createTRPCReact } from "@trpc/react-query";
import type { AppRouter } from "../../server/routers";

export const trpc = createTRPCReact<AppRouter>();

/** يستخرج رسالة الخطأ من أخطاء tRPC ويحوّل الرموز المعروفة إلى العربية */
const ERROR_MESSAGES: Record<string, string> = {
  unauthorized: "يلزم تسجيل الدخول",
  invalid_credentials: "اسم المستخدم أو كلمة المرور غير صحيحة",
  admin_only: "هذه العملية متاحة للمشرف فقط",
  building_not_found: "المبنى غير موجود أو لا تملك صلاحية الوصول إليه",
  zone_not_found: "المنطقة غير موجودة",
  incident_not_found: "الحادث غير موجود",
  no_sensor_in_zone: "لا توجد وحدة استشعار في هذه المنطقة — أضف وحدة أولًا",
  already_acknowledged: "تم تأكيد استلام هذا الحادث مسبقًا",
  username_taken: "اسم المستخدم مستخدم مسبقًا",
  zone_out_of_bounds: "إحداثيات المنطقة تتجاوز حدود المخطط (0–100)",
  invalid_payload: "القراءة مرفوضة: البيانات غير مكتملة أو خارج النطاق",
  unknown_sensor: "جهاز غير معروف",
  invalid_device_key: "مفتاح الجهاز غير صحيح",
  replay_detected: "قراءة مكررة (تسلسل قديم)",
  clock_skew: "وقت القراءة غير منطقي",
  sensor_disabled: "الجهاز معطّل",
};

export function errorText(error: unknown): string {
  const message =
    error && typeof error === "object" && "message" in error
      ? String((error as { message: unknown }).message)
      : "";
  if (ERROR_MESSAGES[message]) return ERROR_MESSAGES[message];
  if (message.includes("zone_out_of_bounds")) return ERROR_MESSAGES.zone_out_of_bounds!;
  try {
    // أخطاء Zod تصل كمصفوفة JSON
    const parsed = JSON.parse(message);
    if (Array.isArray(parsed) && parsed[0]?.message) {
      const inner = String(parsed[0].message);
      return ERROR_MESSAGES[inner] ?? "مدخلات غير صالحة — راجع القيم";
    }
  } catch {
    /* ليس JSON */
  }
  return message || "حدث خطأ غير متوقع";
}
