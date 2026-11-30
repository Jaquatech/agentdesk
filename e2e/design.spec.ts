import { expect, test } from "@playwright/test";

// The Night shift fonts and colours. Loading both faces proves the CSP (font-src 'self') lets the bundled files through.
test("fonts load and the dark theme uses the Night shift background", async ({ page }) => {
  await page.goto("/");
  await page.getByLabel("Username").fill("tester");
  await page.getByLabel("Password").fill("password123");
  await page.keyboard.press("Enter");
  await expect(page.getByText("Red Dust Gadgets").first()).toBeVisible();

  await page.goto("/#/version");
  await expect(page.getByRole("main")).toBeVisible();
  const heading = page.getByRole("heading").first();
  await expect(heading).toBeVisible();

  const faces = await page.evaluate(async () => ({
    sans: (await document.fonts.load('16px "Instrument Sans"')).length,
    display: (await document.fonts.load('16px "Bricolage Grotesque Variable"')).length,
  }));
  expect(faces.sans).toBeGreaterThan(0);
  expect(faces.display).toBeGreaterThan(0);

  expect(await page.evaluate(() => getComputedStyle(document.body).fontFamily)).toContain("Instrument Sans");
  expect(await heading.evaluate((el) => getComputedStyle(el).fontFamily)).toContain("Bricolage");
  expect(await page.evaluate(() => document.documentElement.classList.contains("dark"))).toBe(true);
  expect(await page.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe("rgb(15, 19, 34)");
});
