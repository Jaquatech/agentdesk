import { expect, test } from "@playwright/test";

// Project wiki and Documents: three columns on a wide window, the context column hides below 1300px. Read-only.
test("the wiki shows the index size and a context column that hides on a narrower window", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  await page.getByLabel("Username").fill("tester");
  await page.getByLabel("Password").fill("password123");
  await page.keyboard.press("Enter");
  await expect(page.getByText("Red Dust Gadgets").first()).toBeVisible();

  await page.goto("/#/wiki/1");
  const main = page.getByRole("main");
  await expect(main.getByText("tokens for the index agents see")).toBeVisible();
  await expect(main.getByRole("complementary", { name: "Context" })).toBeVisible();

  await page.setViewportSize({ width: 1200, height: 900 });
  await expect(main.getByRole("complementary", { name: "Context" })).toBeHidden();
});

test("documents say they are read-only for agents", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  await page.getByLabel("Username").fill("tester");
  await page.getByLabel("Password").fill("password123");
  await page.keyboard.press("Enter");
  await expect(page.getByText("Red Dust Gadgets").first()).toBeVisible();

  await page.goto("/#/documents");
  await expect(page.getByRole("main").getByText("for agents")).toBeVisible();
  await expect(page.getByRole("main").getByText("read-only", { exact: true })).toBeVisible();
});
