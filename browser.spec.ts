import { test, expect } from "@playwright/test";
test.use({ launchOptions: { executablePath: process.env.CHROME_PATH } });
test("local mobile signup, browse and logout", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 810 });
  await page.goto("http://127.0.0.1:4317");
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  await expect(page.locator(".card")).toHaveCount(20);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    375,
  );
  await page.locator(".card").first().click();
  await expect(page.locator(".menuItem").first()).toBeVisible();
  const sizes = await page
    .locator(".menuItem")
    .evaluateAll((items) =>
      items.reduce((n, i) => n + (i.querySelectorAll("option").length || 1), 0),
    );
  expect(sizes).toBe(25);
  await button("Close").click();
  await page.locator("header .account").click();
  await button("Create account").click();
  const email = "test-" + Date.now() + "@example.org",
    password = crypto.randomUUID();
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.locator("dialog .ink").click();
  await expect(page.getByText("Sign in with your email and password.")).toBeVisible();
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.locator("dialog .ink").click();
  await page.getByLabel("Home city").selectOption("Pune");
  await page.getByLabel("Delivery address").fill("Test address");
  await page.getByLabel("peanut").check();
  await button("Save preferences").click();
  await expect(page.locator(".conversation .genieHeading")).toContainText(
    "Pune",
  );
  await page.reload();
  await button("Profile").click();
  await expect(page.getByLabel("peanut")).toBeChecked();
  await button("Sign out").click();
  await expect(button("Sign in")).toBeVisible();
  await button("Sign in").click();
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.locator("dialog .ink").click();
  await expect(page.locator(".conversation .genieHeading")).toContainText(
    "Pune",
  );
  await button("Profile").click();
  await expect(page.getByLabel("peanut")).toBeChecked();
  await button("Sign out").click();
  await expect(button("Sign in")).toBeVisible();
});
