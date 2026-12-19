import { z } from "zod";
import { D, type Money } from "@/lib/finance/money";

/**
 * Money arrives from forms as a string and goes straight to Decimal: it never passes
 * through a JavaScript number. Max 12 whole digits + 2 decimals fits NUMERIC(14,2).
 */
const AMOUNT_RE = /^\d{1,12}(\.\d{1,2})?$/;

export const positiveAmount = z
  .string()
  .trim()
  .regex(AMOUNT_RE, "Enter a valid amount with at most 2 decimals")
  .transform((s) => D(s))
  .refine((d: Money) => d.greaterThan(0), "Amount must be greater than zero");

export const nonNegativeAmount = z
  .string()
  .trim()
  .regex(AMOUNT_RE, "Enter a valid amount with at most 2 decimals")
  .transform((s) => D(s));

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Pick a date");
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((s) => (s === "" ? undefined : s))
    .optional();

/** date (yyyy-mm-dd) + optional time (HH:mm) -> Date. Wall-clock is stored as UTC and displayed as UTC. */
export function combineDateTime(date: string, time?: string): Date {
  return new Date(`${date}T${time && /^\d{2}:\d{2}$/.test(time) ? time : "12:00"}:00.000Z`);
}

const idempotencyKey = z.string().min(8).max(100);

export const tripSchema = z
  .object({
    name: z.string().trim().min(1, "Name is required").max(120),
    destination: z.string().trim().min(1, "Destination is required").max(120),
    startDate: isoDate,
    endDate: isoDate,
    estimatedBudget: nonNegativeAmount,
    currency: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z]{3}$/, "Use a 3-letter currency code, e.g. LKR"),
    contributionPerPerson: nonNegativeAmount,
  })
  .refine((t) => t.endDate >= t.startDate, { path: ["endDate"], message: "End date must be on or after the start date" });

export const participantSchema = z.object({
  fullName: z.string().trim().min(1, "Name is required").max(120),
  phone: optionalText(30),
});

export const contributionSchema = z.object({
  participantId: z.string().min(1, "Choose a participant"),
  amount: positiveAmount,
  method: z.enum(["CASH", "BANK_TRANSFER", "OTHER"]),
  date: isoDate,
  time: optionalText(5),
  reference: optionalText(120),
  description: optionalText(300),
  idempotencyKey,
});

export const reasonSchema = z.object({ reason: z.string().trim().min(3, "Give a short reason").max(300) });

export const expenseSchema = z
  .object({
    description: z.string().trim().min(1, "Description is required").max(200),
    categoryId: z.string().min(1, "Choose a category"),
    amount: positiveAmount,
    date: isoDate,
    paymentSource: z.enum(["GROUP_FUND", "PERSONAL"]),
    paidById: optionalText(60),
    notes: optionalText(500),
    receiptUrl: z
      .string()
      .trim()
      .max(500)
      .transform((s) => (s === "" ? undefined : s))
      .refine((s) => s === undefined || /^https?:\/\//i.test(s), "Receipt link must start with http(s)://")
      .optional(),
    idempotencyKey,
  })
  .refine((e) => e.paymentSource === "GROUP_FUND" || !!e.paidById, {
    path: ["paidById"],
    message: "Choose who paid",
  });

export const refundSchema = z.object({
  amount: positiveAmount,
  reason: z.string().trim().min(3, "Give a short reason").max(300),
  idempotencyKey,
});

export const categorySchema = z.object({ name: z.string().trim().min(1, "Name is required").max(60) });

export type FieldErrors = Record<string, string[] | undefined>;

export function flattenErrors(error: z.ZodError): FieldErrors {
  return z.flattenError(error).fieldErrors as FieldErrors;
}

/** Plain string form values, echoed back so inputs keep what the user typed. */
export function formValues(formData: FormData): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of formData.entries()) if (typeof v === "string") out[k] = v;
  return out;
}

/** "GROUP" in a form means the group cash pot; the service layer uses null for it. */
export const settlementPaymentSchema = z
  .object({
    senderId: z.string().min(1),
    receiverId: z.string().min(1),
    amount: positiveAmount,
    method: z.enum(["CASH", "BANK_TRANSFER", "OTHER"]),
    date: isoDate,
    reference: optionalText(120),
    idempotencyKey,
  })
  .refine((p) => !(p.senderId === "GROUP" && p.receiverId === "GROUP"), { path: ["receiverId"], message: "Choose who is paying or receiving" });

export const finalizeSchema = z.object({
  reviewed: z.literal("1", { error: "Tick the box to confirm you reviewed the preview" }),
});
