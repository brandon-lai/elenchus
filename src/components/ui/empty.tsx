import { cn } from "@/lib/utils"

// Empty states read like the blank page of an exam booklet: left-aligned,
// a serif line saying what belongs here, and the one action that fills it.
function Empty({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="empty"
      className={cn("flex w-full min-w-0 flex-col items-start gap-4 border-y border-rule py-8", className)}
      {...props}
    />
  )
}

function EmptyTitle({ className, ...props }: React.ComponentProps<"h2">) {
  return (
    <h2 data-slot="empty-title" className={cn("font-serif text-preamble text-foreground", className)} {...props} />
  )
}

function EmptyDescription({ className, ...props }: React.ComponentProps<"p">) {
  return (
    <p
      data-slot="empty-description"
      className={cn("max-w-prose text-sm text-foreground-2 [&>a]:underline", className)}
      {...props}
    />
  )
}

function EmptyContent({ className, ...props }: React.ComponentProps<"div">) {
  return <div data-slot="empty-content" className={cn("flex flex-wrap items-center gap-2", className)} {...props} />
}

export { Empty, EmptyTitle, EmptyDescription, EmptyContent }
