import { expect, test, type Page } from "@playwright/test";

// Read-only tests of the Data factory tabs against the demo seed (server/src/demoSeed.ts, project 1). They approve, import,
// delete, start, judge, vote and save nothing: every spec file shares one demo database.

async function signIn(page: Page) {
  const problems: string[] = [];
  page.on("pageerror", (e) => problems.push(e.message));
  page.on("console", (m) => { if (m.type() === "error") problems.push(m.text()); });
  await page.goto("/");
  await page.getByLabel("Username").fill("tester");
  await page.getByLabel("Password").fill("password123");
  await page.keyboard.press("Enter");
  await expect(page.getByText("Red Dust Gadgets").first()).toBeVisible();
  return problems;
}

// "Demo run" but not "Demo run, shorter prompt".
const DEMO_RUN = /^Demo run(?!,)/;
// The seven steps of the loop in order, then Data rules.
const TABS = [
  ["import", "Import"], ["datasets", "Check & approve"], ["models", "Models"], ["runs", "Run"], ["judge", "Judge"],
  ["review", "Your votes"], ["reports", "Report"], ["rules", "Data rules"],
] as const;
const steps = (page: Page) => page.getByRole("navigation", { name: "Data factory steps" });

test("every Data factory tab opens by address and shows its own text", async ({ page }) => {
  const problems = await signIn(page);
  const main = page.getByRole("main");
  const shows: Record<string, () => Promise<void>> = {
    import: () => expect(main.getByText("Import a dataset").first()).toBeVisible(),
    datasets: () => expect(main.getByRole("button", { name: /^support-questions/ })).toBeVisible(),
    rules: async () => {
      await expect(main.getByRole("button", { name: "Add rule" })).toBeVisible();
      await expect(main.getByRole("checkbox", { name: "All", exact: true })).toBeVisible();
      await expect(main.getByText("Run a test to see matches.")).toBeVisible();
    },
    models: () => expect(main.getByRole("button", { name: "Add model" }).first()).toBeVisible(),
    judge: () => expect(main.getByText("Scoring guide").first()).toBeVisible(),
    runs: () => expect(main.getByRole("button", { name: DEMO_RUN })).toBeVisible(),
    review: () => expect(main.getByRole("button", { name: DEMO_RUN })).toBeVisible(),
    reports: () => expect(main.getByRole("button", { name: DEMO_RUN })).toBeVisible(),
  };
  for (const [id, label] of TABS) {
    await page.goto(`/#/data-factory/1?tab=${id}`);
    await expect(steps(page).locator("[aria-current]")).toContainText(label);
    await shows[id]();
  }
  expect(problems).toEqual([]);
});

test("the stepper has seven numbered steps in order, then Data rules", async ({ page }) => {
  await signIn(page);
  await page.goto("/#/data-factory/1?tab=datasets");
  const items = steps(page).getByRole("listitem");
  await expect(items).toHaveCount(8);
  for (const [i, [, label]] of TABS.entries()) {
    const item = items.nth(i);
    await expect(item).toContainText(label);
    if (i < 7) await expect(item).toContainText(String(i + 1));
    else await expect(item.getByRole("link")).toHaveAttribute("href", /tab=rules/);
  }
  await expect(steps(page).locator('[aria-current="step"]')).toContainText("Check & approve");
  await page.goto("/#/data-factory/1?tab=rules");
  await expect(steps(page).locator('[aria-current="page"]')).toContainText("Data rules");
});

test("data rules: Input and Output are tall and Disable sits on the rule's name line", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await signIn(page);
  const main = page.getByRole("main");
  await page.goto("/#/data-factory/1?tab=rules");
  const input = main.getByRole("textbox", { name: "Input", exact: true });
  const output = main.getByRole("textbox", { name: "Output", exact: true });
  await expect(input).toBeVisible();
  for (const box of [input, output]) {
    const b = await box.boundingBox();
    expect(b!.height).toBeGreaterThanOrEqual(900 * 0.4);
  }
  const rule = main.getByRole("region", { name: "Selected rule" });
  const button = rule.getByRole("button", { name: /^(Disable|Enable)$/ });
  await expect(button).toBeVisible();
  const heading = await rule.locator("[data-slot=card-title]").boundingBox();
  const b = await button.boundingBox();
  expect(Math.abs((b!.y + b!.height / 2) - (heading!.y + heading!.height / 2))).toBeLessThan(heading!.height);
});

