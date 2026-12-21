import { test, expect } from "@playwright/test";
test.use({ launchOptions: { executablePath: process.env.CHROME_PATH } });
test("chat stays reachable and menu scrolling is isolated across screen sizes", async ({
  page,
}) => {
  test.setTimeout(90000);
  await page.goto(process.env.TEST_URL || "http://127.0.0.1:4317");
  await page.getByText("Try Genie free").click();
  await expect(page.getByLabel("New chat")).toBeEnabled();
  await page
    .getByLabel("Message Genie")
    .fill("One regular idli from Chaat Hub 1");
  await page.getByLabel("Send message").click();
  await expect(page.getByText("Yes, confirm")).toBeVisible({ timeout: 18000 });
  for (const [width, height] of [
    [320, 568],
    [360, 640],
    [844, 390],
    [820, 1024],
    [1280, 720],
    [1440, 900],
  ]) {
    await page.setViewportSize({ width, height });
    await page.evaluate(() => window.scrollTo(0, 0));
    const m = await page.evaluate(() => {
      const rect = (s: string) =>
        document.querySelector(s)!.getBoundingClientRect();
      const chat = document.querySelector(".transcript")!;
      return [
        document.documentElement.scrollWidth,
        rect(".compose").bottom,
        rect(".transcript").height,
        chat.scrollWidth - chat.clientWidth,
      ];
    });
    console.log(width, m);
    expect.soft(m[0]).toBeLessThanOrEqual(width);
    expect.soft(m[1]).toBeLessThanOrEqual(height);
    expect.soft(m[2]).toBeGreaterThan(85);
    expect.soft(m[3]).toBe(0);
  }
  await page.setViewportSize({ width: 360, height: 640 });
  await page.locator(".card").filter({ hasText: "Royal Co 19" }).click();
  await expect(page.locator(".menuItem").first()).toBeVisible();
  await page.locator(".menuItem").last().scrollIntoViewIfNeeded();
  await expect.soft(page.getByLabel("Close", { exact: true })).toBeInViewport();
  const y = await page.evaluate(() => window.scrollY);
  await page.mouse.move(180, 460);
  await page.mouse.wheel(0, 2800);
  await page.evaluate(
    () =>
      new Promise((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(resolve)),
      ),
  );
  expect.soft(await page.evaluate(() => window.scrollY)).toBe(y);
  await page.getByLabel("Close", { exact: true }).click();
  await expect(page.locator("dialog")).toHaveCount(0);
});
