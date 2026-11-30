import { expect, test } from "@playwright/test";

// The frame every page shares: a header sentence, the live status strip and the grouped sidebar.
const pages = [
  { route: "#/tasks", purpose: /Every task is one branch/ },
  { route: "#/agents", purpose: /Who is on your team/ },
  { route: "#/usage", purpose: /What your team costs/ },
];

test("every page has its purpose sentence, the status strip and the sidebar links", async ({ page }) => {
  await page.goto("/");
  await page.getByLabel("Username").fill("tester");
  await page.getByLabel("Password").fill("password123");
  await page.keyboard.press("Enter");
  await expect(page.getByText("Red Dust Gadgets").first()).toBeVisible();

  for (const { route, purpose } of pages) {
    await page.goto(`/${route}`);
    await expect(page.getByRole("main").getByText(purpose)).toBeVisible();
    await expect(page.getByRole("main").getByText(/\d+ working/).first()).toBeVisible();
    await expect(page.getByRole("main").getByText(/Today \$/).first()).toBeVisible();
    const sidebar = page.locator("[data-sidebar='sidebar']").first();
    await expect(sidebar.getByRole("link", { name: "Projects", exact: true })).toBeVisible();
    await expect(sidebar.getByRole("link", { name: "Agents & teams", exact: true })).toBeVisible();
  }
});
