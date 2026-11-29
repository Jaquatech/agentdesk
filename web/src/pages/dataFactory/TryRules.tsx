import { useId, useState, type ReactNode } from "react";
import { post } from "../../api.ts";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { testBody, type TryResult } from "./rules.ts";

/** Fixed height, not the text's: about 30% of the window when stacked, 50% side by side, never under 12rem; long text scrolls. */
const BOX = "field-sizing-fixed h-[30dvh] min-h-48 resize-y overflow-auto md:h-[50dvh]";

/**
 * Runs the selected rule, or all enabled rules, on a sample text. The server stores nothing and no model is called.
 * The text stays when another rule is selected. Renders three rows of boxes: Input and Output, `between` (the selected
 * rule), then Matches.
 */
export function TryRules({ projectId, selected, rulesKey, between }: { projectId: number; selected: string | null; rulesKey: string; between: ReactNode }) {
  const [text, setText] = useState("");
  const [all, setAll] = useState(false);
  const [result, setResult] = useState<{ for: string; data: TryResult } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const inputId = useId();
  const outputId = useId();

  const body = testBody(text, selected, all);
  // A result belongs to one input, rule, checkbox and set of rules; any change hides it.
  const current = JSON.stringify([body, rulesKey]);

  const run = async () => {
    setBusy(true);
    setError(null);
    try {
      setResult({ for: current, data: await post<TryResult>(`/api/projects/${projectId}/data-rules/test`, body) });
    } catch (e) {
      setResult(null);
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const shown = result && result.for === current ? result.data : null;

  return (
    <>
      <div className="grid shrink-0 grid-cols-1 gap-3 md:grid-cols-2">
        <Card size="sm" role="region" aria-labelledby={inputId}>
          <CardHeader><CardTitle id={inputId}>Input</CardTitle></CardHeader>
          <CardContent className="flex flex-col gap-3 text-sm">
            <Textarea className={BOX} aria-labelledby={inputId} value={text} onChange={(e) => setText(e.target.value)} />
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
              <Button variant="outline" disabled={busy || text === "" || (!all && selected === null)} onClick={() => void run()}>Run</Button>
              <label className="flex items-center gap-2">
                <Checkbox checked={all} onCheckedChange={(v) => setAll(v === true)} />
                All enabled rules
              </label>
              <p className="text-xs text-muted-foreground">Nothing is saved and nothing is sent to a model. The rules run on this computer.</p>
              {error && <p role="alert" className="text-destructive">{error}</p>}
            </div>
          </CardContent>
        </Card>
        <Card size="sm" role="region" aria-labelledby={outputId}>
          <CardHeader><CardTitle id={outputId}>Output</CardTitle></CardHeader>
          <CardContent>
            <Textarea className={BOX} readOnly aria-labelledby={outputId} value={shown?.output ?? ""} />
          </CardContent>
        </Card>
      </div>

      {between}

      <Card size="sm" className="shrink-0" role="region" aria-label="Matches">
        <CardHeader><CardTitle>Matches</CardTitle></CardHeader>
        <CardContent className="text-sm">
          {!shown ? <p className="text-muted-foreground">Run a test to see matches.</p> : shown.matches.length === 0 ? <p role="status">No sensitive data found.</p> : (
            <Table>
              <TableHeader><TableRow><TableHead>Value</TableHead><TableHead>Placeholder</TableHead></TableRow></TableHeader>
              <TableBody>
                {shown.matches.map((m, i) => (
                  <TableRow key={`${m.start}-${i}`}>
                    <TableCell className="break-all">{m.value}</TableCell>
                    <TableCell className="whitespace-nowrap">{m.placeholder}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </>
  );
}
