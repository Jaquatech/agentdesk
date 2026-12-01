import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";

// Every model-written text goes through this: GitHub-style Markdown (tables, task lists, strikethrough, autolinks).
// Without remark-gfm a table arrives as one run-on paragraph. Raw HTML stays off (react-markdown's default).
const plugins = [remarkGfm];
const table: Components["table"] = (p) => <div className="md-table"><table {...p} /></div>;

export default function Markdown({ children, components }: { children?: string | null; components?: Components }) {
  return <ReactMarkdown remarkPlugins={plugins} components={{ table, ...components }}>{children ?? ""}</ReactMarkdown>;
}
