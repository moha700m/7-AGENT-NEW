import { useState, type FormEvent } from "react";
import { errorText, trpc } from "../lib/trpc";
import { Button, ErrorBox, Field, Input, Modal, Select } from "./ui";

const PRIORITY_LABELS: Record<number, string> = {
  1: "1 — قصوى",
  2: "2 — عالية",
  3: "3 — متوسطة",
  4: "4 — منخفضة",
  5: "5 — دنيا",
};

/** إضافة منطقة بإحداثيات نسبية مع معاينة حية لموضعها في المخطط */
export function CreateZoneModal({
  open,
  onClose,
  buildingId,
  onCreated,
}: {
  open: boolean;
  onClose: () => void;
  buildingId: number;
  onCreated: () => void;
}) {
  const [name, setName] = useState("");
  const [label, setLabel] = useState("");
  const [priority, setPriority] = useState(3);
  const [geometry, setGeometry] = useState({ x: 10, y: 10, width: 30, height: 25 });

  const create = trpc.zone.create.useMutation({
    onSuccess: () => {
      onCreated();
      closeAll();
    },
  });

  function closeAll() {
    setName("");
    setLabel("");
    setPriority(3);
    setGeometry({ x: 10, y: 10, width: 30, height: 25 });
    create.reset();
    onClose();
  }

  function submit(e: FormEvent) {
    e.preventDefault();
    create.mutate({ buildingId, name, label: label || undefined, priority, ...geometry });
  }

  const outOfBounds =
    geometry.x + geometry.width > 100 || geometry.y + geometry.height > 100;

  function geometryInput(key: keyof typeof geometry, labelText: string) {
    return (
      <Field label={labelText}>
        <Input
          type="number"
          min={0}
          max={100}
          step={1}
          value={geometry[key]}
          onChange={(e) =>
            setGeometry((g) => ({ ...g, [key]: Number(e.target.value) }))
          }
          required
        />
      </Field>
    );
  }

  return (
    <Modal open={open} onClose={closeAll} title="إضافة منطقة" wide>
      <form onSubmit={submit} className="grid gap-4 md:grid-cols-2">
        <div className="space-y-4">
          <Field label="اسم المنطقة">
            <Input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="مثال: الغرفة 1"
              required
              maxLength={60}
            />
          </Field>
          <Field label="وصف قصير (اختياري)">
            <Input
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              placeholder="مثال: الطابق الأرضي — الجهة الشمالية"
              maxLength={120}
            />
          </Field>
          <Field label="أولوية التفتيش">
            <Select value={priority} onChange={(e) => setPriority(Number(e.target.value))}>
              {[1, 2, 3, 4, 5].map((p) => (
                <option key={p} value={p}>
                  {PRIORITY_LABELS[p]}
                </option>
              ))}
            </Select>
          </Field>
          <div className="grid grid-cols-2 gap-3">
            {geometryInput("x", "س (من اليسار) ٪")}
            {geometryInput("y", "ص (من الأعلى) ٪")}
            {geometryInput("width", "العرض ٪")}
            {geometryInput("height", "الارتفاع ٪")}
          </div>
        </div>

        <div className="space-y-2">
          <p className="text-xs font-medium text-slate-400">معاينة الموضع في المخطط</p>
          <div
            className="plan-grid relative aspect-[4/3] w-full rounded-lg border border-line bg-surface-900"
            dir="ltr"
            aria-hidden
          >
            <div
              className={`absolute rounded-md border-2 ${
                outOfBounds
                  ? "border-rose-500 bg-rose-500/20"
                  : "border-sky-500/70 bg-sky-500/15"
              }`}
              style={{
                left: `${Math.min(geometry.x, 100)}%`,
                top: `${Math.min(geometry.y, 100)}%`,
                width: `${Math.min(geometry.width, 100)}%`,
                height: `${Math.min(geometry.height, 100)}%`,
              }}
            />
          </div>
          {outOfBounds && (
            <ErrorBox message="المنطقة تتجاوز حدود المخطط (المجموع يجب ألا يتعدى 100٪)" />
          )}
          {create.error && <ErrorBox message={errorText(create.error)} />}
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="ghost" onClick={closeAll}>
              إلغاء
            </Button>
            <Button
              type="submit"
              variant="primary"
              loading={create.isPending}
              disabled={outOfBounds}
            >
              إضافة المنطقة
            </Button>
          </div>
        </div>
      </form>
    </Modal>
  );
}
