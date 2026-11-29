// Windows only. The `git` on PATH there is a small launcher that starts the real git.exe, so every call starts two
// processes. The tests start git hundreds of times and some came close to vitest's 5 s limit; with the real git first
// on PATH a call costs about half.
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join, resolve } from "node:path";

if (process.platform === "win32") {
  // <Git>/<ucrt64 or mingw64>/libexec/git-core -> <Git>/<same>/bin
  const bin = resolve(execFileSync("git", ["--exec-path"], { encoding: "utf8" }).trim(), "..", "..", "bin");
  const path = process.env.PATH ?? "";
  if (existsSync(join(bin, "git.exe")) && !path.startsWith(`${bin};`)) process.env.PATH = `${bin};${path}`;
}
