import { useMemo, useState, type FormEvent } from "react";
import { Copy, KeyRound, Plus, RadioTower } from "lucide-react";
import type { Sensor, Zone } from "../../drizzle/schema";
import { formatRelative } from "../lib/format";
import { errorText, trpc } from "../lib/trpc";
import {
  Button,
  Chip,
  EmptyState,
  ErrorBox,
  Field,
  Input,
  Modal,
  Select,
} from "./ui";

export function SensorsPanel({
  buildingId,
  zones,
  sensors,
  onChanged,
}: {
  buildingId: number;
  zones: Zone[];
  sensors: Omit<Sensor, "deviceKeyHash">[];
  onChanged: () => void;
}) {
  const [createOpen, setCreateOpen] = useState(false);
  const zoneNames = useMemo(() => new Map(zones.map((z) => [z.id, z.name])), [zones]);

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs text-slate-400">
          {sensors.length} وحدة استشعار في هذا المبنى
        </p>
        <Button
          variant="secondary"
          onClick={() => setCreateOpen(true)}
          disabled={zones.length === 0}
          title={zones.length === 0 ? "أضف منطقة أولًا" : undefined}
        >
          <Plus className="size-4" aria-hidden />
          إضافة جهاز
        </Button>
      </div>

      {sensors.length === 0 && (
        <EmptyState
          icon={<RadioTower className="size-7 text-slate-600" aria-hidden />}
          text="لا توجد أجهزة بعد. أضف وحدة استشعار لمنطقة لبدء استقبال القراءات أو المحاكاة."
        />
      )}

      <ul className="panel-scroll max-h-[420px] space-y-2 overflow-y-auto pe-1">
        {sensors.map((sensor) => (
          <li
            key={sensor.id}
            className="flex items-center justify-between gap-2 rounded-lg border border-line/70 bg-surface-900/60 px-3 py-2.5"
          >
            <div className="min-w-0">
              <p className="truncate text-sm font-medium text-slate-100">
                {sensor.name}
                <span className="ms-2 font-mono text-[10px] text-slate-500" dir="ltr">
                  {sensor.id}
                </span>
              </p>
              <p className="mt-0.5 text-[11px] text-slate-500">
                {zoneNames.get(sensor.zoneId) ?? "منطقة محذوفة"} ·{" "}
                {sensor.lastSeenAt
                  ? `آخر اتصال ${formatRelative(sensor.lastSeenAt)}`
                  : "لم يُستلم أي اتصال بعد"}
              </p>
            </div>
            <div className="flex shrink-0 flex-col items-end gap-1">
              <Chip tone={sensor.sourceType === "gateway" ? "sky" : "violet"}>
                {sensor.sourceType === "gateway" ? "بوابة فعلية" : "محاكاة"}
              </Chip>
              <Chip
                tone={
                  sensor.status === "active"
                    ? "emerald"
                    : sensor.status === "offline"
                      ? "slate"
                      : "rose"
                }
              >
                {sensor.status === "active"
                  ? "نشط"
                  : sensor.status === "offline"
                    ? "غير متصل"
                    : "معطّل"}
              </Chip>
            </div>
          </li>
        ))}
      </ul>

      <CreateSensorModal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        buildingId={buildingId}
        zones={zones}
        onCreated={onChanged}
      />
    </div>
  );
}

