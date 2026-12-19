import * as React from "react";
import { cn } from "@/lib/utils";

function SelectInner({ className, ...props }: React.ComponentProps<"select">) {
  return (
    <select
      className={cn(
        "h-9 w-full rounded-md border border-input bg-transparent px-3 text-sm shadow-xs outline-none",
        "focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:opacity-50",
        className,
      )}
      {...props}
    />
  );
}

/**
 * A plain <select> styled like the shadcn Input: reliable on mobile and with form actions.
 *
 * React 19 resets an uncontrolled form after every action. Inputs pick up a changed
 * defaultValue on that reset but <select> does not, so a choice echoed back by the server
 * (validation error / confirmation step) would silently revert. Keying on the default
 * remounts the select with the echoed value.
 */
export function NativeSelect(props: React.ComponentProps<"select">) {
  return <SelectInner key={String(props.defaultValue ?? "")} {...props} />;
}
