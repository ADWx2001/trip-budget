"use client";

import { useFormStatus } from "react-dom";
import { AlertTriangle, CheckCircle2, XCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";

export type FormState = {
  ok?: boolean;
  message?: string;
  error?: string;
  fieldErrors?: Record<string, string[] | undefined>;
  confirm?: { message: string; details: string[] };
  values?: Record<string, string>;
};

export function Field({
  label, name, errors, hint, children, className,
}: {
  label: string; name: string; errors?: string[]; hint?: string; children: React.ReactNode; className?: string;
}) {
  return (
    <div className={cn("space-y-1.5", className)}>
      <Label htmlFor={name}>{label}</Label>
      {children}
      {hint ? <p className="text-xs text-muted-foreground">{hint}</p> : null}
      {errors?.length ? (
        <p role="alert" className="text-sm text-red-600">
          {errors[0]}
        </p>
      ) : null}
    </div>
  );
}

export function SubmitButton({ children, variant, name, value }: {
  children: React.ReactNode; variant?: "default" | "destructive" | "outline"; name?: string; value?: string;
}) {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" variant={variant} name={name} value={value} disabled={pending}>
      {pending ? "Saving…" : children}
    </Button>
  );
}

/** Success / error / confirmation feedback shared by every form. */
export function FormFeedback({ state, confirmLabel = "Confirm and save" }: { state: FormState; confirmLabel?: string }) {
  return (
    <div className="space-y-3" aria-live="polite">
      {state.error ? (
        <div role="alert" className="flex gap-2 rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-800">
          <XCircle className="mt-0.5 size-4 shrink-0" aria-hidden /> <span>{state.error}</span>
        </div>
      ) : null}
      {state.ok && state.message ? (
        <div role="status" className="flex gap-2 rounded-md border border-green-200 bg-green-50 p-3 text-sm text-green-800">
          <CheckCircle2 className="mt-0.5 size-4 shrink-0" aria-hidden /> <span>{state.message}</span>
        </div>
      ) : null}
      {state.confirm ? (
        <div role="alert" data-testid="confirm-panel" className="space-y-2 rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
          <div className="flex gap-2 font-medium">
            <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden /> <span>{state.confirm.message}</span>
          </div>
          <ul className="list-disc space-y-0.5 pl-9">
            {state.confirm.details.map((d) => (
              <li key={d}>{d}</li>
            ))}
          </ul>
          <div className="pl-6">
            <SubmitButton name="confirmed" value="1">
              {confirmLabel}
            </SubmitButton>
          </div>
        </div>
      ) : null}
    </div>
  );
}
