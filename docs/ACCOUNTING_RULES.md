# TripFund Accounting Rules

Single source of truth for every financial definition. Dashboard, reports and the
settlement engine must all call the same service built from these rules.

## Money representation
- Stored as `NUMERIC(14,2)` in PostgreSQL; handled as `Prisma.Decimal` in code.
- Allocation (splitting, rounding) is done in **integer minor units** (1 LKR = 100 cents),
  never JavaScript `Number` floating point.
- Currency is an ISO 4217 code on the trip (default `LKR`).

## Record states
- `CONFIRMED` rows count toward totals. `REVERSED` rows stay visible and are excluded.
- Rows are never physically deleted. Edits to financial rows write an `AuditLog` entry.
- Every create carries an `idempotencyKey` (unique per trip) so a retried submit cannot duplicate.

## Definitions (all over CONFIRMED rows only)
| Term | Definition |
|---|---|
| Expected collection | active participant count x contribution per person |
| Total collected | sum of contributions (overpayments included) |
| Outstanding (trip) | max(expected collection - total collected, 0) per participant, summed |
| Effective expense | expense amount - sum of its REFUND adjustments (+ signed CORRECTIONs) |
| Total shared expenses | sum of effective expenses, GROUP_FUND and PERSONAL both |
| Group-funded expenses | sum of effective expenses with source GROUP_FUND |
| Personal credit (payer) | sum of effective PERSONAL expenses paid by that participant |
| Group cash | total collected - group-funded expenses |
| Budget remaining | estimated budget - total shared expenses |
| Expense share | total shared expenses / participant count, allocated in minor units |
| Net balance | contributions paid + personal credit - expense share |

## Reconciliation invariant
Sum of all participant net balances **must equal** group cash.

Proof: sum(net) = total contributions + total personal - total shared expenses
= total contributions + personal - (group-funded + personal) = total contributions - group-funded = group cash.

Finalization is blocked, with a reconciliation error, when the equation fails.

## Resolved ambiguities
1. **Overpayment**: counts fully as contribution paid. The excess shows as a credit in the
   participant's net balance and is returned in settlement; it is never discarded.
2. **Refund**: a `FinancialAdjustment` of type REFUND against an expense. It cannot exceed the
   expense's remaining effective amount. The original expense row is unchanged.
3. **Reversal vs refund**: a reversal voids a mistaken entry entirely; a refund records real
   money coming back for a valid expense.
4. **Roster**: the settlement roster is the set of participants that are active at finalization.
   A participant with money activity must not be deactivated until settled.
5. **Rounding**: total shared expenses are converted to minor units and divided by N. The
   remainder (0..N-1 minor units) is given one unit each to participants ordered by
   `joinedAt`, then `id` - deterministic. Shares therefore always sum exactly to the total.
6. **Changing contribution/participant count after activity**: shows a recalculation preview and
   needs confirmation; history is never rewritten; finalized settlements keep a rules snapshot.

(Phase 1 implements the schema and these definitions; the calculation service ships in Phases 3-6.)

## Settlement
- Net balance per participant = contributions + personal expenses paid - equal share of effective shared expenses; sum of nets = group cash.
- Transfers: debtors pay creditors directly (largest first, ties by id); remaining creditors are paid from the group cash pot; remaining
  debtors pay into the pot. A negative group cash (shortfall) means participants owe money into the pot.
- Finalization requires: reviewed preview with unchanged figures, reconciliation OK, status PREVIEW. It snapshots balances and rules and
  sets the trip COMPLETED (locks financial writes). Reopen needs a reason and is refused once any settlement payment exists.
- Settlement payments: payer must owe, receiver must be owed, amount <= remaining, the pot cannot pay more than it holds; idempotent per key.
- Lifecycle: DRAFT -> PREVIEW -> FINALIZED -> SETTLED (automatic when everyone is square and the pot is empty).
