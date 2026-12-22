import { test, expect } from "@playwright/test";
test.use({ launchOptions: { executablePath: process.env.CHROME_PATH } });
test("menu to cart, timed review, simulated delivery and cancellation", async ({
  page,
}) => {
  const base = process.env.TEST_URL || "http://127.0.0.1:4317";
  test.skip(
    !["localhost", "127.0.0.1"].includes(new URL(base).hostname),
    "Local simulated orders only",
  );
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto(base);
  await page.getByText("Try Genie free").click();
  await expect(page.getByLabel("New chat")).toBeEnabled();
  await page.getByRole("button", { name: "More ideas" }).click();
  await expect(page.locator(".suggestions")).toContainText("Dosa under");
  await page.locator(".card").filter({ hasText: "Chaat Hub 1" }).click();
  await expect(
    page.locator(".menuItem").first().locator(".dishBuy button"),
  ).toBeEnabled();
  await page.getByLabel("Sort dishes").selectOption("Lowest price");
  const values = (await page.locator(".dishBuy strong").allTextContents()).map(
    (t) => Number(t.slice(1)),
  );
  expect(values).toEqual([...values].sort((a, b) => a - b));
  await page
    .locator(".menuItem")
    .filter({ hasText: "Mysore Masala Dosa" })
    .getByRole("button", { name: "Add" })
    .click();
  const total = await page.locator(".billTotal strong").innerText();
  await page.getByText("Add more dishes").click();
  await expect(page.locator(".inBag")).toHaveText("1 in cart");
  await page.locator(".menuBag").click();
  await page.locator("dialog").getByText("Review order").click();
  await expect(page.locator(".expiry")).toHaveText(
    /Review expires in \d+:\d\d/,
  );
  await expect(page.locator(".billTotal strong")).toHaveText(total);
  await page.getByRole("button", { name: "Edit cart" }).click();
  await page.locator("dialog").getByText("Review order").click();
  await page.locator(".reviewPanel .ink").click();
  await expect(page.locator(".orderProgress [aria-current]")).toHaveCount(1);
  const bike = page.locator(".bikeMarker");
  await expect(bike).toHaveAttribute("transform", "translate(72 201)");
  await page.getByRole("button", { name: "Preview ride" }).click();
  await expect(bike).not.toHaveAttribute("transform", "translate(72 201)");
  await page.getByRole("button", { name: "Pause", exact: true }).click();
  const point = await bike.getAttribute("transform");
  const follow = page.getByRole("button", { name: "Follow delivery bike" });
  await follow.click();
  await expect(follow).toHaveAttribute("aria-pressed", "true");
  expect(await bike.getAttribute("transform")).toBe(point);
  await page.getByRole("button", { name: "Resume", exact: true }).click();
  await expect(bike).not.toHaveAttribute("transform", point!);
  await page.getByRole("button", { name: "Exit preview" }).click();
  await expect(bike).toHaveAttribute("transform", "translate(72 201)");
  await page.getByText("Cancel order", { exact: true }).click();
  await expect(page.locator(".deliveryMap")).toHaveCount(0);
  await expect(page.locator(".ordersPanel")).toContainText("CANCELLED");
});
test("sample route works without creating an order", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto(process.env.TEST_URL || "http://127.0.0.1:4317");
  await page.getByText("Try Genie free").click();
  await page.getByRole("button", { name: "My orders", exact: true }).click();
  await expect(page.locator(".sampleTrip")).toContainText("No orders yet", {
    timeout: 15000,
  });
  const marker = page.locator(".bikeMarker");
  await expect(marker).toHaveAttribute("transform", "translate(72 201)");
  await page.getByRole("button", { name: "Preview ride" }).click();
  await expect(marker).not.toHaveAttribute("transform", "translate(72 201)");
  await page.getByRole("button", { name: "Follow delivery bike" }).click();
  await expect(page.locator(".streetCanvas>g")).toHaveAttribute(
    "transform",
    /scale/,
  );
  await page.getByRole("button", { name: "Exit preview" }).click();
  await expect(marker).toHaveAttribute("transform", "translate(72 201)");
  await expect(page.locator(".orderProgress")).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(page.locator("dialog")).toHaveCount(0);
});
