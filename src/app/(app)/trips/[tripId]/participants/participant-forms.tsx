"use client";

import { useActionState } from "react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Field, FormFeedback, SubmitButton, type FormState } from "@/components/form-kit";
import { addParticipantAction, setActiveAction, updateParticipantAction } from "./actions";

export function AddParticipantForm({ tripId, disabled }: { tripId: string; disabled?: boolean }) {
  const [state, action] = useActionState<FormState, FormData>(addParticipantAction.bind(null, tripId), {});
  const e = state.fieldErrors ?? {};
  return (
    <form action={action} className="space-y-3 rounded-xl border bg-white p-4">
      <h2 className="font-medium">Add participant</h2>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Full name" name="fullName" errors={e.fullName}>
          <Input id="fullName" name="fullName" defaultValue={state.values?.fullName} required disabled={disabled} />
        </Field>
        <Field label="Phone (optional)" name="phone" errors={e.phone}>
          <Input id="phone" name="phone" type="tel" defaultValue={state.values?.phone} disabled={disabled} />
        </Field>
      </div>
      <FormFeedback state={state} />
      {disabled ? <p className="text-sm text-muted-foreground">This trip is locked.</p> : <SubmitButton>Add participant</SubmitButton>}
    </form>
  );
}

export function EditParticipantForm({
  tripId, participantId, fullName, phone, disabled,
}: { tripId: string; participantId: string; fullName: string; phone: string; disabled?: boolean }) {
  const [state, action] = useActionState<FormState, FormData>(updateParticipantAction.bind(null, tripId, participantId), {});
  const e = state.fieldErrors ?? {};
  return (
    <form action={action} className="space-y-3 rounded-xl border bg-white p-4">
      <h2 className="font-medium">Details</h2>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Full name" name="fullName" errors={e.fullName}>
          <Input id="fullName" name="fullName" defaultValue={state.values?.fullName ?? fullName} required disabled={disabled} />
        </Field>
        <Field label="Phone" name="phone" errors={e.phone}>
          <Input id="phone" name="phone" type="tel" defaultValue={state.values?.phone ?? phone} disabled={disabled} />
        </Field>
      </div>
      <FormFeedback state={state} />
      {disabled ? null : <SubmitButton>Save</SubmitButton>}
    </form>
  );
}

export function ActiveToggle({
  tripId, participantId, active, disabled,
}: { tripId: string; participantId: string; active: boolean; disabled?: boolean }) {
  const [state, action] = useActionState<FormState, FormData>(setActiveAction.bind(null, tripId, participantId, !active), {});
  return (
    <form action={action} className="space-y-2">
      <FormFeedback state={state} confirmLabel={active ? "Confirm deactivate" : "Confirm reactivate"} />
      <Button type="submit" variant="outline" size="sm" disabled={disabled}>
        {active ? "Deactivate" : "Reactivate"}
      </Button>
    </form>
  );
}
