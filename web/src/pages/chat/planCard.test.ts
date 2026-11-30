import { describe, expect, it } from "vitest";
import { planRows, startLabel } from "./planCard.ts";

const agents = [{ id: 7, name: "Orbit", role: "worker" as const, context: "Specialty: frontend (React)\n\nYou are a developer." }];
const task = (id: number, worker_id: number | null) => ({ id, title: `Task ${id}`, worker_id });

describe("planRows", () => {
  it("numbers the tasks in order and names only a known worker", () => {
    const rows = planRows([task(10, null), task(11, 7), task(12, null)], agents);
    expect(rows.map((r) => r.n)).toEqual([1, 2, 3]);
    expect(rows.map((r) => r.id)).toEqual([10, 11, 12]);
    expect(rows.map((r) => r.who)).toEqual([undefined, "Orbit (developer · frontend)", undefined]);
  });
  it("gives no who for a worker that is not in the list", () => {
    expect(planRows([task(1, 99)], agents)[0].who).toBeUndefined();
  });
  it("is empty without tasks", () => {
    expect(planRows([], agents)).toEqual([]);
  });
  it("words the start button", () => {
    expect(startLabel(1)).toBe("Start 1 task");
    expect(startLabel(3)).toBe("Start 3 tasks");
  });
});
