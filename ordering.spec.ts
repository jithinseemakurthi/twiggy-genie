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
  await page.getByText("Cancel order", { exact: true }).click();
  await expect(page.locator(".ordersPanel")).toContainText("CANCELLED");
});
