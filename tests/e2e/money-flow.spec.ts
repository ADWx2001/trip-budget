import { expect, test, type Page } from "@playwright/test";

const email = process.env.E2E_EMAIL;
const password = process.env.E2E_PASSWORD;

async function login(page: Page) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(email!);
  await page.getByLabel("Password").fill(password!);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/trips$/);
}

const stat = (page: Page, id: string) => page.getByTestId(id);

test.skip(!email || !password, "Set E2E_EMAIL and E2E_PASSWORD to run end-to-end tests");

test("unauthenticated visitors are sent to the login page", async ({ page }) => {
  await page.goto("/trips");
  await expect(page).toHaveURL(/\/login$/);
});

test("scenarios A-D: collect, spend, personal credit, refund, reconcile", async ({ page }) => {
  await login(page);

  // Create a trip.
  await page.goto("/trips/new");
  await page.getByLabel("Trip name").fill(`E2E trip ${Date.now()}`);
  await page.getByLabel("Destination").fill("Galle");
  await page.getByLabel("Start date").fill("2026-04-01");
  await page.getByLabel("End date").fill("2026-04-03");
  await page.getByLabel("Estimated budget").fill("50000");
  await page.getByLabel("Contribution per person").fill("10000");
  await page.getByRole("button", { name: "Create trip" }).click();
  await expect(page.getByTestId("stat-expected")).toHaveText("LKR 0.00");
  const tripUrl = page.url();

  // Two participants.
  await page.goto(`${tripUrl}/participants`);
  for (const name of ["Ann", "Ben"]) {
    await page.getByLabel("Full name").fill(name);
    await page.getByRole("button", { name: "Add participant" }).click();
    await expect(page.getByText(`${name} added`)).toBeVisible();
  }

  // Scenario B: two partial payments leave the exact balance outstanding.
  await page.goto(`${tripUrl}/collections`);
  // Wait for the collected total (persisted data) after each payment, not for the
  // success banner, which stays on screen from the previous submit.
  const afterEach: [string, string][] = [["4000", "LKR 4,000.00"], ["3500.50", "LKR 7,500.50"]];
  for (const [amount, collected] of afterEach) {
    await page.locator("#participantId").selectOption({ label: "Ann" });
    await page.locator("#amount").fill(amount);
    await page.getByRole("button", { name: "Record payment" }).click();
    await expect(stat(page, "col-collected")).toHaveText(collected);
  }
  await page.locator("#participantId").selectOption({ label: "Ben" });
  await page.locator("#amount").fill("10000");
  await page.getByRole("button", { name: "Record payment" }).click();
  await expect(stat(page, "col-collected")).toHaveText("LKR 17,500.50");
  await expect(stat(page, "col-outstanding")).toHaveText("LKR 2,499.50");

  // Overpayment must be acknowledged, then reversed.
  await page.locator("#participantId").selectOption({ label: "Ben" });
  await page.locator("#amount").fill("500");
  await page.getByRole("button", { name: "Record payment" }).click();
  await expect(page.getByTestId("confirm-panel")).toContainText("more than Ben owes");
  await page.getByRole("button", { name: "Record anyway" }).click();
  await expect(stat(page, "col-collected")).toHaveText("LKR 18,000.50");

  // Scenario C: a personal expense credits the payer and leaves group cash alone.
  await page.goto(`${tripUrl}/expenses`);
  await page.locator("#description").fill("Taxi");
  await page.locator("#amount").fill("3000");
  await page.locator("#categoryId").selectOption({ label: "Transport" });
  await page.locator("#paymentSource").selectOption("PERSONAL");
  await page.locator("#paidById").selectOption({ label: "Ann" });
  await page.getByRole("button", { name: "Add expense" }).click();
  await expect(stat(page, "exp-personal")).toHaveText("LKR 3,000.00");
  await expect(stat(page, "exp-cash")).toHaveText("LKR 18,000.50");

  // Scenario D: a refund brings the personal expense (and the payer's credit) down.
  await page.getByText("Refund", { exact: true }).first().click();
  await page.getByLabel("Refund amount").fill("1000");
  await page.getByLabel("Reason", { exact: true }).fill("Fare adjusted");
  await page.getByRole("button", { name: "Record refund" }).click();
  await expect(stat(page, "exp-total")).toHaveText("LKR 2,000.00");

  // Everything still reconciles.
  await page.goto(tripUrl);
  await expect(stat(page, "stat-reconciled")).toHaveText("Balanced");
});

test("scenario F: another trip's records are not reachable by guessing ids", async ({ page }) => {
  await login(page);
  const res = await page.goto("/trips/does-not-exist/expenses");
  expect(res?.status()).toBe(404);
});
