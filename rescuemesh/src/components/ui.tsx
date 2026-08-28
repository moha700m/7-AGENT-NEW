import {
  forwardRef,
  useEffect,
  useRef,
  type ButtonHTMLAttributes,
  type InputHTMLAttributes,
  type ReactNode,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
} from "react";
import { Loader2, X } from "lucide-react";

function cx(...classes: Array<string | false | null | undefined>): string {
  return classes.filter(Boolean).join(" ");
}

export { cx };

type ButtonVariant = "primary" | "secondary" | "ghost" | "danger" | "amber";

const buttonStyles: Record<ButtonVariant, string> = {
  primary:
    "bg-sky-600 hover:bg-sky-500 text-white border border-sky-500/40 shadow-[0_2px_12px_rgba(56,189,248,0.25)]",
  secondary:
    "bg-surface-700 hover:bg-surface-600 text-slate-100 border border-line",
  ghost: "bg-transparent hover:bg-surface-700 text-slate-300 border border-transparent",
  danger: "bg-rose-700/80 hover:bg-rose-600 text-white border border-rose-500/40",
  amber:
    "bg-amber-600/90 hover:bg-amber-500 text-amber-50 border border-amber-400/40 shadow-[0_2px_12px_rgba(245,158,11,0.25)]",
};

export function Button({
  variant = "secondary",
  loading = false,
  className,
  children,
  disabled,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: ButtonVariant;
  loading?: boolean;
}) {
  return (
    <button
      type="button"
      disabled={disabled || loading}
      className={cx(
        "inline-flex items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-sm font-medium transition-colors",
        "disabled:opacity-50 disabled:cursor-not-allowed",
        buttonStyles[variant],
        className,
      )}
      {...rest}
    >
      {loading && <Loader2 className="size-4 animate-spin" aria-hidden />}
      {children}
    </button>
  );
}

export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(
  function Input({ className, ...rest }, ref) {
    return (
      <input
        ref={ref}
        className={cx(
          "w-full rounded-lg border border-line bg-surface-900 px-3 py-2 text-sm text-slate-100",
          "placeholder:text-slate-500 focus:border-sky-500/60",
          className,
        )}
        {...rest}
      />
    );
  },
);

export function Textarea({
  className,
  ...rest
}: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return (
    <textarea
      className={cx(
        "w-full rounded-lg border border-line bg-surface-900 px-3 py-2 text-sm text-slate-100",
        "placeholder:text-slate-500 focus:border-sky-500/60",
        className,
      )}
      {...rest}
    />
  );
}

export function Select({
  className,
  children,
  ...rest
}: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select
      className={cx(
        "w-full rounded-lg border border-line bg-surface-900 px-2.5 py-2 text-sm text-slate-100",
        "focus:border-sky-500/60",
        className,
      )}
      {...rest}
    >
      {children}
    </select>
  );
}

export function Field({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <label className="block space-y-1.5">
      <span className="block text-xs font-medium text-slate-400">{label}</span>
      {children}
      {hint && <span className="block text-[11px] leading-4 text-slate-500">{hint}</span>}
    </label>
  );
}

export function Card({
  title,
  actions,
  children,
  className,
}: {
  title?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section
      className={cx(
        "rounded-xl border border-line bg-surface-800/80 backdrop-blur-sm",
        className,
      )}
    >
      {(title || actions) && (
        <header className="flex items-center justify-between gap-2 border-b border-line px-4 py-3">
          <h2 className="text-sm font-semibold text-slate-200">{title}</h2>
          {actions && <div className="flex items-center gap-2">{actions}</div>}
        </header>
      )}
      <div className="p-4">{children}</div>
    </section>
  );
}

export function Chip({
  children,
  tone = "slate",
  className,
}: {
  children: ReactNode;
  tone?: "slate" | "amber" | "sky" | "emerald" | "rose" | "violet";
  className?: string;
}) {
  const tones = {
    slate: "bg-slate-500/15 text-slate-300 border-slate-500/30",
    amber: "bg-amber-500/15 text-amber-300 border-amber-500/40",
    sky: "bg-sky-500/15 text-sky-300 border-sky-500/40",
    emerald: "bg-emerald-500/15 text-emerald-300 border-emerald-500/40",
    rose: "bg-rose-500/15 text-rose-300 border-rose-500/40",
    violet: "bg-violet-500/15 text-violet-300 border-violet-500/40",
  };
  return (
    <span
      className={cx(
        "inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium",
        tones[tone],
        className,
      )}
    >
      {children}
    </span>
  );
}

export function Modal({
  open,
  onClose,
  title,
  children,
  wide = false,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  wide?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      onClose={onClose}
      onClick={(e) => {
        if (e.target === ref.current) onClose();
      }}
      className={cx(
        "m-auto w-[min(92vw,var(--modal-w))] rounded-xl border border-line bg-surface-800 p-0 text-slate-100",
        "backdrop:bg-black/60 backdrop:backdrop-blur-[2px]",
      )}
      style={{ "--modal-w": wide ? "760px" : "440px" } as React.CSSProperties}
      dir="rtl"
    >
      <div className="flex items-center justify-between border-b border-line px-4 py-3">
        <h3 className="text-sm font-semibold">{title}</h3>
        <button
          type="button"
          onClick={onClose}
          aria-label="إغلاق"
          className="rounded p-1 text-slate-400 hover:bg-surface-700 hover:text-slate-200"
        >
          <X className="size-4" aria-hidden />
        </button>
      </div>
      <div className="p-4">{open ? children : null}</div>
    </dialog>
  );
}

export function ErrorBox({ message }: { message: string }) {
  return (
    <div
      role="alert"
      className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-sm text-rose-200"
    >
      {message}
    </div>
  );
}

export function EmptyState({ icon, text }: { icon?: ReactNode; text: string }) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 py-8 text-center text-sm text-slate-500">
      {icon}
      <p>{text}</p>
    </div>
  );
}

export function LoadingRows({ rows = 3 }: { rows?: number }) {
  return (
    <div className="space-y-2 py-1" aria-label="جارٍ التحميل" role="status">
      {Array.from({ length: rows }).map((_, i) => (
        <div
          key={i}
          className="h-9 animate-pulse rounded-lg bg-surface-700/60"
          style={{ animationDelay: `${i * 120}ms` }}
        />
      ))}
    </div>
  );
}