function CreateSensorModal({
  open,
  onClose,
  buildingId,
  zones,
  onCreated,
}: {
  open: boolean;
  onClose: () => void;
  buildingId: number;
  zones: Zone[];
  onCreated: () => void;
}) {
  const [name, setName] = useState("");
  const [zoneId, setZoneId] = useState<number | "">("");
  const [sourceType, setSourceType] = useState<"simulated" | "gateway">("simulated");
  const [created, setCreated] = useState<{ sensorId: string; deviceKey: string } | null>(
    null,
  );
  const [copied, setCopied] = useState(false);

  const create = trpc.sensor.create.useMutation({
    onSuccess: (data) => {
      setCreated({ sensorId: data.sensor.id, deviceKey: data.deviceKey });
      onCreated();
    },
  });

  function submit(e: FormEvent) {
    e.preventDefault();
    if (zoneId === "") return;
    create.mutate({ buildingId, zoneId, name, sourceType });
  }

  function closeAll() {
    setCreated(null);
    setName("");
    setZoneId("");
    setSourceType("simulated");
    setCopied(false);
    create.reset();
    onClose();
  }

  const curlExample = created
    ? [
        `curl -X POST http://localhost:3000/api/ingest \\`,
        `  -H "Authorization: Bearer ${created.deviceKey}" \\`,
        `  -H "Content-Type: application/json" \\`,
        `  -d '{"sensorId":"${created.sensorId}","observedAt":"${new Date().toISOString()}","signalQuality":0.86,"motionScore":0.64,"presenceScore":0.71,"mode":"live","sequence":1}'`,
      ].join("\n")
    : "";

  return (
    <Modal
      open={open}
      onClose={closeAll}
      title={created ? "مفتاح الجهاز — يُعرض مرة واحدة" : "إضافة وحدة استشعار"}
      wide={Boolean(created)}
    >
      {!created ? (
        <form onSubmit={submit} className="space-y-4">
          <Field label="اسم الجهاز">
            <Input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="مثال: حساس الممر الشرقي"
              required
              maxLength={60}
            />
          </Field>
          <Field label="المنطقة">
            <Select
              value={zoneId}
              onChange={(e) => setZoneId(e.target.value ? Number(e.target.value) : "")}
              required
            >
              <option value="">اختر منطقة…</option>
              {zones.map((z) => (
                <option key={z.id} value={z.id}>
                  {z.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field
            label="نوع المصدر"
            hint="اختر «بوابة فعلية» إن كان الجهاز سيرسل قراءات حقيقية عبر /api/ingest"
          >
            <Select
              value={sourceType}
              onChange={(e) => setSourceType(e.target.value as "simulated" | "gateway")}
            >
              <option value="simulated">محاكاة (للاختبار من الواجهة)</option>
              <option value="gateway">بوابة فعلية (استقبال قراءات موثقة)</option>
            </Select>
          </Field>
          {create.error && <ErrorBox message={errorText(create.error)} />}
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={closeAll}>
              إلغاء
            </Button>
            <Button type="submit" variant="primary" loading={create.isPending}>
              إنشاء الجهاز
            </Button>
          </div>
        </form>
      ) : (
        <div className="space-y-4">
          <div className="flex items-start gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2.5">
            <KeyRound className="mt-0.5 size-4 shrink-0 text-amber-300" aria-hidden />
            <p className="text-xs leading-5 text-amber-200">
              احفظ هذا المفتاح الآن. يخزن الخادم بصمة (hash) فقط ولن يستطيع عرض المفتاح
              مرة أخرى. يُستخدم في ترويسة Authorization عند إرسال القراءات.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <code
              dir="ltr"
              className="flex-1 overflow-x-auto rounded-lg border border-line bg-surface-950 px-3 py-2 font-mono text-xs text-emerald-300"
            >
              {created.deviceKey}
            </code>
            <Button
              variant="secondary"
              onClick={() => {
                navigator.clipboard.writeText(created.deviceKey);
                setCopied(true);
              }}
            >
              <Copy className="size-4" aria-hidden />
              {copied ? "نُسخ" : "نسخ"}
            </Button>
          </div>
          <div>
            <p className="mb-1.5 text-xs font-medium text-slate-400">
              مثال إرسال قراءة من البوابة المحلية:
            </p>
            <pre
              dir="ltr"
              className="overflow-x-auto rounded-lg border border-line bg-surface-950 px-3 py-2 font-mono text-[11px] leading-5 text-slate-300"
            >
              {curlExample}
            </pre>
          </div>
          <div className="flex justify-end">
            <Button variant="primary" onClick={closeAll}>
              تم — أغلق
            </Button>
          </div>
        </div>
      )}
    </Modal>
  );
}
