"use client";

import { useActionState } from "react";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { FormFeedback, SubmitButton, type FormState } from "@/components/form-kit";
import { finalizeAction, refreshPreviewAction, reopenAction, settlementPaymentAction, startSettlementAction } from "./actions";

export function StartForm({ tripId }: { tripId: string }) {
  const [state, action] = useActionState<FormState, FormData>(startSettlementAction.bind(null, tripId), {});
  return (
    <form action={action} className="space-y-2">
      <FormFeedback state={state} />
      <SubmitButton>Start settlement</SubmitButton>
    </form>
  );
}

export function PreviewForm({ tripId, settlementId, label }: { tripId: string; settlementId: string; label: string }) {
  const [state, action] = useActionState<FormState, FormData>(refreshPreviewAction.bind(null, tripId, settlementId), {});
  return (
    <form action={action} className="space-y-2">
      <FormFeedback state={state} />
      <SubmitButton variant="outline">{label}</SubmitButton>
    </form>
  );
}

export function FinalizeForm({ tripId, settlementId, canFinalize }: { tripId: string; settlementId: string; canFinalize: boolean }) {
  const [state, action] = useActionState<FormState, FormData>(finalizeAction.bind(null, tripId, settlementId), {});
  return (
    <form action={action} className="space-y-3 rounded-xl border border-amber-300 bg-amber-50 p-4">
      <h3 className="font-medium text-amber-900">Finalize settlement</h3>
      <p className="text-sm text-amber-900">
        Finalizing recalculates everything from confirmed transactions, saves a snapshot, and locks payments and expenses.
        Corrections afterwards need the reopen workflow.
      </p>
      <label className="flex items-start gap-2 text-sm">
        <input type="checkbox" name="reviewed" value="1" className="mt-1 size-4" disabled={!canFinalize} />
        <span>I have reviewed the preview above and the figures are correct.</span>
      </label>
      {state.fieldErrors?.reviewed ? <p role="alert" className="text-sm text-red-600">{state.fieldErrors.reviewed[0]}</p> : null}
      <FormFeedback state={state} />
      <SubmitButton variant="destructive">Finalize settlement</SubmitButton>
      {!canFinalize ? <p className="text-sm text-red-700">Resolve the reconciliation error before finalizing.</p> : null}
    </form>
  );
}

export function ReopenForm({ tripId, settlementId }: { tripId: string; settlementId: string }) {
  const [state, action] = useActionState<FormState, FormData>(reopenAction.bind(null, tripId, settlementId), {});
  return (
    <details className="text-sm">
      <summary className="cursor-pointer text-red-700">Reopen settlement (correction)</summary>
      <form action={action} className="mt-2 max-w-lg space-y-2">
        <Textarea name="reason" rows={2} placeholder="Document why this settlement must be reopened" defaultValue={state.values?.reason} required />
        {state.fieldErrors?.reason ? <p role="alert" className="text-sm text-red-600">{state.fieldErrors.reason[0]}</p> : null}
        <FormFeedback state={state} />
        <SubmitButton variant="destructive">Reopen</SubmitButton>
      </form>
    </details>
  );
}

/** One suggested transfer with its payable amount pre-filled. */
export function TransferPayForm({
  tripId, settlementId, fromId, toId, amount, today, idempotencyKey,
}: {
  tripId: string; settlementId: string; fromId: string; toId: string; amount: string; today: string; idempotencyKey: string;
}) {
  const [state, action] = useActionState<FormState, FormData>(settlementPaymentAction.bind(null, tripId, settlementId), {});
  const e = state.fieldErrors ?? {};
  return (
    <form action={action} className="mt-2 flex flex-wrap items-end gap-2">
      <input type="hidden" name="senderId" value={fromId} readOnly />
      <input type="hidden" name="receiverId" value={toId} readOnly />
      <input type="hidden" name="idempotencyKey" value={idempotencyKey} readOnly />
      <input type="hidden" name="date" value={today} readOnly />
      <label className="text-xs text-muted-foreground">
        Amount
        <Input name="amount" inputMode="decimal" defaultValue={state.values?.amount ?? amount} className="mt-1 w-32" required aria-label={`Amount ${fromId}-${toId}`} />
      </label>
      <label className="text-xs text-muted-foreground">
        Method
        <NativeSelect name="method" defaultValue={state.values?.method ?? "CASH"} className="mt-1 w-36" aria-label={`Method ${fromId}-${toId}`}>
          <option value="CASH">Cash</option><option value="BANK_TRANSFER">Bank transfer</option><option value="OTHER">Other</option>
        </NativeSelect>
      </label>
      <label className="text-xs text-muted-foreground">
        Reference
        <Input name="reference" defaultValue={state.values?.reference} className="mt-1 w-36" aria-label={`Reference ${fromId}-${toId}`} />
      </label>
      <SubmitButton variant="outline">Record payment</SubmitButton>
      <div className="basis-full">
        {e.amount ? <p role="alert" className="text-sm text-red-600">{e.amount[0]}</p> : null}
        <FormFeedback state={state} />
      </div>
    </form>
  );
}
