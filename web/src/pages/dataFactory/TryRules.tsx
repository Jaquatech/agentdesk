import { useState } from "react";
import { post } from "../../api.ts";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { Field } from "../../components/ui.tsx";
import type { TryResult } from "./rules.ts";

/** Runs the project's rules on a sample text. The server stores nothing and no model is called. */
export function TryRules({ projectId, rulesKey }: { projectId: number; rulesKey: string }) {
  const [text, setText] = useState("");
  const [result, setResult] = useState<{ for: string; data: TryResult } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const run = async () => {
    setBusy(true);
    setError(null);
    try {
      setResult({ for: rulesKey, data: await post<TryResult>(`/api/projects/${projectId}/data-rules/test`, { text }) });
    } catch (e) {
      setResult(null);
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  // A result of older rules is not shown as if it were current.
  const shown = result && result.for === rulesKey ? result.data : null;

  return (
    <Card className="min-w-0">
      <CardHeader><CardTitle>Try it</CardTitle></CardHeader>
      <CardContent className="flex flex-col gap-3 text-sm">
        <Field label="Sample text" hint="Nothing is saved and nothing is sent to a model. The rules run on this computer.">
          <Textarea rows={5} value={text} onChange={(e) => setText(e.target.value)} />
        </Field>
        <div><Button variant="outline" disabled={busy || text === ""} onClick={() => void run()}>Try the rules</Button></div>
        {error && <p role="alert" className="text-destructive">{error}</p>}
        {shown && (
          <div className="flex flex-col gap-3" role="status">
            <div>
              <span className="text-xs text-muted-foreground">Text after replacing</span>
              <p className="whitespace-pre-wrap break-words rounded-md border p-2">{shown.output}</p>
            </div>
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
