import { expect, test, type Page } from "@playwright/test";

// The demo product manager answers a request with a draft that has an Assumed block (server/src/engines/demo.ts).
// The item this test creates is dropped again at the end so later specs find the demo as they expect.

async function signIn(page: Page) {
  await page.goto("/");
  await page.getByLabel("Username").fill("tester");
  await page.getByLabel("Password").fill("password123");
  await page.keyboard.press("Enter");
  await expect(page.getByText("Red Dust Gadgets").first()).toBeVisible();
}

test("a draft shows its assumptions, Change it only fills the box, Yes creates the item", async ({ page }) => {
  await signIn(page);
  await page.getByRole("link", { name: "Sprint planning" }).click();
  const box = page.getByRole("textbox");
  const title = "Add a dust filter report";
  await box.fill(title);
  await page.getByRole("button", { name: "Send" }).click();

  const card = page.getByRole("group", { name: "Draft backlog items" });
  await expect(card).toBeVisible();
  await expect(card.getByText("Assumed", { exact: true })).toBeVisible();
  await expect(card.getByText(title, { exact: true })).toBeVisible();

  // Keyboard: Change it fills the box with the text, focuses it, and sends nothing.
  const messages = await page.getByRole("button", { name: "Change it" }).count();
  expect(messages).toBe(1);
  await page.getByRole("button", { name: "Change it" }).focus();
  await page.keyboard.press("Enter");
  await expect(box).toHaveValue("Change the draft: ");
  await expect(box).toBeFocused();
  await expect(card).toHaveCount(1);
  await box.fill("");

  await page.getByRole("button", { name: "Yes, create it" }).focus();
  await page.keyboard.press("Enter");
  await expect(card.getByText("Created", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Yes, create it" })).toHaveCount(0);
  await expect(card.getByRole("link", { name: title })).toBeVisible();

  await page.goto("/#/scrum/1");
  await page.getByRole("tab", { name: /Backlog/ }).click();
  await page.getByText(title).first().click();
  const drop = page.getByRole("button", { name: "Drop item" });
  await expect(drop).toBeVisible();
  await drop.click();
  await expect(page.getByText("dropped").first()).toBeVisible();
});
