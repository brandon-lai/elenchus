// The 1200x630 social card, drawn with the app's own CSS and level components.
// scripts/brand.mjs screenshots it into public/og.png.
import { createRoot } from "react-dom/client"

import "@/index.css"
import { SubskillRow } from "@/components/level"
import { GLOSS, PRONUNCIATION } from "@/lib/site"

const rows = [
  { id: "btree", name: "B-tree lookups", level: 5 },
  { id: "composite", name: "Composite indexes", level: 4 },
  { id: "planner", name: "Planner choices", level: 2 },
]

function Card() {
  return (
    <div className="flex h-[630px] w-[1200px] flex-col bg-background px-[72px] pt-16 pb-14 text-foreground">
      <div className="flex items-baseline gap-4">
        <span className="font-heading text-[2.25rem] leading-none font-semibold tracking-[-0.015em]">Elenchus</span>
        <span className="text-[1.125rem] text-muted-foreground">
          {PRONUNCIATION}: {GLOSS}
        </span>
      </div>
      <div className="mt-auto flex items-end gap-16">
        <div className="flex-1">
          <p className="text-[1.125rem] text-muted-foreground">Question 1 of 4</p>
          <p className="mt-4 font-heading text-[2.875rem] leading-[1.18] tracking-[-0.01em] text-balance">
            How does Postgres find the row for <code className="font-mono text-[0.86em]">id = 42</code>, and how many
            pages does it read to get there?
          </p>
        </div>
        <div className="w-[340px] shrink-0 divide-y divide-rule border-y border-rule">
          {rows.map((s) => (
            <SubskillRow key={s.id} s={s} focus={s.id === "composite"} target={4} />
          ))}
        </div>
      </div>
      <p className="mt-12 border-t border-rule pt-5 text-[1.125rem] text-foreground-2">
        One question at a time. A live map of what you know. Progress that saves itself.
      </p>
    </div>
  )
}

createRoot(document.getElementById("root")!).render(<Card />)
