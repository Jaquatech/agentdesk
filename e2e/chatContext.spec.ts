import { expect, test } from "@playwright/test";

test("a project chat has a side column with the team and wiki links", async ({ page }) => {
  await page.goto("/");
  await page.getByLabel("Username").fill("tester");
  await page.getByLabel("Password").fill("password123");
  await page.keyboard.press("Enter");
  await expect(page.getByText("Red Dust Gadgets").first()).toBeVisible();

  await page.getByRole("link", { name: "Sprint planning" }).click();
  const side = page.getByRole("complementary", { name: "About this chat" });
  await expect(side.getByRole("heading", { name: "This chat" })).toBeVisible();
  await expect(side.getByText("Mission Control")).toBeVisible();
  await expect(side.getByRole("heading", { name: "Wiki pages" })).toBeVisible();
  await expect(side.getByRole("link").first()).toBeVisible();
});
