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
test("dish browsing and saved restaurants survive navigation", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(process.env.TEST_URL || "http://127.0.0.1:4317");
  const label = page.locator(".featureMenu strong");
  await expect(label).toBeVisible();
  const first = (await label.textContent())!;
  await page.getByRole("button", { name: "Next dish" }).click();
  await expect(label).not.toHaveText(first);
  await page.keyboard.press("ArrowLeft");
  await expect(label).toHaveText(first);
  const choice = page.locator(".taste").nth(1);
  await expect(choice.locator(".foodPhoto")).toBeVisible();
  await choice.click();
  await expect(choice).toHaveAttribute("aria-pressed", "true");
  await expect(label).not.toHaveText(first);
  const restaurant = await page.locator(".featureMenu small").innerText();
  await page.locator(".plate").click();
  await expect(page.locator("dialog")).toContainText(restaurant);
  await expect(page.locator(".menuItem").first()).toBeVisible();
  await page.getByLabel("Close", { exact: true }).click();
  const card = page.locator(".restaurantTile").first();
  const savedName = await card.locator("strong").innerText();
  await card.locator(".savePlace").click();
  await page.reload();
  await page.getByRole("button", { name: "Saved (1)" }).click();
  await expect(page.locator(".card")).toHaveCount(1);
  await expect(card.locator("strong")).toHaveText(savedName);
  await card.locator(".savePlace").click();
  await expect(page.locator(".card")).toHaveCount(0);
  await page.getByText("Show all restaurants").click();
  await expect(page.locator(".card")).toHaveCount(20);
});
test("the mobile dock opens favorites and returns to the restaurant list", async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.emulateMedia({ reducedMotion: "reduce", colorScheme: "dark" });
  await page.goto(process.env.TEST_URL || "http://127.0.0.1:4317");
  await page.locator(".landingBrowse").click();
  const dock = page.getByRole("navigation", { name: "Quick navigation" });
  await expect(dock).toBeVisible();
  await page.locator(".savePlace").first().click();
  await dock.getByLabel("Your favorites").click();
  await expect(page.locator(".card")).toHaveCount(1);
  await dock.getByLabel("Browse all restaurants").click({ timeout: 3500 });
  await expect(page.locator(".card")).toHaveCount(20);
  await dock.getByLabel("Home").click();
  await expect(page.locator(".plate")).toBeInViewport();
});
test("food scene follows the pointer and respects reduced motion", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 820 });
  await page.goto(process.env.TEST_URL || "http://127.0.0.1:4317");
  const hero = page.locator(".landingHero");
  await expect(page.locator(".plate")).toBeVisible();
  await expect
    .poll(() =>
      page
        .locator(".feast img")
        .evaluateAll((els) =>
          els.every((el) => (el as HTMLImageElement).naturalWidth > 0),
        ),
    )
    .toBe(true);
  await page.mouse.move(310, 210);
  await expect
    .poll(() =>
      hero.evaluate((el) => (el as HTMLElement).style.getPropertyValue("--mx")),
    )
    .not.toBe("");
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.mouse.move(900, 300);
  await expect
    .poll(() =>
      hero.evaluate((el) => (el as HTMLElement).style.getPropertyValue("--mx")),
    )
    .toBe("");
});

test("send a homepage craving once and leave the cart untouched", async ({
  page,
}) => {
  let chats = 0;
  page.on("request", (request) => {
    if (request.method() === "POST" && request.url().endsWith("/api/chat"))
      chats++;
  });
  await page.goto(process.env.TEST_URL || "http://127.0.0.1:4317");
  await page
    .getByLabel("Ask Genie about food")
    .fill("Suggest a meal under ₹400");
  await page.getByRole("button", { name: "Ask Genie", exact: true }).click();
  await expect(page.locator(".mine")).toHaveCount(1);
  await expect(page.locator(".mealOffer").first()).toBeVisible({
    timeout: 20000,
  });
  await expect(page.locator(".emptyBag")).toBeVisible();
  expect(chats).toBe(1);
});

test("searching a dish opens a filtered menu and clearing it restores the catalog", async ({
  page,
}) => {
  await page.goto(process.env.TEST_URL || "http://127.0.0.1:4317");
  const input = page.locator("#explore input[type=search]");
  await input.fill("idli");
  const first = page.locator(".card").first();
  await expect(first.locator(".coverDish")).toContainText(/idli/i);
  await first.click();
  await expect(page.getByLabel("Search this menu")).toHaveValue("idli");
  await expect(page.locator(".menuItem").first()).toContainText(/idli/i);
  await page.getByLabel("Close", { exact: true }).click();
  await page.getByRole("button", { name: "Reset", exact: true }).click();
  await expect(page.locator(".card")).toHaveCount(20);
});
