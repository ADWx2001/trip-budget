"use client";

import { useActionState } from "react";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { NativeSelect } from "@/components/ui/native-select";
import { Field, FormFeedback, SubmitButton, type FormState } from "@/components/form-kit";
import {
  createCategoryAction, createExpenseAction, refundExpenseAction, renameCategoryAction, reverseExpenseAction, updateExpenseAction,
} from "./actions";

export interface ExpenseDefaults {
  description: string; categoryId: string; amount: string; date: string;
  paymentSource: string; paidById: string; notes: string; receiptUrl: string;
}

/** One form for create and edit: source decides whether "Paid by" applies. */
export function ExpenseForm({
  tripId, expenseId, categories, participants, defaults, idempotencyKey, disabled,
}: {
  tripId: string; expenseId?: string;
  categories: { id: string; name: string }[]; participants: { id: string; name: string }[];
  defaults: ExpenseDefaults; idempotencyKey: string; disabled?: boolean;
}) {
  const [state, action] = useActionState<FormState, FormData>(
    expenseId ? updateExpenseAction.bind(null, tripId, expenseId) : createExpenseAction.bind(null, tripId), {},
  );
  const v = (k: keyof ExpenseDefaults) => state.values?.[k] ?? defaults[k];
  const e = state.fieldErrors ?? {};
  return (
    <form action={action} className="space-y-3 rounded-xl border bg-white p-4">
      <h2 className="font-medium">{expenseId ? "Edit expense" : "Add expense"}</h2>
      <input type="hidden" name="idempotencyKey" value={idempotencyKey} readOnly />
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Field label="Description" name="description" errors={e.description} className="sm:col-span-2">
          <Input id="description" name="description" defaultValue={v("description")} required disabled={disabled} />
        </Field>
        <Field label="Amount" name="amount" errors={e.amount}>
          <Input id="amount" name="amount" inputMode="decimal" placeholder="0.00" defaultValue={v("amount")} required disabled={disabled} />
        </Field>
        <Field label="Date" name="date" errors={e.date}>
          <Input id="date" name="date" type="date" defaultValue={v("date")} required disabled={disabled} />
        </Field>
        <Field label="Category" name="categoryId" errors={e.categoryId}>
          <NativeSelect id="categoryId" name="categoryId" defaultValue={v("categoryId")} required disabled={disabled}>
            <option value="" disabled>Select…</option>
            {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </NativeSelect>
        </Field>
        <Field label="Paid with" name="paymentSource" errors={e.paymentSource}>
          <NativeSelect id="paymentSource" name="paymentSource" defaultValue={v("paymentSource")} disabled={disabled}>
            <option value="GROUP_FUND">Group fund</option>
            <option value="PERSONAL">Personal money</option>
          </NativeSelect>
        </Field>
        <Field label="Paid by (personal only)" name="paidById" errors={e.paidById}>
          <NativeSelect id="paidById" name="paidById" defaultValue={v("paidById")} disabled={disabled}>
            <option value="">—</option>
            {participants.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </NativeSelect>
        </Field>
        <Field label="Receipt link (optional)" name="receiptUrl" errors={e.receiptUrl}>
          <Input id="receiptUrl" name="receiptUrl" type="url" defaultValue={v("receiptUrl")} disabled={disabled} />
        </Field>
        <Field label="Notes (optional)" name="notes" errors={e.notes} className="sm:col-span-2 lg:col-span-4">
          <Textarea id="notes" name="notes" rows={2} defaultValue={v("notes")} disabled={disabled} />
        </Field>
      </div>
      <FormFeedback state={state} confirmLabel="Save anyway" />
      {disabled ? <p className="text-sm text-muted-foreground">This trip is locked.</p> : <SubmitButton>{expenseId ? "Save changes" : "Add expense"}</SubmitButton>}
    </form>
  );
}

export function RefundControl({ tripId, expenseId, idempotencyKey }: { tripId: string; expenseId: string; idempotencyKey: string }) {
  const [state, action] = useActionState<FormState, FormData>(refundExpenseAction.bind(null, tripId, expenseId), {});
  const e = state.fieldErrors ?? {};
  return (
    <details className="text-sm">
      <summary className="cursor-pointer text-slate-700">Refund</summary>
      <form action={action} className="mt-2 grid gap-2 sm:grid-cols-3">
        <input type="hidden" name="idempotencyKey" value={idempotencyKey} readOnly />
        <Field label="Refund amount" name={`refund-amount-${expenseId}`} errors={e.amount}>
          <Input id={`refund-amount-${expenseId}`} name="amount" inputMode="decimal" defaultValue={state.values?.amount} required />
        </Field>
        <Field label="Reason" name={`refund-reason-${expenseId}`} errors={e.reason} className="sm:col-span-2">
          <Input id={`refund-reason-${expenseId}`} name="reason" defaultValue={state.values?.reason} required />
        </Field>
        <div className="sm:col-span-3 space-y-2">
          <FormFeedback state={state} />
          <SubmitButton variant="outline">Record refund</SubmitButton>
        </div>
      </form>
    </details>
  );
}

export function ReverseExpenseControl({ tripId, expenseId }: { tripId: string; expenseId: string }) {
  const [state, action] = useActionState<FormState, FormData>(reverseExpenseAction.bind(null, tripId, expenseId), {});
  return (
    <details className="text-sm">
      <summary className="cursor-pointer text-red-700">Reverse</summary>
      <form action={action} className="mt-2 space-y-2">
        <Textarea name="reason" rows={2} placeholder="Why is this expense being reversed?" defaultValue={state.values?.reason} required />
        {state.fieldErrors?.reason ? <p role="alert" className="text-sm text-red-600">{state.fieldErrors.reason[0]}</p> : null}
        <FormFeedback state={state} />
        <SubmitButton variant="destructive">Reverse expense</SubmitButton>
      </form>
    </details>
  );
}

export function CategoryAddForm({ tripId, disabled }: { tripId: string; disabled?: boolean }) {
  const [state, action] = useActionState<FormState, FormData>(createCategoryAction.bind(null, tripId), {});
  return (
    <form action={action} className="space-y-2">
      <div className="flex gap-2">
        <Input name="name" placeholder="New category" aria-label="New category name" defaultValue={state.values?.name} disabled={disabled} required />
        <SubmitButton variant="outline">Add</SubmitButton>
      </div>
      {state.fieldErrors?.name ? <p role="alert" className="text-sm text-red-600">{state.fieldErrors.name[0]}</p> : null}
      <FormFeedback state={state} />
    </form>
  );
}

export function CategoryRenameForm({ tripId, categoryId, name, disabled }: { tripId: string; categoryId: string; name: string; disabled?: boolean }) {
  const [state, action] = useActionState<FormState, FormData>(renameCategoryAction.bind(null, tripId, categoryId), {});
  return (
    <form action={action} className="space-y-1">
      <div className="flex gap-2">
        <Input name="name" aria-label={`Rename ${name}`} defaultValue={state.values?.name ?? name} disabled={disabled} required />
        <SubmitButton variant="outline">Rename</SubmitButton>
      </div>
      {state.fieldErrors?.name ? <p role="alert" className="text-sm text-red-600">{state.fieldErrors.name[0]}</p> : null}
      {state.error ? <p role="alert" className="text-sm text-red-600">{state.error}</p> : null}
    </form>
  );
}
