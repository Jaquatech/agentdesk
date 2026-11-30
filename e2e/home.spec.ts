import { expect, test } from "@playwright/test";

// Mission control: the start page shows a greeting, what needs the user and today's spend. No particular task is asserted.
test("the start page is mission control", async ({ page }) => {
  await page.goto("/");
  await page.getByLabel("Username").fill("tester");
  await page.getByLabel("Password").fill("password123");
  await page.keyboard.press("Enter");
  await expect(page.getByText("Red Dust Gadgets").first()).toBeVisible();

  await page.goto("/#/home");
  const main = page.getByRole("main");
  await expect(main.getByRole("heading", { name: /Good (morning|afternoon|evening)/ })).toBeVisible();
  await expect(main.getByRole("heading", { name: "Needs you" })).toBeVisible();
  await expect(main.getByRole("heading", { name: "Spend today" })).toBeVisible();
});
