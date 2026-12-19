import "server-only";
import { DomainError, NeedsConfirmation } from "@/lib/services/core";
import type { FormState } from "@/components/form-kit";

export type { FormState };

/**
 * Runs a mutation and converts business outcomes into form state:
 *  - DomainError        -> inline error (safe to show)
 *  - NeedsConfirmation  -> confirmation panel; the form re-submits with confirmed=1
 *  - anything else      -> logged server-side, generic message to the user
 * On success the echoed values are dropped so the form resets.
 */
export async function guarded(values: Record<string, string>, run: () => Promise<string>): Promise<FormState> {
  try {
    return { ok: true, message: await run() };
  } catch (err) {
    if (err instanceof NeedsConfirmation) return { confirm: { message: err.message, details: err.details }, values };
    if (err instanceof DomainError) return { error: err.message, values };
    // Next.js redirect()/notFound() signal through thrown errors and must pass through.
    if (err instanceof Error && "digest" in err) throw err;
    console.error("Action failed:", err instanceof Error ? err.message : "unknown error");
    return { error: "Something went wrong. Nothing was saved. Please try again.", values };
  }
}
