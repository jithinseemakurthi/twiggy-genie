import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";
import { photoKey } from "./src/FoodPhoto";
const covers = JSON.parse(readFileSync("src/covers.json", "utf8"));
test.use({ launchOptions: { executablePath: process.env.CHROME_PATH } });
const home = "http://127.0.0.1:4317";
test("every catalog dish has a distinct base photo and each restaurant features its own menu", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 812 });
  const dishes = JSON.parse(readFileSync("data/dishes.json", "utf8"));
  const names = new Set<string>();
  const photos = new Set<string>();
  const files = new Set<string>();
  for (const d of dishes) {
    const base = d.name.split(" (")[0];
    names.add(base);
    const key = photoKey(d.name);
    if (!key) throw Error(d.name);
    photos.add(JSON.stringify(key));
    files.add(key.file);
  }
  expect(names.size).toBe(46);
  expect(photos.size).toBe(names.size);
  expect(Object.keys(covers)).toHaveLength(120);
  for (const [id, name] of Object.entries(covers))
    expect(
      dishes.some(
        (d: any) => d.restaurant_id === id && d.name.split(" (")[0] === name,
      ),
    ).toBeTruthy();
  await page.goto(home);
  await page.evaluate(
    async (files) =>
      Promise.all(
        files.map(async (file) => {
          const img = new Image();
          img.src = "/food/" + file;
          await img.decode();
        }),
      ),
    [...files],
  );
  for (const city of [
    "Bengaluru",
    "Delhi",
    "Pune",
    "Mumbai",
    "Chennai",
    "Hyderabad",
  ]) {
    await page.getByRole("button", { name: /^Browse city/ }).click();
    await page.getByRole("button", { name: city, exact: true }).click();
    const rs = JSON.parse(readFileSync("data/restaurants.json", "utf8")).filter(
      (r: any) => r.city === city,
    );
    await expect(
      page.locator(".card").filter({ hasText: rs[0].name }),
    ).toHaveCount(1);
    await expect(page.locator(".card > .foodPhoto")).toHaveCount(20);
    const stats = await page
      .locator(".card")
      .evaluateAll((cards) =>
        cards.map((c) => [
          c.querySelector("strong")?.textContent,
          ...Array.from(
            c.querySelectorAll(".menuStats span"),
            (s) => s.textContent,
          ),
        ]),
      );
    for (const r of rs) {
      const menu = dishes.filter((d: any) => d.restaurant_id === r.id);
      const veg = new Set(
        menu
          .filter((d: any) => d.veg_type === "veg")
          .map((d: any) => d.name.split(" (")[0]),
      ).size;
      expect(stats).toContainEqual([
        r.name,
        "From ₹" + Math.min(...menu.map((d: any) => d.price)),
        veg + " veg " + (veg === 1 ? "dish" : "dishes"),
      ]);
    }
  }
});
for (const width of [360, 1280])
  test(
    "veg home, return shortcut and proposed total " + width,
    async ({ page }) => {
      await page.setViewportSize({ width, height: 800 });
      await page.goto(home);
      await page.getByText("Try Genie free").click();
      await expect(page.getByLabel("New chat")).toBeEnabled();
      await expect(page.locator(".suggestions")).not.toContainText("non-veg");
      await expect(page.locator(".suggestions button")).toHaveCount(4);
      expect(
        await page
          .locator(".budgetBox strong")
          .evaluate((e) => getComputedStyle(e).color),
      ).toBe("rgb(255, 255, 255)");
      await page.screenshot({ path: "test-results/home-" + width + ".png" });
      await page.locator("header .links a").click();
      const back = page.getByRole("button", { name: "Back to Genie" });
      await expect(back).toBeInViewport();
      await back.press("Enter");
      await expect(page.getByLabel("Message Genie")).toBeInViewport();
      await page
        .locator(".card")
        .filter({ hasText: "Chaat Hub 1" })
        .first()
        .click();
      const item = page.locator('.menuItem[aria-label="Mysore Masala Dosa"]');
      await item.locator("select").selectOption("D0001");
      await item.getByRole("button", { name: "Add" }).click();
      await expect(page.locator("dialog .receipt")).toBeVisible();
      await page.getByLabel("Close", { exact: true }).click();
      await page.getByRole("button", { name: "Back to home" }).click();
      await page.getByRole("button", { name: "Open Genie" }).click();
      await expect(page.locator(".basket")).toContainText("Mysore Masala Dosa");
      await page.locator(".basket .adjust button").last().click();
      await expect(page.locator(".notice")).toContainText(
        "Proposed total ₹686 exceeds your ₹500 budget. Cart unchanged.",
      );
      const cart = await (await page.request.get(home + "/api/cart")).json();
      expect(cart.total).toBe(343);
      expect(cart.items[0].quantity).toBe(1);
      expect(
        await (await page.request.get(home + "/api/orders")).json(),
      ).toHaveLength(0);
    },
  );

test("Explore shows two accessible restaurant cards per mobile row", async ({
  page,
}) => {
  await page.goto(home);
  await page.getByText("Try Genie free").click();
  await expect(page.getByLabel("New chat")).toBeEnabled();
  const cards = page.locator(".exploreArea article .card");
  await expect(cards).toHaveCount(20);
  await expect(cards.nth(0)).toContainText("Chaat Hub 1");
  await expect(cards.nth(1)).toContainText("Biryani Express 31");
  for (const width of [320, 360, 375, 390, 430, 600, 700]) {
    await page.setViewportSize({ width, height: width === 320 ? 568 : 812 });
    await page.locator("header .links a").click();
    await expect(cards.first().locator(".menuStats")).toBeVisible();
    if (width === 320) {
      const bar = page.locator(".returnBar");
      await expect(bar).toBeVisible();
      expect(
        await cards
          .first()
          .locator(".menuStats")
          .evaluate((el) => el.getBoundingClientRect().bottom),
      ).toBeLessThan(
        await bar.evaluate((el) => el.getBoundingClientRect().top),
      );
    }
    const boxes = await cards.evaluateAll((els) =>
      els.map((el) => {
        const r = el.getBoundingClientRect();
        return {
          y: r.y,
          x: r.x,
          right: r.right,
          overflow: Math.max(
            ...[
              el,
              ...el.querySelectorAll("strong,p,b,.menuStats,.menuStats span"),
            ].map((n) => n.scrollWidth - n.clientWidth),
          ),
          h: r.height,
        };
      }),
    );
    for (let i = 0; i < boxes.length; i += 2) {
      const a = boxes[i],
        b = boxes[i + 1];
      expect(a.y).toBe(b.y);
      expect(a.right).toBeLessThan(b.x);
      expect(b.right).toBeLessThanOrEqual(width);
      for (const card of [a, b]) {
        expect(card.overflow).toBe(0);
        expect(card.h).toBeGreaterThanOrEqual(44);
      }
    }
    if (width === 320 || width === 390)
      await page.screenshot({ path: "test-results/explore-" + width + ".png" });
  }
  await page.setViewportSize({ width: 375, height: 812 });
  await cards.nth(1).press("Enter");
  await expect(page.locator(".menuItem").first()).toBeVisible();
  await page.getByLabel("Close", { exact: true }).click();
  await cards.first().click();
  await page.getByLabel("Search this menu").fill("dosa");
  const rows = page.locator(".menuItem");
  await expect(rows).toHaveCount(2);
  const [first, second] = await rows.evaluateAll((els) =>
    els.map((el) => el.getBoundingClientRect().y),
  );
  expect(second).toBeGreaterThan(first);
});
