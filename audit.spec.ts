import { test, expect, type Page } from "@playwright/test";
test.use({ launchOptions: { executablePath: process.env.CHROME_PATH } });
const local = "http://127.0.0.1:4317";
for (const width of [320, 390, 1280]) {
  test(
    "restaurant shortcuts, keyboard focus and Back at " + width,
    async ({ page }) => {
      await page.setViewportSize({ width, height: width === 320 ? 568 : 820 });
      await demo(page);
      const link = page
        .locator("header")
        .getByRole("link", { name: "Explore restaurants" });
      const list = page.locator("#explore");
      await expect(link).toBeInViewport({ ratio: 0.99 });
      await link.focus();
      await page.keyboard.press("Enter");
      await expect(list).toBeFocused();
      await expect(page.getByRole("searchbox")).toBeInViewport();
      await page.keyboard.press("Tab");
      await expect(page.getByRole("searchbox")).toBeFocused();
      await page.goBack();
      await expect(link).toBeInViewport();
      if (width < 700)
        await page.getByLabel("View cart", { exact: true }).click();
      else
        await page
          .locator(".basket")
          .getByText("Edit", { exact: true })
          .click();
      await page
        .locator("dialog")
        .getByRole("link", { name: "Explore restaurants" })
        .click();
      await expect(page.locator("dialog")).toHaveCount(0);
      await expect(list).toBeFocused();
      await expect(page.locator(".card").first()).toBeInViewport();
      await page.screenshot({
        path: "test-results/restaurants-" + width + ".png",
      });
      await page.goBack();
      await expect(link).toBeInViewport();
      await page.locator(".emptyBag a").click();
      await expect(list).toBeFocused();
      await expect(page.getByRole("searchbox")).toBeInViewport();
    },
  );
}
test("ending a demo in a second tab safely closes the open profile", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await demo(page);
  await page.getByLabel("Profile", { exact: true }).click();
  await expect(page.locator(".profilePanel")).toBeVisible();
  await page.request.post(local + "/api/logout", { data: {} });
  await page.evaluate(() =>
    document.dispatchEvent(new Event("visibilitychange")),
  );
  await expect(page.getByText("Try Genie free")).toBeVisible();
  await expect(page.locator("dialog")).toHaveCount(0);
  expect(errors).toEqual([]);
});
test("failed initial catalog load is recoverable in place", async ({
  page,
}) => {
  await page.route(
    "**/api/restaurants?*",
    (r) =>
      r.fulfill({ status: 503, json: { error: "Temporarily unavailable" } }),
    { times: 1 },
  );
  await page.goto(local);
  await expect(page.getByText("Retry restaurants")).toBeVisible();
  await page.getByText("Retry restaurants").click();
  await expect(page.locator(".card")).toHaveCount(20);
});
for (const [description, response] of [
  [
    "Vite's HTML response",
    { contentType: "text/html", body: "<!doctype html>" },
  ],
  [
    "a null catalog response",
    { contentType: "application/json", body: "null" },
  ],
] as const) {
  test("keeps the landing usable after " + description, async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.route(
      "**/api/restaurants?*",
      (route) => route.fulfill({ status: 200, ...response }),
      { times: 1 },
    );
    await page.goto(process.env.TEST_URL || local);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await page.getByRole("button", { name: "Retry restaurants" }).click();
    await expect(page.locator(".card")).toHaveCount(20);
    expect(errors).toEqual([]);
  });
}
test("a review cannot be submitted after the five minute approval expires", async ({
  page,
}) => {
  await demo(page);
  await seedCart(page);
  await page.clock.install();
  await page.locator(".checkout").click();
  await expect(page.locator(".reviewPanel")).toBeVisible();
  await page.clock.fastForward(310000);
  await expect(page.locator(".cartPanel")).toBeVisible();
  expect(await get(page, "orders")).toHaveLength(0);
});
test("mobile cart loads after an initial cart read failure", async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 640 });
  await page.route(
    "**/api/cart",
    (r) => r.fulfill({ status: 503, json: { error: "Unable to load cart" } }),
    { times: 2 },
  );
  await page.goto(local);
  await page.getByText("Try Genie free").click();
  await expect(page.locator(".notice")).toBeVisible();
  await page.getByLabel("View cart", { exact: true }).click();
  await expect(page.locator("dialog")).toContainText("Your cart is empty");
  await page.getByLabel("Close", { exact: true }).click();
  await expect(page.getByLabel("New chat")).toBeEnabled();
});
test("expired chat approvals disappear and require a new review", async ({
  page,
}) => {
  await page.clock.install();
  await demo(page);
  await page
    .getByLabel("Message Genie")
    .fill("Get lemon rice from Chaat Hub 1");
  await page.getByLabel("Send message").click();
  await expect(page.getByText("Yes, confirm")).toBeEnabled({ timeout: 15000 });
  await page.clock.fastForward(310000);
  await expect(page.getByText("Yes, confirm")).toHaveCount(0);
  await expect(page.getByText(/Review ₹/)).toBeVisible();
  expect(await get(page, "orders")).toHaveLength(0);
});
const get = (page: Page, path: string) =>
  page.request.get(local + "/api/" + path).then((r) => r.json());
