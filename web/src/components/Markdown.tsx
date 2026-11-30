import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";

// Every model-written text goes through this: GitHub-style Markdown (tables, task lists, strikethrough, autolinks).
// Without remark-gfm a table arrives as one run-on paragraph. Raw HTML stays off (react-markdown's default).
const plugins = [remarkGfm];

export default function Markdown({ children }: { children?: string | null }) {
  return <ReactMarkdown remarkPlugins={plugins} components={{ table: (p) => <div className="md-table"><table {...p} /></div> }}>{children ?? ""}</ReactMarkdown>;
}
