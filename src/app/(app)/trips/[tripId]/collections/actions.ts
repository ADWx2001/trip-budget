"use server";

import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth/session";
import { guarded, type FormState } from "@/lib/actions/guard";
import { recordPayment, reversePayment } from "@/lib/services/collections";
import { combineDateTime, contributionSchema, flattenErrors, formValues, reasonSchema } from "@/lib/validation";

export async function recordPaymentAction(tripId: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  const values = formValues(formData);
  const parsed = contributionSchema.safeParse(values);
  if (!parsed.success) return { fieldErrors: flattenErrors(parsed.error), values };
  const d = parsed.data;

  const state = await guarded(values, async () => {
    const { replayed } = await recordPayment(
      user.id, tripId,
      {
        participantId: d.participantId, amount: d.amount, method: d.method,
        paidAt: combineDateTime(d.date, d.time), reference: d.reference, description: d.description,
        idempotencyKey: d.idempotencyKey,
      },
      values.confirmed === "1",
    );
    return replayed ? "Payment was already recorded" : "Payment recorded";
  });
  if (state.ok) revalidatePath(`/trips/${tripId}`, "layout");
  return state;
}

export async function reversePaymentAction(
  tripId: string, contributionId: string, _prev: FormState, formData: FormData,
): Promise<FormState> {
  const user = await requireUser();
  const values = formValues(formData);
  const parsed = reasonSchema.safeParse(values);
  if (!parsed.success) return { fieldErrors: flattenErrors(parsed.error), values };
  const state = await guarded(values, async () => {
    await reversePayment(user.id, tripId, contributionId, parsed.data.reason);
    return "Payment reversed";
  });
  if (state.ok) revalidatePath(`/trips/${tripId}`, "layout");
  return state;
}
