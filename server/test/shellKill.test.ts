import { describe, it, expect } from "vitest";
import { tmpdir } from "node:os";
import { runCommandLine } from "../src/orchestrator/shell.ts";

const alive = (pid: number) => { try { process.kill(pid, 0); return true; } catch { return false; } };
// A chain, so bash cannot simply exec the command: the command runs as bash's child.
const LONG = `echo start; node -e "console.log(process.pid); setTimeout(() => {}, 20000)"`;

describe.skipIf(process.platform === "win32")("runCommandLine ends what the command started", () => {
  it("on Stop", async () => {
    const ctrl = new AbortController();
    let pid = 0;
    const t0 = Date.now();
    const done = runCommandLine(LONG, "auto", { cwd: tmpdir(), signal: ctrl.signal, onLine: (l) => { if (/^\d+$/.test(l)) pid = Number(l); } });
    while (!pid) await new Promise((r) => setTimeout(r, 20));
    ctrl.abort();
    const r = await done;
    expect(r.code).not.toBe(0);
    expect(Date.now() - t0).toBeLessThan(5000);
    await new Promise((r) => setTimeout(r, 100));
    expect(alive(pid)).toBe(false);
  });

  it("on timeout", async () => {
    let pid = 0;
    const t0 = Date.now();
    const r = await runCommandLine(LONG, "auto", { cwd: tmpdir(), timeoutMs: 1500, onLine: (l) => { if (/^\d+$/.test(l)) pid = Number(l); } });
    expect(r.timedOut).toBe(true);
    expect(Date.now() - t0).toBeLessThan(5000);
    await new Promise((r) => setTimeout(r, 100));
    expect(pid).toBeGreaterThan(0);
    expect(alive(pid)).toBe(false);
  });
});
