import { test, expect } from "@playwright/test";
test.use({ launchOptions: { executablePath: process.env.CHROME_PATH } });
const home = process.env.TEST_URL || "http://127.0.0.1:4317";
test("diet-only chat and demo preferences with no address never edit a cart", async ({
  page,
}) => {
  await page.goto(home);
  await page.getByLabel("Demo diet").selectOption("nonveg");
  await page.getByText("Try Genie free").click();
  const read = async (path: string) =>
    (await page.request.get(home + "/api/" + path)).json();
  await expect(page.getByLabel("New chat")).toBeEnabled({ timeout: 15000 });
  const before = await read("cart");
  expect((await read("me")).profile.diet).toBe("nonveg");
  await page
    .getByLabel("Message Genie")
    .fill("Switch my saved diet to vegetarian.");
  await page.getByLabel("Send message").click();
  await expect(page.locator(".bot").last()).toContainText(
    "saved diet is now vegetarian",
  );
  await expect(page.getByLabel("New chat")).toBeEnabled();
  await expect(page.getByText("Yes, confirm")).toHaveCount(0);
  await expect(page.locator(".mealOffer")).toHaveCount(0);
  expect((await read("me")).profile.diet).toBe("veg");
  expect(await read("cart")).toEqual(before);
  await page.getByLabel("Edit preferences").click();
  await expect(page.locator('[name="address"]')).toHaveValue("");
  await page.locator('[name="diet"]').selectOption("nonveg");
  await page.getByText("Save preferences").click();
  await expect(page.locator("dialog")).toHaveCount(0);
  await page.reload();
  await expect(page.locator(".conversation .genieHeading")).toContainText(
    "Non-veg",
  );
  expect((await read("me")).profile).toMatchObject({
    diet: "nonveg",
    address: "",
    estimated: true,
  });
  expect(await read("cart")).toEqual(before);
  expect(await read("orders")).toHaveLength(0);
});
test("saved ₹500, request under ₹300 and active cart cap agree through rejection and clear", async ({
  page,
}) => {
  test.setTimeout(65000);
  await page.goto(home);
  await page.getByLabel("Demo diet").selectOption("nonveg");
  await page.getByText("Try Genie free").click();
  const read = async (path: string) =>
    (await page.request.get(home + "/api/" + path)).json();
  const header = page.locator(".budgetShortcut"),
    box = page.locator(".budgetBox");
  await page.getByLabel("Message Genie").fill("Suggest non-veg under ₹300");
  await page.getByLabel("Send message").click();
  await expect(header).toContainText("Request limit ₹299", { timeout: 20000 });
  await expect(box).toContainText("Saved budget ₹500");
  await page.getByText("Add it", { exact: true }).click();
  await expect(page.getByText("Yes, confirm")).toBeEnabled({ timeout: 15000 });
  const c = await read("cart");
  expect(c.budget).toBe(299);
  expect(c.items[0].veg_type).toBe("nonveg");
  expect(c.total).toBeLessThan(300);
  await page.reload();
  await expect(header).toHaveText("Cart limit ₹299 · Saved ₹500");
  await expect(box).toContainText("whole cart");
  await page.screenshot({ path: "test-results/limits.png" });
  await page.setViewportSize({ width: 375, height: 812 });
  await expect(header).toBeInViewport({ ratio: 0.99 });
  await page.screenshot({ path: "test-results/limits-mobile.png" });
  await page.locator(".adjust button").last().click();
  await expect(page.locator(".notice")).toContainText("₹299");
  expect((await read("cart")).items).toEqual(c.items);
  await page.getByLabel("Dismiss alert").click();
  await page.getByLabel("View cart", { exact: true }).click();
  await expect(page.locator("dialog .receipt")).toContainText(
    "Cart limit ₹299 · Saved budget ₹500",
  );
  await page.getByText("Clear cart", { exact: true }).click();
  await expect(page.locator("dialog")).toContainText("cart is empty");
  await page.getByLabel("Close", { exact: true }).click();
  await expect(header).toHaveText("Cart limit ₹500");
  await page.reload();
  await expect(header).toHaveText("Cart limit ₹500");
  expect((await read("me")).profile.budget).toBe(500);
  expect(await read("orders")).toHaveLength(0);
});
test("custom budget, lower limit, restore, mobile persistence and sheet navigation", async ({
  page,
}) => {
  test.setTimeout(90000);
  const base = process.env.TEST_URL || "http://127.0.0.1:4317";
  await page.goto(base);
  await page.getByLabel("Demo budget").fill("685");
  await page.getByText("Try Genie free").click();
  await expect(page.locator(".budgetBox")).toContainText("₹685", {
    timeout: 15000,
  });
  await page
    .getByLabel("Message Genie")
    .fill("Get lemon rice from Chaat Hub 1 under 300");
  await page.getByLabel("Send message").click();
  await expect(page.getByText("Yes, confirm")).toBeEnabled({ timeout: 25000 });
  const cart = async () => (await page.request.get(base + "/api/cart")).json();
  const before = await cart();
  await page.getByText("Edit budget", { exact: true }).click();
  const field = page.getByLabel("Budget per order", { exact: true });
  await field.fill("0");
  await page.getByText("Save budget").click();
  await expect(field).toBeVisible();
  await field.fill("150");
  await page.getByText("Save budget").click();
  await expect(page.locator(".budgetBox")).toContainText("Over budget", {
    timeout: 12000,
  });
  await expect(page.locator(".checkout")).toBeDisabled();
  await expect(page.getByText("Yes, confirm")).toHaveCount(0);
  expect((await cart()).items).toEqual(before.items);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.locator(".budgetShortcut").click();
  await page.getByRole("button", { name: "₹1000", exact: true }).click();
  await expect(field).toHaveValue("1000");
  await field.fill("745");
  await page.screenshot({ path: "test-results/budget.png" });
  await page.getByText("Save budget").click();
  await expect(page.locator(".budgetBox")).toContainText("₹745", {
    timeout: 12000,
  });
  await page.reload();
  await expect(page.locator(".budgetBox")).toContainText("₹745", {
    timeout: 12000,
  });
  await expect(page.locator(".checkout")).toBeEnabled();
  expect((await cart()).budget).toBe(745);
  expect((await cart()).items).toEqual(before.items);
  for (const [name, file] of [
    ["Profile", "prefs"],
    ["Find dishes", "search"],
    ["Orders", "orders"],
  ]) {
    await page.getByRole("button", { name, exact: true }).click();
    await expect(page.locator("dialog")).toBeVisible({ timeout: 15000 });
    expect(
      await page
        .locator(".dialogScroll")
        .evaluate((el) => el.scrollWidth <= el.clientWidth),
    ).toBeTruthy();
    await page.screenshot({ path: "test-results/" + file + ".png" });
    await page.getByLabel("Close", { exact: true }).click();
  }
});
test("desktop basket changes survive mobile cart review without checkout", async ({
  page,
}) => {
  test.setTimeout(80000);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(process.env.TEST_URL || "http://127.0.0.1:4317");
  await page.locator(".card").first().waitFor();
  const snap = async (name: string) => {
    await page.evaluate(() => document.fonts.ready);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBeTruthy();
    await page.screenshot({ path: "test-results/" + name + ".png" });
  };
  await snap("discover");
  await page.getByText("Try Genie free").click();
  await expect(page.getByLabel("New chat")).toBeEnabled({ timeout: 15000 });
  await snap("welcome");
  await page
    .getByLabel("Message Genie")
    .fill("One regular lemon rice from Chaat Hub 1");
  await page.getByLabel("Send message").click();
  await expect(page.locator(".adjust")).toBeVisible({ timeout: 25000 });
  await expect(page.getByLabel("New chat")).toBeEnabled();
  await snap("desktop");
  await page.getByLabel(/Add one Lemon Rice/).click();
  await expect(page.locator(".grand")).toContainText("₹456");
  await expect(page.getByText("Yes, confirm")).toHaveCount(0);
  await page.locator(".checkout").click();
  await expect(page.locator("dialog .receipt")).toContainText("₹456");
  await page.getByLabel("Close", { exact: true }).click();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.reload();
  await expect(page.getByLabel("New chat")).toBeEnabled({ timeout: 15000 });
  await expect(page.locator(".bagLink")).toHaveText("2");
  await expect(page.getByLabel("View cart", { exact: true })).toBeInViewport();
  await page.getByLabel("View cart", { exact: true }).click();
  await expect(page.locator("dialog .receipt")).toContainText("₹456");
  await snap("mobile-cart");
  await page.locator(".stepper button").first().click();
  await expect(page.locator("dialog .receipt")).toContainText("₹228");
  await page.locator("dialog").getByText("Review order").click();
  await expect(page.locator("dialog .ink")).toContainText("Place order");
  await expect(page.locator("dialog .ink")).toBeInViewport();
  await snap("mobile-review");
  expect(
    await (
      await page.request.get(new URL("/api/orders", page.url()).href)
    ).json(),
  ).toHaveLength(0);
});
