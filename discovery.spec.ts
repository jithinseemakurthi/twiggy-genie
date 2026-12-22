import { test, expect } from "@playwright/test";
test.use({ launchOptions: { executablePath: process.env.CHROME_PATH } });

test("browse open menus and compare starting prices on mobile", async ({
  page,
}) => {
  await page.goto(process.env.TEST_URL || "http://127.0.0.1:4317");
  const surprise = page.getByRole("button", { name: /Surprise me/ });
  await expect(surprise).toBeVisible();
  for (const width of [320, 360, 390, 430, 700, 768, 840, 1024, 1440]) {
    await page.setViewportSize({ width, height: 850 });
    await page.evaluate(() => document.fonts.ready);
    await expect(surprise).toBeInViewport({ ratio: 0.99 });
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(width);
    expect(
      await page
        .locator("nav[aria-label=Cuisine]")
        .evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
    ).toBe(true);
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await surprise.click();
  await expect(page.locator(".menuItem").first()).toBeVisible();
  await page.getByLabel("Close", { exact: true }).click();
  await page.getByLabel("Sort restaurants").selectOption("Lowest price");
  const prices = await page
    .locator(".menuStats span:first-child")
    .allTextContents();
  const values = prices.map((text) => Number(text.replace(/\D/g, "")));
  expect(values.length).toBeGreaterThan(1);
  expect(values).toEqual([...values].sort((a, b) => a - b));
  await page.getByRole("button", { name: "Open now" }).click();
  await expect(page.locator(".card.closed")).toHaveCount(0);
  await page.getByRole("button", { name: "Reset", exact: true }).click();
  await expect(page.getByLabel("Sort restaurants")).toHaveValue("Featured");
});
