import { Cpu, Database, FileText, Play, Scale, ShieldCheck, Upload, UserCheck, type LucideIcon } from "lucide-react";

export type SectionId = "import" | "datasets" | "rules" | "models" | "judge" | "runs" | "review" | "reports";

/** `step` is the number in the loop; Data rules is not a step of it. */
export type Section = { id: SectionId; label: string; icon: LucideIcon; description: string; step?: number };

/** The Data factory sections: the seven steps of the loop in order, then Data rules. */
export const SECTIONS: Section[] = [
  { id: "import", label: "Import", icon: Upload, step: 1, description: "Import a file of test cases. Each import is kept as an immutable version." },
  { id: "datasets", label: "Check & approve", icon: Database, step: 2, description: "The imported datasets, their versions and cases. Check a version for sensitive data and approve it before it can run." },
  { id: "models", label: "Models", icon: Cpu, step: 3, description: "The models to test, with capabilities and prices, taken from this project's providers." },
  { id: "runs", label: "Run", icon: Play, step: 4, description: "Plan a run (dataset version, models, budget, cost check), follow it live and read the results." },
  { id: "judge", label: "Judge", icon: Scale, step: 5, description: "The model that scores the answers and the scoring guide it uses. A judge from another model family than the tested models is recommended." },
  { id: "review", label: "Your votes", icon: UserCheck, step: 6, description: "Vote on answers by hand. The judge's score is shown after your vote." },
  { id: "reports", label: "Report", icon: FileText, step: 7, description: "Run reports and comparisons between runs. Copy as Markdown, save as PDF, or download Markdown, CSV, Excel and JSON." },
  { id: "rules", label: "Data rules", icon: ShieldCheck, description: "What the sensitive-data check looks for in this project." },
];

/** A valid section id for a `tab` query value; missing or unknown means datasets. */
export function sectionFromTab(tab?: string): SectionId {
  return SECTIONS.find((s) => s.id === tab)?.id ?? "datasets";
}
