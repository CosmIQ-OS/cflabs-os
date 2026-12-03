import type { InputHTMLAttributes, ReactNode } from "react";
import { ShieldCheck } from "lucide-react";

interface AuthShellProps {
  title: string;
  description: string;
  children: ReactNode;
  footer?: ReactNode;
}

export function AuthShell({
  title,
  description,
  children,
  footer,
}: AuthShellProps) {
  return (
    <main className="min-h-screen flex items-center justify-center px-4 py-12 bg-white">
      <div className="w-full max-w-md space-y-8">
        <div className="space-y-2">
          <div className="inline-flex items-center gap-1.5 text-xs font-medium text-orange-700">
            <ShieldCheck className="h-4 w-4" />
            CosmIQ OS
          </div>
          <h1 className="text-2xl font-semibold tracking-tight leading-tight text-slate-900">
            {title}
          </h1>
          <p className="text-sm text-slate-600 leading-6">{description}</p>
        </div>

        {children}

        {footer && (
          <div className="border-t border-slate-200 pt-6 text-sm text-slate-600">
            {footer}
          </div>
        )}
      </div>
    </main>
  );
}

interface AuthFieldProps extends InputHTMLAttributes<HTMLInputElement> {
  id: string;
  label: string;
  hint?: ReactNode;
}

export function AuthField({ id, label, hint, ...props }: AuthFieldProps) {
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-3">
        <label htmlFor={id} className="block text-sm font-medium text-slate-700">
          {label}
        </label>
        {hint}
      </div>
      <input
        id={id}
        {...props}
        className="w-full min-h-10 rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-orange-600"
      />
    </div>
  );
}

interface AuthAlertProps {
  kind?: "error" | "success" | "info";
  children: ReactNode;
}

const ALERT_STYLES: Record<NonNullable<AuthAlertProps["kind"]>, string> = {
  error: "border-red-200 bg-red-50 text-red-700",
  success: "border-green-200 bg-green-50 text-green-700",
  info: "border-orange-200 bg-orange-50 text-orange-800",
};

export function AuthAlert({ kind = "error", children }: AuthAlertProps) {
  return (
    <div
      role={kind === "error" ? "alert" : "status"}
      className={`rounded-md border px-3 py-2.5 text-sm leading-5 ${ALERT_STYLES[kind]}`}
    >
      {children}
    </div>
  );
}
