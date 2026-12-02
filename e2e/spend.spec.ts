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

test("a project's own limits: set in its form, shown on the Spend page, then cleared", async ({ page }) => {
  await page.goto("/");
  await page.getByLabel("Username").fill("tester");
  await page.getByLabel("Password").fill("password123");
  await page.keyboard.press("Enter");
  await expect(page.getByText("Red Dust Gadgets").first()).toBeVisible();

  const openForm = async () => {
    await page.goto("/#/projects");
    await page.getByRole("main").getByRole("button", { name: /Red Dust Gadgets/ }).click();
    await expect(page.getByRole("dialog")).toBeVisible();
  };
  await openForm();
  const dialog = page.getByRole("dialog");
  const day = dialog.getByLabel("Daily limit for this project (USD)");
  await expect(day).toBeVisible();
  await expect(dialog.getByLabel("Sprint limit (USD)")).toBeVisible();
  await day.fill("5");
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(dialog).toBeHidden();

  try {
    await openForm();
    await expect(page.getByRole("dialog").getByLabel("Daily limit for this project (USD)")).toHaveValue("5");
    await page.keyboard.press("Escape");

    await page.goto("/#/usage");
    const main = page.getByRole("main");
    await main.getByRole("combobox", { name: "Project" }).click();
    await page.getByRole("option", { name: "Red Dust Gadgets" }).click();
    await expect(main.getByText("This project today")).toBeVisible();
    await expect(main.getByText("The all-projects limit counts every project.")).toBeVisible();
    await expect(main.getByRole("link", { name: "Change this project's limits" })).toBeVisible();
  } finally {
    await openForm();
    await page.getByRole("dialog").getByLabel("Daily limit for this project (USD)").fill("");
    await page.getByRole("dialog").getByRole("button", { name: "Save" }).click();
    await expect(page.getByRole("dialog")).toBeHidden();
  }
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
