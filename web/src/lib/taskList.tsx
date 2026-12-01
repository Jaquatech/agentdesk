import { Children, cloneElement, isValidElement, type ReactNode } from "react";

const BOX = /^\s*\[([ xX])\]\s+/;

/** `[ ] text` or `[x] text` at the start of a list item: whether it is ticked and the text without the marker. Null for other text. */
export function parseBox(text: string): { checked: boolean; rest: string } | null {
  const m = BOX.exec(text);
  return m ? { checked: m[1] !== " ", rest: text.slice(m[0].length) } : null;
}

function box(checked: boolean) {
  return <input type="checkbox" checked={checked} disabled readOnly aria-label={checked ? "Done" : "Not done"} className="mr-1.5 align-middle" />;
}

/** The children of a Markdown list item with a leading `[ ]` / `[x]` shown as a read-only checkbox. The stored text is not changed. */
export function withBox(children: ReactNode): ReactNode {
  const list = Children.toArray(children);
  const first = list[0];
  if (typeof first === "string") {
    const b = parseBox(first);
    return b ? [box(b.checked), b.rest, ...list.slice(1)] : children;
  }
  // A loose list wraps the text in a paragraph.
  if (isValidElement<{ children?: ReactNode }>(first) && first.type === "p") {
    return [cloneElement(first, { key: "p" }, withBox(first.props.children)), ...list.slice(1)];
  }
  return children;
}
