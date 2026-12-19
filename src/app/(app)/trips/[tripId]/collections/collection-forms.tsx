"use client";

import { useActionState } from "react";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { NativeSelect } from "@/components/ui/native-select";
import { Field, FormFeedback, SubmitButton, type FormState } from "@/components/form-kit";
import { recordPaymentAction, reversePaymentAction } from "./actions";

export function PaymentForm({
  tripId, participants, idempotencyKey, today, disabled,
}: {
  tripId: string; participants: { id: string; name: string }[]; idempotencyKey: string; today: string; disabled?: boolean;
}) {
  const [state, action] = useActionState<FormState, FormData>(recordPaymentAction.bind(null, tripId), {});
  const v = state.values ?? {};
  const e = state.fieldErrors ?? {};
  return (
    <form action={action} className="space-y-3 rounded-xl border bg-white p-4">
      <h2 className="font-medium">Record payment</h2>
      {/* New key per page render; a retry or double-click re-sends the SAME key and is de-duplicated server-side. */}
      <input type="hidden" name="idempotencyKey" value={idempotencyKey} readOnly />
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Field label="Participant" name="participantId" errors={e.participantId}>
          <NativeSelect id="participantId" name="participantId" defaultValue={v.participantId ?? ""} required disabled={disabled}>
            <option value="" disabled>Select…</option>
            {participants.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </NativeSelect>
        </Field>
        <Field label="Amount" name="amount" errors={e.amount}>
          <Input id="amount" name="amount" inputMode="decimal" placeholder="0.00" defaultValue={v.amount} required disabled={disabled} />
        </Field>
        <Field label="Method" name="method" errors={e.method}>
          <NativeSelect id="method" name="method" defaultValue={v.method ?? "CASH"} disabled={disabled}>
            <option value="CASH">Cash</option>
            <option value="BANK_TRANSFER">Bank transfer</option>
            <option value="OTHER">Other</option>
          </NativeSelect>
        </Field>
        <div className="grid grid-cols-2 gap-2">
          <Field label="Date" name="date" errors={e.date}>
            <Input id="date" name="date" type="date" defaultValue={v.date ?? today} required disabled={disabled} />
          </Field>
          <Field label="Time" name="time" errors={e.time}>
            <Input id="time" name="time" type="time" defaultValue={v.time} disabled={disabled} />
          </Field>
        </div>
        <Field label="Reference (optional)" name="reference" errors={e.reference}>
          <Input id="reference" name="reference" defaultValue={v.reference} disabled={disabled} />
        </Field>
        <Field label="Description (optional)" name="description" errors={e.description} className="sm:col-span-1 lg:col-span-3">
          <Input id="description" name="description" defaultValue={v.description} disabled={disabled} />
        </Field>
      </div>
      <FormFeedback state={state} confirmLabel="Record anyway" />
      {disabled ? <p className="text-sm text-muted-foreground">This trip is locked.</p> : <SubmitButton>Record payment</SubmitButton>}
    </form>
  );
}

export function ReverseControl({ tripId, contributionId }: { tripId: string; contributionId: string }) {
  const [state, action] = useActionState<FormState, FormData>(reversePaymentAction.bind(null, tripId, contributionId), {});
  return (
    <details className="text-sm">
      <summary className="cursor-pointer text-red-700">Reverse</summary>
      <form action={action} className="mt-2 space-y-2">
        <Textarea name="reason" rows={2} placeholder="Why is this payment being reversed?" defaultValue={state.values?.reason} required />
        {state.fieldErrors?.reason ? <p role="alert" className="text-sm text-red-600">{state.fieldErrors.reason[0]}</p> : null}
        <FormFeedback state={state} />
        <SubmitButton variant="destructive">Reverse payment</SubmitButton>
      </form>
    </details>
  );
}

