"use server";

import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth/session";
import { guarded, type FormState } from "@/lib/actions/guard";
import { addParticipant, setParticipantActive, updateParticipant } from "@/lib/services/participants";
import { flattenErrors, formValues, participantSchema } from "@/lib/validation";

function refresh(tripId: string) {
  revalidatePath(`/trips/${tripId}`, "layout");
}

export async function addParticipantAction(tripId: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  const values = formValues(formData);
  const parsed = participantSchema.safeParse(values);
  if (!parsed.success) return { fieldErrors: flattenErrors(parsed.error), values };
  const state = await guarded(values, async () => {
    await addParticipant(user.id, tripId, parsed.data, values.confirmed === "1");
    return `${parsed.data.fullName} added`;
  });
  if (state.ok) refresh(tripId);
  return state;
}

export async function updateParticipantAction(
  tripId: string, participantId: string, _prev: FormState, formData: FormData,
): Promise<FormState> {
  const user = await requireUser();
  const values = formValues(formData);
  const parsed = participantSchema.safeParse(values);
  if (!parsed.success) return { fieldErrors: flattenErrors(parsed.error), values };
  const state = await guarded(values, async () => {
    await updateParticipant(user.id, tripId, participantId, parsed.data);
    return "Participant updated";
  });
  if (state.ok) refresh(tripId);
  return state.ok ? { ...state, values } : state;
}

export async function setActiveAction(
  tripId: string, participantId: string, active: boolean, _prev: FormState, formData: FormData,
): Promise<FormState> {
  const user = await requireUser();
  const values = formValues(formData);
  const state = await guarded(values, async () => {
    await setParticipantActive(user.id, tripId, participantId, active, values.confirmed === "1");
    return active ? "Participant reactivated" : "Participant deactivated";
  });
  if (state.ok) refresh(tripId);
  return state;
}
