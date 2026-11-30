import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { passFloor, scale } from "./chart.ts";
import { percent, type RunReport } from "./report.ts";

const W = 640;
const H = 300;
const PAD = 56;
const usd = (n: number) => (n === 0 ? "$0" : n < 0.01 ? `$${n.toFixed(4)}` : `$${n.toFixed(2)}`);

/** Quality against cost: one dot per judged model of the report, with a text table for the same numbers. Nothing with fewer than two judged models. */
export function QualityCostChart({ report }: { report: RunReport }) {
  const models = report.models
    .filter((m) => m.pass_rate !== null && m.judged > 0)
    .map((m) => ({ name: m.model, cost: m.cost_usd, pass: Math.round((m.pass_rate ?? 0) * 100) }));
  if (models.length < 2) return null;
  const dots = scale(models, W, H, PAD);
  const lo = passFloor(models);
  const maxCost = Math.max(...models.map((m) => m.cost));
  const cases = report.dataset.case_count;
  return (
    <Card className="min-w-0 shrink-0">
      <CardHeader><CardTitle><h2>Quality against cost</h2></CardTitle></CardHeader>
      <CardContent className="flex flex-col gap-2">
        <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Pass rate against cost for each judged model; the table below has the same numbers" className="h-auto w-full max-w-3xl">
          <line x1={PAD} y1={H - PAD} x2={W - PAD} y2={H - PAD} className="stroke-border" />
          <line x1={PAD} y1={PAD} x2={PAD} y2={H - PAD} className="stroke-border" />
          <text x={PAD} y={H - PAD + 16} fontSize={11} className="fill-muted-foreground">$0</text>
          <text x={W - PAD} y={H - PAD + 16} fontSize={11} textAnchor="end" className="fill-muted-foreground">{usd(maxCost)}</text>
          <text x={PAD - 8} y={H - PAD} fontSize={11} textAnchor="end" className="fill-muted-foreground">{lo}%</text>
          <text x={PAD - 8} y={PAD + 4} fontSize={11} textAnchor="end" className="fill-muted-foreground">100%</text>
          <text x={W / 2} y={H - 10} fontSize={12} textAnchor="middle" className="fill-muted-foreground">cost for {cases} cases</text>
          <text transform={`translate(14 ${H / 2}) rotate(-90)`} fontSize={12} textAnchor="middle" className="fill-muted-foreground">pass rate</text>
          {dots.map((d, i) => (
            <g key={i}>
              <circle cx={d.x} cy={d.y} r={5} className="fill-primary" />
              <text x={d.labelLeft ? d.x - 9 : d.x + 9} y={d.y + 4} fontSize={12} textAnchor={d.labelLeft ? "end" : "start"} className="fill-foreground">
                {models[i].name} · {models[i].pass}% · {usd(models[i].cost)}
              </text>
            </g>
          ))}
        </svg>
        <Table className="sr-only">
          <caption>Pass rate and cost for {cases} cases</caption>
          <TableHeader><TableRow><TableHead>Model</TableHead><TableHead>Pass rate</TableHead><TableHead>Cost</TableHead></TableRow></TableHeader>
          <TableBody>
            {models.map((m) => (
              <TableRow key={m.name}><TableCell>{m.name}</TableCell><TableCell>{percent(m.pass / 100)}</TableCell><TableCell>{usd(m.cost)}</TableCell></TableRow>
            ))}
          </TableBody>
        </Table>
      </CardContent>
    </Card>
  );
}