test("models: the open model shows its pass rate here and says where it comes from", async ({ page }) => {
  await signIn(page);
  const main = page.getByRole("main");
  await page.goto("/#/data-factory/1?tab=models");
  const list = main.getByRole("navigation", { name: "Models" });
  await list.getByRole("button").nth(1).click();
  await expect(main.getByText("Pass rate here", { exact: true })).toBeVisible();
  await expect(main.getByText("Pass rates come from judged runs in this project, not from a public benchmark.")).toBeVisible();
  await expect(list.getByText(/^pass (\d+%|—)$/).first()).toBeVisible();
});

test("the step links change the address and the current step", async ({ page }) => {
  await signIn(page);
  await page.goto("/#/data-factory/1?tab=datasets");
  const current = steps(page).locator('[aria-current="step"]');
  await steps(page).getByRole("link", { name: /^Run\b/ }).click();
  await expect(page).toHaveURL(/#\/data-factory\/1\?tab=runs/);
  await expect(current).toContainText("Run");
  await steps(page).getByRole("link", { name: /^Report\b/ }).click();
  await expect(page).toHaveURL(/#\/data-factory\/1\?tab=reports/);
  await expect(current).toContainText("Report");
  await expect(steps(page).locator("[aria-current]")).toHaveCount(1);
});

test("datasets: the unapproved sample says so and the approved one lists its cases", async ({ page }) => {
  await signIn(page);
  const main = page.getByRole("main");
  await page.goto("/#/data-factory/1?tab=datasets");
  await main.getByRole("button", { name: /^support-tickets/ }).click();
  await expect(main.getByText("Not approved", { exact: true }).first()).toBeVisible();
  await main.getByRole("button", { name: /^support-questions/ }).click();
  await expect(main.getByText("How do I reset my password?")).toBeVisible();
  await expect(main.getByText("How do I change the language?")).toBeVisible();
});

test("runs: the seeded Demo run shows its answers", async ({ page }) => {
  await signIn(page);
  const main = page.getByRole("main");
  await page.goto("/#/data-factory/1?tab=runs");
  await main.getByRole("button", { name: DEMO_RUN }).click();
  await expect(main.getByRole("heading", { name: "Answers" })).toBeVisible();
  // Each answer is the expected answer or the scripted "not sure" (evalCall.ts demoAnswer).
  const answer = /Use the 'Forgot password' link|Open Billing in your account|Check the tracking link|Yes, within one hour|Go to Settings, then Subscription|Update to the latest version|Yes, photograph the damage|Open Settings, then Language|I am not sure about this one/;
  await expect(main.getByRole("cell").filter({ hasText: answer }).first()).toBeVisible();
});

test("reports: the downloads answer and a comparison can be swapped", async ({ page }) => {
  await signIn(page);
  const main = page.getByRole("main");
  await page.goto("/#/data-factory/1?tab=reports");
  await main.getByRole("button", { name: DEMO_RUN }).click();
  for (const name of [".md", "CSV", "Excel", "JSON"]) {
    const link = main.getByRole("link", { name, exact: true });
    await expect(link).toBeVisible();
    const href = await link.getAttribute("href");
    expect(href).toBeTruthy();
    const res = await page.request.get(href!);
    expect(res.status(), name).toBe(200);
  }
  await main.getByRole("combobox", { name: "Compare with" }).click();
  await page.getByRole("option", { name: /^Demo run(, shorter prompt)? ·/ }).first().click();
  await expect(main.getByRole("button", { name: "Swap A and B" })).toBeVisible();
});
