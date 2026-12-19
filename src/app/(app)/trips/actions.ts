"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth/session";
import { guarded, type FormState } from "@/lib/actions/guard";
import { changeTripStatus, createTrip, updateTrip } from "@/lib/services/trips";
import { flattenErrors, formValues, tripSchema } from "@/lib/validation";

export async function createTripAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  const values = formValues(formData);
  const parsed = tripSchema.safeParse(values);
  if (!parsed.success) return { fieldErrors: flattenErrors(parsed.error), values };

  const state = await guarded(values, async () => {
    const trip = await createTrip(user.id, parsed.data);
    values.__newTripId = trip.id;
    return "Trip created";
  });
  if (state.ok) redirect(`/trips/${values.__newTripId}`);
  return state;
}

export async function updateTripAction(tripId: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  const values = formValues(formData);
  const parsed = tripSchema.safeParse(values);
  if (!parsed.success) return { fieldErrors: flattenErrors(parsed.error), values };

  const state = await guarded(values, async () => {
    await updateTrip(user.id, tripId, parsed.data, values.confirmed === "1");
    return "Trip updated";
  });
  if (state.ok) {
    revalidatePath(`/trips/${tripId}`, "layout");
    // Keep the saved values visible in the form.
    return { ...state, values };
  }
  return state;
}

export async function changeStatusAction(tripId: string, status: "ACTIVE" | "COMPLETED" | "ARCHIVED"): Promise<void> {
  const user = await requireUser();
  await changeTripStatus(user.id, tripId, status);
  revalidatePath("/trips");
  revalidatePath(`/trips/${tripId}`, "layout");
}