async function demo(page: Page, budget = 500) {
  await page.goto(local);
  await page.getByLabel("Demo budget").fill(String(budget));
  await page.getByText("Try Genie free").click();
  await expect(page.getByLabel("New chat")).toBeEnabled({ timeout: 15000 });
}
async function seedCart(page: Page, quantity = 1) {
  const [dish] = await (
    await page.request.post(local + "/api/search", {
      data: { q: "Lemon Rice (Regular)", restaurant: "R001" },
    })
  ).json();
  const response = await page.request.post(local + "/api/cart", {
    data: { action: "add", dish: dish.id, quantity },
  });
  expect(response.ok()).toBeTruthy();
  await page.reload();
  await expect(page.locator(".adjust")).toBeVisible();
  return dish;
}
async function resume(page: Page) {
  const refreshed = page.waitForResponse(
    (r) => r.url() === local + "/api/cart",
  );
  await page.evaluate(() =>
    document.dispatchEvent(new Event("visibilitychange")),
  );
  await (await refreshed).finished();
  await page.evaluate(
    () =>
      new Promise((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(resolve)),
      ),
  );
}
test("review survives tab resume, one simulated receipt", async ({ page }) => {
  await demo(page);
  await seedCart(page);
  await page.locator(".checkout").click();
  await expect(page.locator(".reviewPanel")).toBeVisible();
  await resume(page);
  await page.locator("dialog .ink").click();
  await expect(page.locator(".ordersPanel .receipt").first()).toContainText(
    "Lemon Rice",
  );
  expect(await get(page, "orders")).toHaveLength(1);
});
test("changed cart on resume needs a fresh review", async ({ page }) => {
  await demo(page);
  const dish = await seedCart(page);
  await page.locator(".checkout").click();
  await expect(page.locator(".reviewPanel")).toBeVisible();
  await page.request.post(local + "/api/cart", {
    data: { action: "set", dish: dish.id, quantity: 2 },
  });
  await resume(page);
  await expect(page.locator(".cartPanel")).toContainText("₹456");
  await expect(page.locator("dialog")).not.toContainText("Place order");
  expect(await get(page, "orders")).toHaveLength(0);
});
test("reduce quantity progressively after lowering the budget", async ({
  page,
}) => {
  await demo(page, 900);
  await seedCart(page, 3);
  await page.locator(".editBudget").click();
  await page.getByLabel("Budget per order", { exact: true }).fill("250");
  await page.getByText("Save budget").click();
  await expect(page.locator(".checkout")).toBeDisabled();
  await page.locator(".adjust button").first().click();
  await expect(page.locator(".grand")).toContainText("₹456");
  await expect(page.locator(".checkout")).toBeDisabled();
  await page.locator(".adjust button").first().click();
  await expect(page.locator(".grand")).toContainText("₹228");
  await expect(page.locator(".checkout")).toBeEnabled();
});
test("delivery city and menu stay consistent after changing city", async ({
  page,
}) => {
  await demo(page);
  await page.getByRole("button", { name: /^Browse city/ }).click();
  await page.getByRole("button", { name: "Mumbai", exact: true }).click();
  await expect(page.locator(".profilePanel")).toBeVisible();
  await expect(page.locator("[name=city]")).toHaveValue("Mumbai");
  await page.getByText("Save preferences").click();
  await expect(page.locator(".conversation .genieHeading")).toContainText(
    "Mumbai",
  );
  await expect(page.getByRole("button", { name: "Browse city, current city Mumbai" })).toBeVisible();
  expect((await get(page, "me")).profile.city).toBe("Mumbai");
});
test("failed menu request replaces loading indicator and can be retried", async ({
  page,
}) => {
  await page.goto(local);
  await page.route(
    "**/api/menu/*",
    (r) => r.fulfill({ status: 503, json: { error: "Try again" } }),
    { times: 1 },
  );
  await page.locator(".card").first().click();
  await expect(page.locator("dialog [role=alert]")).toBeVisible();
  await expect(page.getByText("Loading menu…")).toHaveCount(0);
  await page.getByText("Retry menu").click();
  await expect(page.locator(".menuItem").first()).toBeVisible();
});
test("profile city change removes filters absent in the new city", async ({
  page,
}) => {
  await demo(page);
  await page.getByRole("button", { name: "Street Food", exact: true }).click();
  await page.getByLabel("Profile", { exact: true }).click();
  await page.locator("[name=city]").selectOption("Pune");
  await page.getByText("Save preferences").click();
  await expect(page.locator(".conversation .genieHeading")).toContainText(
    "Pune",
  );
  await expect(page.locator("nav button").first()).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(page.locator(".card")).toHaveCount(20);
});
