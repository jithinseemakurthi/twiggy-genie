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
  await expect(page.locator(".dish")).toHaveCount(25);
  await button("Close").click();
  await button("Sign in").click();
  await button("Create account").click();
  await page.getByLabel("Email").fill("test-" + Date.now() + "@example.org");
  await page.getByLabel("Password").fill(crypto.randomUUID());
  await button("Create account").click();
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
});
