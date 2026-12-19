import "server-only";
import { notFound } from "next/navigation";
import { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { computeLedger, type Ledger } from "@/lib/finance/ledger";

/** A business-rule violation that is safe to show to the organizer. */
export class DomainError extends Error {}

/** Returns a confirmation prompt instead of writing; the form re-submits with confirmed=1. */
export class NeedsConfirmation extends Error {
  constructor(message: string, public readonly details: string[] = []) {
    super(message);
  }
}

export type Tx = Prisma.TransactionClient;

/**
 * Ownership gate for every trip-scoped operation (IDOR protection): a trip that
 * exists but belongs to another organizer is indistinguishable from a missing one.
 */
export async function requireTrip(tripId: string, organizerId: string) {
  const trip = await db.trip.findFirst({ where: { id: tripId, organizerId } });
  if (!trip) notFound();
  return trip;
}

/** Same check for service code that must not render a 404 page (returns null). */
export async function findOwnedTrip(tripId: string, organizerId: string) {
  return db.trip.findFirst({ where: { id: tripId, organizerId } });
}

export function assertWritable(trip: { status: string }) {
  if (trip.status === "COMPLETED" || trip.status === "ARCHIVED") {
    throw new DomainError(`This trip is ${trip.status.toLowerCase()}; its financial records are locked.`);
  }
}

export async function writeAudit(
  tx: Tx,
  entry: {
    tripId: string | null;
    actorId: string;
    entityType: string;
    entityId: string;
    action: "CREATE" | "UPDATE" | "REVERSE" | "FINALIZE" | "REOPEN";
    oldValue?: unknown;
    newValue?: unknown;
  },
) {
  await tx.auditLog.create({
    data: {
      tripId: entry.tripId,
      actorId: entry.actorId,
      entityType: entry.entityType,
      entityId: entry.entityId,
      action: entry.action,
      // Decimals/Dates serialize to strings; JSON round-trip keeps the log plain.
      oldValue: entry.oldValue === undefined ? undefined : (JSON.parse(JSON.stringify(entry.oldValue)) as Prisma.InputJsonValue),
      newValue: entry.newValue === undefined ? undefined : (JSON.parse(JSON.stringify(entry.newValue)) as Prisma.InputJsonValue),
    },
  });
}

/** Loads persisted rows and runs the one shared calculation. Never cache or hand-maintain totals. */
export async function loadLedger(tripId: string, client: Tx | typeof db = db): Promise<Ledger> {
  const trip = await client.trip.findUniqueOrThrow({
    where: { id: tripId },
    select: { contributionPerPerson: true, estimatedBudget: true },
  });
  const [participants, contributions, expenses, adjustments] = await Promise.all([
    client.participant.findMany({ where: { tripId }, select: { id: true, fullName: true, isActive: true, joinedAt: true } }),
    client.contribution.findMany({ where: { tripId }, select: { id: true, participantId: true, amount: true, status: true } }),
    client.expense.findMany({ where: { tripId }, select: { id: true, amount: true, paymentSource: true, paidById: true, status: true } }),
    client.financialAdjustment.findMany({ where: { tripId }, select: { expenseId: true, type: true, amount: true } }),
  ]);
  return computeLedger({
    contributionPerPerson: trip.contributionPerPerson,
    estimatedBudget: trip.estimatedBudget,
    participants,
    contributions,
    expenses,
    adjustments,
  });
}

export async function hasFinancialActivity(tripId: string, client: Tx | typeof db = db): Promise<boolean> {
  const [c, e] = await Promise.all([
    client.contribution.count({ where: { tripId, status: "CONFIRMED" } }),
    client.expense.count({ where: { tripId, status: "CONFIRMED" } }),
  ]);
  return c + e > 0;
}

export function isUniqueViolation(err: unknown): boolean {
  return err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002";
}
