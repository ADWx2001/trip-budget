"use server";

import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth/session";
import { guarded, type FormState } from "@/lib/actions/guard";
import {
  finalizeSettlement, recordSettlementPayment, refreshPreview, reopenSettlement, startSettlement,
} from "@/lib/services/settlement";
import { combineDateTime, finalizeSchema, flattenErrors, formValues, reasonSchema, settlementPaymentSchema } from "@/lib/validation";

const refresh = (tripId: string) => revalidatePath(`/trips/${tripId}`, "layout");

export async function startSettlementAction(tripId: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  const state = await guarded(formValues(formData), async () => {
    await startSettlement(user.id, tripId);
    return "Settlement draft created";
  });
  if (state.ok) refresh(tripId);
  return state;
}

export async function refreshPreviewAction(tripId: string, settlementId: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  const state = await guarded(formValues(formData), async () => {
    const plan = await refreshPreview(user.id, tripId, settlementId);
    return plan.reconciled ? "Preview saved. The numbers reconcile." : "Preview saved, but it does not reconcile and cannot be finalized yet.";
  });
  if (state.ok) refresh(tripId);
  return state;
}

export async function finalizeAction(tripId: string, settlementId: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  const values = formValues(formData);
  const parsed = finalizeSchema.safeParse(values);
  if (!parsed.success) return { fieldErrors: flattenErrors(parsed.error), values };
  const state = await guarded(values, async () => {
    await finalizeSettlement(user.id, tripId, settlementId);
    return "Settlement finalized. Financial records are now locked.";
  });
  if (state.ok) refresh(tripId);
  return state;
}

export async function reopenAction(tripId: string, settlementId: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  const values = formValues(formData);
  const parsed = reasonSchema.safeParse(values);
  if (!parsed.success) return { fieldErrors: flattenErrors(parsed.error), values };
  const state = await guarded(values, async () => {
    await reopenSettlement(user.id, tripId, settlementId, parsed.data.reason);
    return "Settlement reopened";
  });
  if (state.ok) refresh(tripId);
  return state;
}

export async function settlementPaymentAction(tripId: string, settlementId: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  const values = formValues(formData);
  const parsed = settlementPaymentSchema.safeParse(values);
  if (!parsed.success) return { fieldErrors: flattenErrors(parsed.error), values };
  const d = parsed.data;
  const state = await guarded(values, async () => {
    const { replayed } = await recordSettlementPayment(user.id, tripId, settlementId, {
      senderId: d.senderId === "GROUP" ? null : d.senderId,
      receiverId: d.receiverId === "GROUP" ? null : d.receiverId,
      amount: d.amount, method: d.method, paidAt: combineDateTime(d.date),
      reference: d.reference, idempotencyKey: d.idempotencyKey,
    });
    return replayed ? "Payment was already recorded" : "Settlement payment recorded";
  });
  if (state.ok) refresh(tripId);
  return state;
}
