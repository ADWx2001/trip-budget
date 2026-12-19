"use client";

import { useActionState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Field, FormFeedback, SubmitButton, type FormState } from "@/components/form-kit";
import { createTripAction, updateTripAction } from "./actions";

export interface TripFormDefaults {
  name: string; destination: string; startDate: string; endDate: string;
  estimatedBudget: string; currency: string; contributionPerPerson: string;
}

export function TripForm({ tripId, defaults, locked }: { tripId?: string; defaults: TripFormDefaults; locked?: boolean }) {
  const [state, action] = useActionState<FormState, FormData>(
    tripId ? updateTripAction.bind(null, tripId) : createTripAction, {},
  );
  const v = (k: keyof TripFormDefaults) => state.values?.[k] ?? defaults[k];
  const e = state.fieldErrors ?? {};

  return (
    <form action={action} className="grid max-w-2xl gap-4 sm:grid-cols-2">
      <Field label="Trip name" name="name" errors={e.name} className="sm:col-span-2">
        <Input id="name" name="name" defaultValue={v("name")} required disabled={locked} />
      </Field>
      <Field label="Destination" name="destination" errors={e.destination} className="sm:col-span-2">
        <Input id="destination" name="destination" defaultValue={v("destination")} required disabled={locked} />
      </Field>
      <Field label="Start date" name="startDate" errors={e.startDate}>
        <Input id="startDate" name="startDate" type="date" defaultValue={v("startDate")} required disabled={locked} />
      </Field>
      <Field label="End date" name="endDate" errors={e.endDate}>
        <Input id="endDate" name="endDate" type="date" defaultValue={v("endDate")} required disabled={locked} />
      </Field>
      <Field label="Estimated budget" name="estimatedBudget" errors={e.estimatedBudget}>
        <Input id="estimatedBudget" name="estimatedBudget" inputMode="decimal" defaultValue={v("estimatedBudget")} required disabled={locked} />
      </Field>
      <Field label="Currency (ISO code)" name="currency" errors={e.currency}>
        <Input id="currency" name="currency" maxLength={3} defaultValue={v("currency")} required disabled={locked} />
      </Field>
      <Field label="Contribution per person" name="contributionPerPerson" errors={e.contributionPerPerson} className="sm:col-span-2"
        hint="Every participant pays the same agreed amount.">
        <Input id="contributionPerPerson" name="contributionPerPerson" inputMode="decimal" defaultValue={v("contributionPerPerson")} required disabled={locked} />
      </Field>
      <div className="space-y-3 sm:col-span-2">
        <FormFeedback state={state} confirmLabel="Confirm change" />
        {locked ? (
          <p className="text-sm text-muted-foreground">This trip is locked and can no longer be edited.</p>
        ) : (
          <SubmitButton>{tripId ? "Save changes" : "Create trip"}</SubmitButton>
        )}
        {!tripId ? <Button type="reset" variant="ghost" className="ml-2">Reset</Button> : null}
      </div>
    </form>
  );
}
