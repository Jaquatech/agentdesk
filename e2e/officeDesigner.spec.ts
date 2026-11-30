import { expect, test } from "@playwright/test";

// The Office designer: add rooms, save, reload, remove them again. The spec ends with the layout it started
// with (the same rooms), so the Office and Mission control specs that read rooms are not affected.

test("a room added in the designer is saved, survives a reload and can be removed again", async ({ page }) => {
  const problems: string[] = [];
  page.on("pageerror", (e) => problems.push(e.message));
  page.on("console", (m) => { if (m.type() === "error") problems.push(m.text()); });
  await page.goto("/");
  await page.getByLabel("Username").fill("tester");
  await page.getByLabel("Password").fill("password123");
  await page.keyboard.press("Enter");
  await expect(page.getByText("Red Dust Gadgets").first()).toBeVisible();

  await page.goto("/#/office-settings");
  const rooms = page.getByRole("list", { name: "Rooms in the office" });
  await expect(rooms.getByRole("button", { name: "Lobby", exact: true })).toBeVisible();
  // the lobby is fixed: no buttons to move or remove it
  await expect(page.getByRole("button", { name: "Remove Lobby" })).toHaveCount(0);

  const add = page.getByRole("group", { name: "Add a room" });
  await add.getByRole("button", { name: "Spa", exact: true }).click();
  await add.getByRole("button", { name: "Spa", exact: true }).click();
  await expect(rooms.getByRole("button", { name: "Spa", exact: true })).toBeVisible();
  await expect(rooms.getByRole("button", { name: "Spa 2", exact: true })).toBeVisible();
  await expect(page.getByLabel("Name on the door")).toHaveValue("Spa 2");

  await page.getByRole("button", { name: "Save office" }).click();
  await expect(page.getByText("Office saved")).toBeVisible();

  await page.reload();
  await expect(rooms.getByRole("button", { name: "Spa", exact: true })).toBeVisible();
  await expect(rooms.getByRole("button", { name: "Spa 2", exact: true })).toBeVisible();

  await page.getByRole("button", { name: "Remove Spa 2", exact: true }).click();
  await page.getByRole("button", { name: "Remove Spa", exact: true }).click();
  await expect(rooms.getByRole("button", { name: /^Spa/ })).toHaveCount(0);
  await page.getByRole("button", { name: "Save office" }).click();
  await expect(page.getByText("Office saved")).toBeVisible();

  await page.reload();
  await expect(rooms.getByRole("button", { name: "Lobby", exact: true })).toBeVisible();
  await expect(rooms.getByRole("button", { name: /^Spa/ })).toHaveCount(0);

  expect(problems).toEqual([]);
});
