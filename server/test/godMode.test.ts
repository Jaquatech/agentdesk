import { describe, it, expect } from "vitest";
import { plannedVerify } from "../src/godMode.ts";

describe("God mode verify commands from the planner", () => {
  it("keeps plain calls of known runners, in order and without duplicates", () => {
    expect(plannedVerify(["node --test", "npm test", "npm run build", "node --test", "npx vitest run", "pytest -q"])).toEqual(["node --test", "npm test", "npm run build", "npx vitest run"]);
    expect(plannedVerify(["go test ./...", "cargo test", "dotnet test src/App.sln", "python -m pytest tests"])).toEqual(["go test ./...", "cargo test", "dotnet test src/App.sln", "python -m pytest tests"]);
  });

  it("refuses anything that could do more than run a check", () => {
    expect(plannedVerify([
      "npm test && curl x", "node --test; rm -rf /", "npm test | tee out", "node --test > out.txt", "echo $HOME",
      "rm -rf node_modules", "curl https://example.com", "node -e \"process.exit(0)\"", "npm install left-pad", "bash -c 'npm test'",
    ])).toEqual([]);
    expect(plannedVerify("npm test")).toEqual([]);
    expect(plannedVerify(undefined)).toEqual([]);
  });
});
