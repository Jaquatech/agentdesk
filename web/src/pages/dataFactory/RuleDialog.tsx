import { useState } from "react";
import { post, put } from "../../api.ts";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Field, Modal } from "../../components/ui.tsx";
import { Choice, NoFillInput } from "../../components/inputs.tsx";
import { decodeText } from "../../lib/decodeText.ts";
import { parseListLines, ruleBody, type OwnRule } from "./rules.ts";

export type Terms = { people: string[]; terms: string[] };
/** What the dialog edits: a new own list or pattern, an own rule, or one of the two project word lists. */
export type RuleTarget =
  | { type: "new"; kind: "list" | "pattern" }
  | { type: "own"; rule: OwnRule }
  | { type: "terms"; which: "people" | "terms"; terms: Terms };

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));
const TITLES = { people: "Names of people", terms: "Other terms" };

/** Add or edit one rule. Server errors are shown in the dialog. */
export function RuleDialog({ projectId, target, onClose, onSaved }: {
  projectId: number; target: RuleTarget; onClose: () => void; onSaved: (savedId?: number) => void;
}) {
  const own = target.type === "own" ? target.rule : null;
  const [pickedKind, setPickedKind] = useState<"list" | "pattern">(target.type === "new" ? target.kind : "list");
  const kind: "list" | "pattern" = target.type === "new" ? pickedKind : own ? own.kind : "list";
  const fixed = target.type === "terms";
  const [name, setName] = useState(own?.name ?? "");
  const [label, setLabel] = useState(own?.label ?? "");
  const [body, setBody] = useState(own ? own.body : target.type === "terms" ? target.terms[target.which].join("\n") : "");
  const [ignoreCase, setIgnoreCase] = useState(own ? own.ignore_case === 1 : true);
  const [enabled, setEnabled] = useState(own ? own.enabled === 1 : true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const pickFile = async (file: File | undefined) => {
    if (!file) return;
    const decoded = decodeText(await file.arrayBuffer());
    setBody(decoded.text);
    setError(null);
  };

  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      if (target.type === "terms") {
        await put(`/api/projects/${projectId}/sensitive-terms`, { ...target.terms, [target.which]: parseListLines(body) });
      } else {
        const request = ruleBody({ kind, name, label, body, ignoreCase, enabled });
        if (own) {
          await put(`/api/data-rules/${own.id}`, request);
        } else {
          onSaved((await post<OwnRule>(`/api/projects/${projectId}/data-rules`, request)).id);
          return;
        }
      }
      onSaved();
    } catch (e) {
      setError(message(e));
      setBusy(false);
    }
  };

  const title = target.type === "terms" ? `Edit ${TITLES[target.which].toLowerCase()}`
    : own ? `Edit ${kind === "list" ? "word list" : "pattern"}` : "Add rule";

  return (
    <Modal
      title={title}
      onClose={onClose}
      footer={<>
        <Button variant="outline" onClick={onClose}>Cancel</Button>
        <Button disabled={busy} onClick={() => void save()}>Save</Button>
      </>}
    >
      {target.type === "new" && (
        <Field label="Kind">
          <Choice value={pickedKind} onValueChange={(v) => setPickedKind(v === "pattern" ? "pattern" : "list")} options={[{ value: "list", label: "Word list" }, { value: "pattern", label: "Pattern" }]} />
        </Field>
      )}
      {!fixed && <Field label="Name"><NoFillInput value={name} maxLength={60} onChange={(e) => setName(e.target.value)} /></Field>}
      {!fixed && (
        <Field label="Placeholder word" hint="Letters only, 2 to 20. A match becomes this word and a number, for example Customer_1.">
          <NoFillInput value={label} maxLength={20} onChange={(e) => setLabel(e.target.value)} />
        </Field>
      )}
      {kind === "list" ? (
        <Field label="Entries (one per line)" hint="End an entry with * to include word endings, for example Matt*.">
          <Textarea rows={8} value={body} onChange={(e) => setBody(e.target.value)} />
        </Field>
      ) : (
        <Field label="Pattern" hint="A regular expression. It must not match empty text and has a time limit.">
          <Textarea rows={3} className="font-mono" spellCheck={false} value={body} onChange={(e) => setBody(e.target.value)} />
        </Field>
      )}
      {kind === "list" && (
        <div className="flex flex-col gap-1">
          <Field label="Fill from a .txt file">
            <Input type="file" accept=".txt,text/plain" onChange={(e) => { void pickFile(e.target.files?.[0]); e.target.value = ""; }} />
          </Field>
          <p className="text-xs text-muted-foreground">The file replaces the entries above. It is read here and not sent anywhere until you save.</p>
        </div>
      )}
      {kind === "pattern" && (
        <label className="flex items-center gap-2 text-sm">
          <Checkbox checked={ignoreCase} onCheckedChange={(v) => setIgnoreCase(v === true)} />
          Ignore case
        </label>
      )}
      {!fixed && (
        <label className="flex items-center gap-2 text-sm">
          <Checkbox checked={enabled} onCheckedChange={(v) => setEnabled(v === true)} />
          On
        </label>
      )}
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    </Modal>
  );
}
