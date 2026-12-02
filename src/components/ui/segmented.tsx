import { Radio as RadioPrimitive } from "@base-ui/react/radio"
import { RadioGroup as RadioGroupPrimitive } from "@base-ui/react/radio-group"
import { cn } from "@/lib/utils"

// A single-choice segmented control. Built on RadioGroup rather than a toggle
// group so screen readers hear "radio, 1 of 2" and arrow keys move the choice.
// Concentric radii: segment 6px + 2px padding = 8px group.
function Segmented({ className, ...props }: RadioGroupPrimitive.Props) {
  return (
    <RadioGroupPrimitive
      data-slot="segmented"
      className={cn("inline-flex w-fit items-stretch gap-0.5 rounded-lg bg-secondary p-0.5", className)}
      {...props}
    />
  )
}

function SegmentedItem({ className, children, ...props }: RadioPrimitive.Root.Props) {
  return (
    <RadioPrimitive.Root
      data-slot="segmented-item"
      className={cn(
        "relative inline-flex h-8 min-w-0 items-center justify-center gap-1.5 rounded-md px-3 text-sm font-medium whitespace-nowrap text-muted-foreground outline-none focus-ring transition-[color,background-color,box-shadow,scale] duration-150 ease-out hover:text-foreground motion-safe:not-data-disabled:active:scale-[0.96] data-checked:bg-background data-checked:text-foreground data-checked:shadow-ring data-disabled:opacity-50 pointer-coarse:h-11",
        className
      )}
      {...props}
    >
      {children}
    </RadioPrimitive.Root>
  )
}

export { Segmented, SegmentedItem }
