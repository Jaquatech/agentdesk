import { expect, test } from "@playwright/test";

// The office page: a tab per room over the canvas and a hidden list of the agents for screen readers.
// Read-only: the spec changes nothing in the demo, so it can run anywhere in the order of the others.

test("the room tabs move the pressed state and the hidden list names the agents", async ({ page }) => {
  const problems: string[] = [];
  page.on("pageerror", (e) => problems.push(e.message));
  page.on("console", (m) => { if (m.type() === "error") problems.push(m.text()); });
  await page.goto("/");
  await page.getByLabel("Username").fill("tester");
  await page.getByLabel("Password").fill("password123");
  await page.keyboard.press("Enter");
  await expect(page.getByText("Red Dust Gadgets").first()).toBeVisible();

  await page.goto("/#/office");
  const rooms = page.getByRole("group", { name: "Rooms" });
  const whole = rooms.getByRole("button", { name: "Whole office", exact: true });
  await expect(whole).toHaveAttribute("aria-pressed", "true");

  const kitchen = rooms.getByRole("button", { name: "Kitchen", exact: true });
  await expect(kitchen).toBeVisible();
  await kitchen.click();
  await expect(kitchen).toHaveAttribute("aria-pressed", "true");
  await expect(whole).toHaveAttribute("aria-pressed", "false");

  await whole.click();
  await expect(whole).toHaveAttribute("aria-pressed", "true");
  await expect(kitchen).toHaveAttribute("aria-pressed", "false");

  const list = page.getByRole("list", { name: "Agents in the office" });
  for (const name of ["Nova", "Orbit", "Comet"]) await expect(list).toContainText(name);

  expect(problems).toEqual([]);
});
