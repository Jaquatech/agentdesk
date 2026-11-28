import { useState } from "react";
import { post } from "../../api.ts";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { Field } from "../../components/ui.tsx";
import { testBody, type TryResult } from "./rules.ts";

/**
 * Runs the selected rule, or all enabled rules, on a sample text. The server stores nothing and no model is called.
 * The text stays when another rule is selected.
 */
export function TryRules({ projectId, selected, rulesKey }: { projectId: number; selected: string | null; rulesKey: string }) {
  const [text, setText] = useState("");
  const [all, setAll] = useState(false);
  const [result, setResult] = useState<{ for: string; data: TryResult } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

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
    <Card className="max-w-2xl" role="region" aria-label="Test">
      <CardHeader><CardTitle>Test</CardTitle></CardHeader>
      <CardContent className="flex flex-col gap-3 text-sm">
      <p className="text-xs text-muted-foreground">Nothing is saved and nothing is sent to a model. The rules run on this computer.</p>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Field label="Input"><Textarea rows={6} value={text} onChange={(e) => setText(e.target.value)} /></Field>
        <Field label="Output"><Textarea rows={6} readOnly value={shown?.output ?? ""} /></Field>
      </div>
      <div className="flex flex-wrap items-center gap-4">
        <Button variant="outline" disabled={busy || text === "" || (!all && selected === null)} onClick={() => void run()}>Run</Button>
        <label className="flex items-center gap-2">
          <Checkbox checked={all} onCheckedChange={(v) => setAll(v === true)} />
          All enabled rules
        </label>
        {error && <p role="alert" className="text-destructive">{error}</p>}
      </div>
      {shown && (
        <div role="status">
          {shown.matches.length === 0 ? <p>No sensitive data found.</p> : (
            <Table aria-label="Matches">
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
        </div>
      )}
      </CardContent>
    </Card>
  );
}
