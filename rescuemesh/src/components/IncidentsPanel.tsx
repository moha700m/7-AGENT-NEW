import { useState } from "react";
import { BellRing, CheckCheck } from "lucide-react";
import { formatConfidence, formatDateTime, formatRelative } from "../lib/format";
import { errorText, trpc } from "../lib/trpc";
import {
  Button,
  Chip,
  EmptyState,
  ErrorBox,
  Field,
  LoadingRows,
  Modal,
  Select,
  Textarea,
} from "./ui";

export function IncidentsPanel({
  buildingId,
  onChanged,
}: {
  buildingId: number;
  onChanged: () => void;
}) {
  const [statusFilter, setStatusFilter] = useState<"" | "open" | "acknowledged">("");
  const [ackTarget, setAckTarget] = useState<number | null>(null);
  const [note, setNote] = useState("");
  const utils = trpc.useUtils();

  const incidents = trpc.incident.list.useQuery(
    { buildingId, status: statusFilter || undefined },
    { refetchInterval: 4000 },
  );

  const acknowledge = trpc.incident.acknowledge.useMutation({
    onSuccess: () => {
      utils.incident.list.invalidate();
      setAckTarget(null);
      setNote("");
      onChanged();
    },
  });

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs leading-5 text-slate-400">
          الحوادث مؤشرات محتملة تحتاج إلى تحقق ميداني — وليست تأكيدًا لوجود أشخاص.
        </p>
        <Select
          aria-label="فلترة حسب الحالة"
          className="w-36 shrink-0"
          value={statusFilter}
          onChange={(e) =>
            setStatusFilter(e.target.value as "" | "open" | "acknowledged")
          }
        >
          <option value="">الكل</option>
          <option value="open">مفتوحة</option>
          <option value="acknowledged">مؤكدة الاستلام</option>
        </Select>
      </div>

      {incidents.isLoading && <LoadingRows rows={3} />}
      {incidents.error && <ErrorBox message={errorText(incidents.error)} />}
      {incidents.data && incidents.data.length === 0 && (
        <EmptyState
          icon={<BellRing className="size-7 text-slate-600" aria-hidden />}
          text="لا توجد حوادث مطابقة"
        />
      )}

      <ul className="panel-scroll max-h-[420px] space-y-2 overflow-y-auto pe-1">
        {incidents.data?.map((incident) => (
          <li
            key={incident.id}
            className="rounded-lg border border-amber-500/30 bg-amber-500/5 px-3 py-2.5"
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <p className="text-sm font-semibold text-slate-100">
                  مؤشر محتمل في «{incident.zoneName}»
                </p>
                <p className="mt-0.5 text-[11px] text-slate-400">
                  أول رصد {formatDateTime(incident.firstDetectedAt)} · آخر رصد{" "}
                  {formatRelative(incident.lastDetectedAt)} · الثقة{" "}
                  {formatConfidence(incident.confidence)}
                </p>
              </div>
              <div className="flex shrink-0 flex-col items-end gap-1">
                <Chip tone={incident.severity === "high" ? "rose" : "amber"}>
                  {incident.severity === "high" ? "خطورة مرتفعة" : "خطورة متوسطة"}
                </Chip>
                {incident.status === "open" ? (
                  <Chip tone="sky">مفتوح</Chip>
                ) : (
                  <Chip tone="emerald">
                    <CheckCheck className="size-3" aria-hidden />
                    مؤكد الاستلام
                  </Chip>
                )}
              </div>
            </div>

            {incident.status === "open" ? (
              <div className="mt-2">
                <Button
                  variant="amber"
                  onClick={() => setAckTarget(incident.id)}
                  className="text-xs"
                >
                  تأكيد الاستلام وإسناد التحقق
                </Button>
              </div>
            ) : (
              incident.notes && (
                <p className="mt-2 rounded-md bg-surface-900/60 px-2.5 py-1.5 text-xs leading-5 text-slate-300">
                  ملاحظة: {incident.notes}
                </p>
              )
            )}
          </li>
        ))}
      </ul>

      <Modal
        open={ackTarget != null}
        onClose={() => setAckTarget(null)}
        title="تأكيد استلام الحادث"
      >
        <div className="space-y-4">
          <p className="text-xs leading-5 text-slate-400">
            التأكيد يعني أن قائد العملية اطلع على المؤشر وسيوجه فريقًا للتحقق الميداني.
            لا يغيّر التأكيد حالة المنطقة على الخريطة.
          </p>
          <Field label="ملاحظة (اختياري)">
            <Textarea
              value={note}
              onChange={(e) => setNote(e.target.value)}
              rows={3}
              maxLength={500}
              placeholder="مثال: أُسند التحقق إلى الفريق «ب» — الدخول من السلم الشرقي"
            />
          </Field>
          {acknowledge.error && <ErrorBox message={errorText(acknowledge.error)} />}
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setAckTarget(null)}>
              إلغاء
            </Button>
            <Button
              variant="amber"
              loading={acknowledge.isPending}
              onClick={() =>
                ackTarget != null &&
                acknowledge.mutate({ incidentId: ackTarget, note: note || undefined })
              }
            >
              تأكيد الاستلام
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
