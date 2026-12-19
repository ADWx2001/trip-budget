"use server";

import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth/session";
import { guarded, type FormState } from "@/lib/actions/guard";
import { createCategory, createExpense, recordRefund, renameCategory, reverseExpense, updateExpense } from "@/lib/services/expenses";
import {
  categorySchema, combineDateTime, expenseSchema, flattenErrors, formValues, reasonSchema, refundSchema,
} from "@/lib/validation";

const refresh = (tripId: string) => revalidatePath(`/trips/${tripId}`, "layout");

function toInput(d: ReturnType<typeof expenseSchema.parse>) {
  return {
    description: d.description, categoryId: d.categoryId, amount: d.amount,
    incurredAt: combineDateTime(d.date), paymentSource: d.paymentSource, paidById: d.paidById,
    notes: d.notes, receiptUrl: d.receiptUrl,
  };
}

export async function createExpenseAction(tripId: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  const values = formValues(formData);
  const parsed = expenseSchema.safeParse(values);
  if (!parsed.success) return { fieldErrors: flattenErrors(parsed.error), values };
  const state = await guarded(values, async () => {
    const { replayed } = await createExpense(user.id, tripId, { ...toInput(parsed.data), idempotencyKey: parsed.data.idempotencyKey }, values.confirmed === "1");
    return replayed ? "Expense was already recorded" : "Expense recorded";
  });
  if (state.ok) refresh(tripId);
  return state;
}

export async function updateExpenseAction(
  tripId: string, expenseId: string, _prev: FormState, formData: FormData,
): Promise<FormState> {
  const user = await requireUser();
  const values = formValues(formData);
  const parsed = expenseSchema.safeParse(values);
  if (!parsed.success) return { fieldErrors: flattenErrors(parsed.error), values };
  const state = await guarded(values, async () => {
    await updateExpense(user.id, tripId, expenseId, toInput(parsed.data), values.confirmed === "1");
    return "Expense updated";
  });
  if (state.ok) refresh(tripId);
  return state.ok ? { ...state, values } : state;
}

export async function reverseExpenseAction(
  tripId: string, expenseId: string, _prev: FormState, formData: FormData,
): Promise<FormState> {
  const user = await requireUser();
  const values = formValues(formData);
  const parsed = reasonSchema.safeParse(values);
  if (!parsed.success) return { fieldErrors: flattenErrors(parsed.error), values };
  const state = await guarded(values, async () => {
    await reverseExpense(user.id, tripId, expenseId, parsed.data.reason);
    return "Expense reversed";
  });
  if (state.ok) refresh(tripId);
  return state;
}

export async function refundExpenseAction(
  tripId: string, expenseId: string, _prev: FormState, formData: FormData,
): Promise<FormState> {
  const user = await requireUser();
  const values = formValues(formData);
  const parsed = refundSchema.safeParse(values);
  if (!parsed.success) return { fieldErrors: flattenErrors(parsed.error), values };
  const state = await guarded(values, async () => {
    const { replayed } = await recordRefund(user.id, tripId, expenseId, parsed.data);
    return replayed ? "Refund was already recorded" : "Refund recorded";
  });
  if (state.ok) refresh(tripId);
  return state;
}

export async function createCategoryAction(tripId: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  const values = formValues(formData);
  const parsed = categorySchema.safeParse(values);
  if (!parsed.success) return { fieldErrors: flattenErrors(parsed.error), values };
  const state = await guarded(values, async () => {
    await createCategory(user.id, tripId, parsed.data.name);
    return "Category added";
  });
  if (state.ok) refresh(tripId);
  return state;
}

export async function renameCategoryAction(
  tripId: string, categoryId: string, _prev: FormState, formData: FormData,
): Promise<FormState> {
  const user = await requireUser();
  const values = formValues(formData);
  const parsed = categorySchema.safeParse(values);
  if (!parsed.success) return { fieldErrors: flattenErrors(parsed.error), values };
  const state = await guarded(values, async () => {
    await renameCategory(user.id, tripId, categoryId, parsed.data.name);
    return "Category renamed";
  });
  if (state.ok) refresh(tripId);
  return state.ok ? { ...state, values } : state;
}
