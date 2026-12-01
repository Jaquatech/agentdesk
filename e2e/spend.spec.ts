import { expect, test } from "@playwright/test";

// Spend & limits: the week against the limit, the limits box, and what each model is used for. Read-only.
test("the usage page opens with the last 7 days and the limits, and keeps its filter", async ({ page }) => {
  await page.goto("/");
  await page.getByLabel("Username").fill("tester");
  await page.getByLabel("Password").fill("password123");
  await page.keyboard.press("Enter");
  await expect(page.getByText("Red Dust Gadgets").first()).toBeVisible();

  await page.goto("/#/usage");
  const main = page.getByRole("main");
  await expect(main.getByText("Last 7 days", { exact: true })).toBeVisible();
  await expect(main.getByText("Limits", { exact: true })).toBeVisible();
  await expect(main.getByRole("columnheader", { name: "Used for" })).toBeVisible();
  await expect(main.getByRole("combobox", { name: "Kind of work" })).toBeVisible();
  await expect(main.getByRole("combobox", { name: "Project" })).toBeVisible();
  await expect(main.getByText("Limits count all projects.")).toBeVisible();
});

test("choosing a project puts it in the CSV link", async ({ page }) => {
  await page.goto("/");
  await page.getByLabel("Username").fill("tester");
  await page.getByLabel("Password").fill("password123");
  await page.keyboard.press("Enter");
  await expect(page.getByText("Red Dust Gadgets").first()).toBeVisible();

  await page.goto("/#/usage");
  const main = page.getByRole("main");
  await main.getByRole("combobox", { name: "Project" }).click();
  await page.getByRole("option", { name: "Red Dust Gadgets" }).click();
  await expect(main.getByRole("link", { name: /CSV/ })).toHaveAttribute("href", /project=\d+/);
});
