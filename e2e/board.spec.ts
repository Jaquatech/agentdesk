import { expect, test } from "@playwright/test";

// The tasks board and the agents roster on the demo seed. Read-only: nothing here changes a task or an agent.
test("the board has its six columns, and #/teams opens the Teams tab with specialties", async ({ page }) => {
  await page.goto("/");
  await page.getByLabel("Username").fill("tester");
  await page.getByLabel("Password").fill("password123");
  await page.keyboard.press("Enter");
  await expect(page.getByText("Red Dust Gadgets").first()).toBeVisible();

  await page.goto("/#/tasks");
  for (const title of ["Queued", "Building", "Checks", "Review", "Needs you", "Ready to merge"]) {
    await expect(page.getByRole("heading", { name: title, exact: true })).toBeVisible();
  }

  await page.goto("/#/teams");
  await expect(page.getByRole("tab", { name: "Teams", exact: true })).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("main").getByText("frontend").first()).toBeVisible();

  // The demo's models are scripted, so the edit dialog has no model recommendation.
  await page.goto("/#/agents");
  await page.getByRole("main").getByText("Nova").first().click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await expect(page.getByLabel("Max answer tokens")).toBeVisible();
  await expect(page.getByText(/Recommended for/)).toHaveCount(0);
});
