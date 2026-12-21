import { test, expect } from "@playwright/test";
test.use({ launchOptions: { executablePath: process.env.CHROME_PATH } });
test("chat stays reachable and menu scrolling is isolated across screen sizes", async ({
  page,
}) => {
  test.setTimeout(90000);
  await page.goto(process.env.TEST_URL || "http://127.0.0.1:4317");
  await page.getByText("Try Genie free").click();
  await expect(page.getByLabel("New chat")).toBeEnabled({ timeout: 15000 });
  await expect(page.locator("link[rel=icon]")).toHaveAttribute(
    "href",
    "/favicon.svg",
  );
  for (const selector of [".brand img", ".genieAvatar"]) {
    await expect
      .poll(() =>
        page
          .locator(selector)
          .evaluate((img: HTMLImageElement) => img.naturalWidth),
      )
      .toBeGreaterThan(0);
  }
  await page
    .getByLabel("Message Genie")
    .fill("One regular lemon rice from Chaat Hub 1");
  await page.getByLabel("Send message").click();
  await expect(page.getByText("Yes, confirm")).toBeVisible({ timeout: 18000 });
  for (const [width, height] of [
    [320, 568],
    [352, 620],
    [360, 640],
    [390, 844],
    [393, 852],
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
    if (width === 1280 || width === 352)
      await page.screenshot({
        path: "test-results/brand-" + width + ".png",
        clip: { x: 0, y: 0, width, height: 174 },
      });
    expect.soft(m[0]).toBeLessThanOrEqual(width);
    expect.soft(m[1]).toBeLessThanOrEqual(height);
    expect.soft(m[2]).toBeGreaterThan(85);
    expect.soft(m[3]).toBe(0);
    if (width === 844)
      await page.screenshot({ path: "test-results/landscape.png" });
  }
  await page.setViewportSize({ width: 360, height: 640 });
  for (const message of [
    "Make that two",
    "Take one off",
    "Show my bill",
    "Review order",
  ]) {
    await page.getByLabel("Message Genie").fill(message);
    await page.getByLabel("Send message").click();
    await expect(page.getByLabel("New chat")).toBeEnabled({ timeout: 15000 });
  }
  const transcript = page.locator(".transcript");
  await expect
    .poll(() =>
      transcript.evaluate((el) =>
        Math.abs(el.scrollHeight - el.scrollTop - el.clientHeight),
      ),
    )
    .toBeLessThan(3);
  await expect(page.getByText("Yes, confirm")).toBeInViewport();
  const price = page.locator(".offerStats b").last();
  await expect(price).toBeInViewport();
  expect(
    await price.evaluate(
      (el) =>
        el.scrollWidth <= el.clientWidth &&
        el.clientHeight <=
          Math.ceil(parseFloat(getComputedStyle(el).lineHeight)),
    ),
  ).toBe(true);
  await page.screenshot({ path: "test-results/small-chat.png" });
  await transcript.evaluate((el) => (el.scrollTop = 0));
  await expect(page.locator(".mine").first()).toBeInViewport();
  await expect(page.getByLabel("Message Genie")).toBeInViewport();
  await page.locator(".card").filter({ hasText: "Royal Co 19" }).click();
  await expect(page.locator(".menuItem").first()).toBeVisible();
  await page.locator(".menuItem").last().scrollIntoViewIfNeeded();
  await expect.soft(page.getByLabel("Close", { exact: true })).toBeInViewport();
  await page.screenshot({ path: "test-results/scrolled-menu.png" });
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
