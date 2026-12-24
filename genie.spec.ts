import { test, expect } from "@playwright/test";
test.use({ launchOptions: { executablePath: process.env.CHROME_PATH } });
const base = process.env.TEST_URL || "http://127.0.0.1:4317";
test.setTimeout(60000);
test("mobile menu groups identical names and adds the exact variant", async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto(base);
  await page.getByText("Try Genie free").click();
  await expect(page.getByLabel("New chat")).toBeEnabled();
  await page.locator(".card").filter({ hasText: "Royal Co 19" }).click();
  const item = page.locator(".menuItem").filter({ hasText: "Chilli Paneer" });
  await expect(item).toHaveCount(1);
  const options = item.locator("select");
  await expect(options.locator("option")).toHaveCount(4);
  const egg = page.getByLabel("Egg Fried Rice options");
  await expect(egg.locator("option").filter({ hasText: "Large" })).toHaveCount(
    2,
  );
  await page.getByRole("button", { name: "My diet", exact: true }).click();
  await expect(egg).toHaveCount(0);
  await page.getByLabel("Search this menu").fill("chilli");
  await expect(page.locator(".menuItem")).toHaveCount(1);
  const id = await options
    .locator("option")
    .filter({ hasText: "Regular" })
    .getAttribute("value");
  await options.selectOption(id!);
  await expect(item.locator("strong")).toHaveText("₹343");
  expect(
    await page
      .locator("dialog")
      .evaluate((d) => d.scrollWidth <= d.clientWidth),
  ).toBeTruthy();
  await page.screenshot({ path: "test-results/menu-mobile.png" });
  await item.getByRole("button", { name: "Add" }).click();
  await expect(
    page.getByRole("heading", { name: "Your cart", exact: true }).last(),
  ).toBeVisible();
  const c = await (await page.request.get(base + "/api/cart")).json();
  expect(c.items[0].id).toBe(id);
  expect(c.total).toBe(343);
});
test("saved lemon rice cart, diet correction, reload and confirmed fresh chat", async ({
  page,
}) => {
  await page.goto(base);
  await page.getByText("Try Genie free").click();
  const send = async (message: string) => {
    await page.getByLabel("Message Genie").fill(message);
    await page.getByLabel("Send message").click();
    await expect(page.getByLabel("New chat")).toBeEnabled({ timeout: 20000 });
  };
  await send("Get lemon rice from Chaat Hub 1");
  await expect(page.locator(".basket")).toContainText("Lemon Rice");
  const cart = async () => (await page.request.get(base + "/api/cart")).json();
  const before = await cart();
  for (const input of [
    "Like I want non veg so suggest me some thing which under 300",
    "Non veg",
  ]) {
    await send(input);
    await expect(page.locator(".bot").last()).toContainText("vegetarian");
    await expect(page.getByText("Yes, confirm")).toHaveCount(0);
    expect((await cart()).items).toEqual(before.items);
  }
  await page.reload();
  const change = page.getByText("Switch to non-veg & suggest");
  await expect(change).toBeEnabled();
  await page.screenshot({ path: "test-results/switch.png" });
  await change.click();
  const replace = page.getByText("Replace cart & review");
  await expect(replace).toBeVisible({ timeout: 25000 });
  const offer = page.locator(".bot").last();
  await expect(offer).toContainText(/non-veg/i);
  expect(Number((await offer.innerText()).match(/₹(\d+)/)?.[1])).toBeLessThan(
    300,
  );
  expect((await cart()).items).toEqual(before.items);
  expect((await cart()).version).toBe(before.version);
  await expect(page.getByText("Yes, confirm")).toHaveCount(0);
  await page.reload();
  await expect(replace).toBeVisible();
  await expect(offer).toContainText(/non-veg/i);
  await page.screenshot({ path: "test-results/replacement.png" });
  page.once("dialog", (d) => d.dismiss());
  await page.getByLabel("New chat").click();
  await expect(page.locator(".basket")).toContainText("Lemon Rice");
  await replace.click();
  await expect(page.getByText("Yes, confirm")).toBeVisible({ timeout: 15000 });
  expect((await cart()).items[0].veg_type).toBe("nonveg");
  expect((await cart()).total).toBeLessThan(300);
  page.once("dialog", (d) => d.accept());
  await page.getByLabel("New chat").click();
  await expect(page.locator(".emptyBag")).toBeVisible();
  await page.reload();
  await expect(page.getByLabel("New chat")).toBeEnabled();
  await expect(page.locator(".mine")).toHaveCount(0);
  await expect(page.locator(".emptyBag")).toBeVisible();
  expect((await cart()).total).toBe(0);
  expect(
    (await (await page.request.get(base + "/api/orders")).json()).length,
  ).toBe(0);
});
test("snack correction keeps the idli until replacement is approved", async ({
  page,
}) => {
  await page.goto(base);
  await page.locator(".startDiet select").selectOption("nonveg");
  await page.getByText("Try Genie free").click();
  const send = async (message: string) => {
    await page.getByLabel("Message Genie").fill(message);
    await page.getByLabel("Send message").click();
    await expect(page.getByLabel("New chat")).toBeEnabled({ timeout: 25000 });
  };
  await send("Get idli sambar combo from Sweet Corner 85");
  const cart = async () => (await page.request.get(base + "/api/cart")).json();
  const before = await cart();
  expect(before.items[0].name).toMatch(/Idli Sambar.*Combo/i);
  expect(before.total).toBe(272);
  await send("Like snack not the tiffin");
  await expect(page.locator(".bot").last()).toContainText(
    /pav|puri|dabeli|roll|chaat/i,
  );
  expect((await cart()).items).toEqual(before.items);
  await expect(page.getByText("Yes, confirm")).toHaveCount(0);
  await expect(page.locator(".mealOffer").last()).toBeInViewport({
    ratio: 0.99,
  });
  await expect(page.getByLabel("Message Genie")).toBeInViewport();
  await page.screenshot({ path: "test-results/snack.png" });
  await page.getByText("Replace cart & review").click();
  await expect(page.getByText("Yes, confirm")).toBeVisible({ timeout: 15000 });
  expect((await cart()).items[0].name).toMatch(/pav|puri|dabeli|roll|chaat/i);
  expect(
    await (await page.request.get(base + "/api/orders")).json(),
  ).toHaveLength(0);
});
test("vegetarian demo requires explicit switch, then non-veg suggestion under 300 without adding", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(base);
  await page.getByText("Try Genie free").click();
  const ask = async (message: string) => {
    await page.getByLabel("Message Genie").fill(message);
    await page.getByLabel("Send message").click();
    await expect(page.getByText("Switch to non-veg & suggest")).toBeVisible({
      timeout: 14000,
    });
    await expect(page.locator(".bot").last()).toContainText("vegetarian");
    await expect(page.locator(".emptyBag")).toBeVisible();
  };
  await ask("Like I want non veg so suggest me some thing which under 300");
  await ask("Non veg");
  await page.getByLabel("Message Genie").fill("yes");
  await page.getByLabel("Send message").click();
  await expect(page.getByText("Add it", { exact: true })).toBeVisible({
    timeout: 25000,
  });
  const answer = await page.locator(".bot").last().innerText();
  expect(answer).toMatch(/chicken|mutton|rogan josh|prawn|crab|fish/i);
  expect(Number(answer.match(/₹(\d+)/)?.[1])).toBeLessThan(300);
  await expect(page.locator(".emptyBag")).toBeVisible();
  await expect(page.locator(".mealOffer").last()).toBeInViewport({
    ratio: 0.99,
  });
  await page.screenshot({ path: "test-results/diet.png" });
  await page.getByText("Add it", { exact: true }).click();
  await expect(page.getByText("Yes, confirm")).toBeVisible();
  const cart = await (await page.request.get(base + "/api/cart")).json();
  expect(cart.items[0].veg_type).toBe("nonveg");
  expect(cart.total).toBeLessThan(300);
  await page.getByText("No, thanks").click();
});
test("browse controls, reset and mobile quick edits", async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 850 });
  await page.goto(base);
  await expect(page.locator(".card")).toHaveCount(20);
  await page.screenshot({ path: "test-results/home.png" });
  await page.getByRole("button", { name: "Open now" }).click();
  await expect(page.locator(".card")).toHaveCount(18);
  await page.getByLabel("Sort restaurants").selectOption("Top rated");
  const ratings = await page.locator(".card b").allTextContents();
  const values = ratings.map((v) => parseFloat(v));
  expect(values).toEqual([...values].sort((a, b) => b - a));
  await page.getByRole("searchbox").fill("zzzzzzz");
  await page.getByText("Show all restaurants").click();
  await expect(page.locator(".card")).toHaveCount(20);
  await page.setViewportSize({ width: 360, height: 800 });
  await page.screenshot({ path: "test-results/phonehome.png" });
  await page.getByText("Try Genie free").click();
  await expect(page.getByLabel("Send message")).toBeVisible();
  await page
    .getByLabel("Message Genie")
    .fill("order the cheapest veg meal under 500");
  await page.getByLabel("Send message").click();
  await expect(page.getByLabel("Increase quantity")).toBeVisible({
    timeout: 20000,
  });
  await page.getByLabel("Increase quantity").click();
  await expect(page.locator(".quickEdits strong")).toHaveText("2", {
    timeout: 8000,
  });
  await expect(page.getByText("Yes, confirm")).toBeVisible();
  await page.screenshot({ path: "test-results/edited.png" });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    360,
  );
  await page.getByLabel("Decrease quantity").click();
  await expect(page.locator(".quickEdits strong")).toHaveText("1");
  await page.getByText("No, thanks").click();
  await expect(page.getByText("Yes, confirm")).toHaveCount(0);
});
test("mobile demo streams tools, asks before ordering, tracks and cancels", async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto(base);
  const click = (name: string) =>
    page.getByRole("button", { name, exact: true }).click();
  await click("Try Genie free");
  await expect(page.getByText("Spicy veg under ₹300")).toBeEnabled({
    timeout: 15000,
  });
  await page.screenshot({ path: "test-results/mobile.png" });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    375,
  );
  await click("Spicy veg under ₹300");
  await expect(page.getByText("Add it", { exact: true })).toBeEnabled({
    timeout: 25000,
  });
  await expect(page.locator(".emptyBag")).toBeVisible();
  await click("Add it");
  await expect(page.getByText("Yes, confirm")).toBeEnabled({ timeout: 15000 });
  await expect(page.locator(".trace")).toContainText("preview order");
  await expect(page.locator(".replySource")).toHaveCount(0);
  await expect(page.locator(".author").last()).toHaveText("Genie");
  await expect(page.locator(".conversation")).not.toContainText(
    /Nemotron|Menu rules|AI match|Supabase/i,
  );
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    375,
  );
  await click("No, thanks");
  await expect(page.locator(".bot").last()).toContainText("unchanged");
  await page.getByLabel("Message Genie").fill("review order");
  await click("Send message");
  await click("Yes, confirm");
  await expect(page.locator(".track")).toContainText(/PLACED|ACCEPTED/, {
    timeout: 12000,
  });
  await page.getByLabel("Message Genie").fill("cancel order");
  await click("Send message");
  await expect(page.locator(".track")).toContainText("CANCELLED", {
    timeout: 12000,
  });
  await page.reload();
  await expect(page.locator(".bot").last()).toContainText("cancelled");
  if (process.env.CHECK_TOOL_ROUTING) {
    for (const [question, tool, answer] of [
      ["What is my delivery status?", "track order", "cancelled"],
      ["What is in my basket?", "view cart", "cart is empty"],
    ]) {
      await page.getByLabel("Message Genie").fill(question);
      const stream = page.waitForResponse(
        (r) => r.url().endsWith("/api/chat") && r.request().method() === "POST",
        { timeout: 15000 },
      );
      await click("Send message");
      expect(await (await stream).text()).not.toMatch(/nemotron|gte-small/i);
      await expect(page.locator(".conversation")).not.toContainText(
        /nemotron/i,
      );
      await expect(page.locator(".trace")).toContainText("✓ " + tool);
      await expect(page.locator(".bot").last()).toContainText(answer);
    }
  }
});
test("two isolated sessions contribute to shared cart", async ({
  page,
  browser,
}) => {
  await page.goto(base);
  await page.getByText("Try Genie free").click();
  await page.getByText("Group order", { exact: true }).click();
  await page.getByLabel("Group restaurant").selectOption("R001");
  await page.getByText("Start group").click();
  await expect(page.getByText("Copy invite link")).toBeVisible({
    timeout: 12000,
  });
  const guest = await browser.newPage();
  try {
    await guest.goto(page.url());
    await guest.getByText("Join with demo profile").click();
    await guest
      .locator("dialog .dish")
      .filter({ hasText: "₹228" })
      .first()
      .getByRole("button")
      .click();
    await expect(guest.getByText("Shared total · ₹228")).toBeVisible();
    await expect(guest.getByText("Review group order")).toHaveCount(0);
    await expect(page.getByText("Shared total · ₹228")).toBeVisible({
      timeout: 12000,
    });
    await page
      .locator("dialog .dish")
      .filter({ hasText: "₹228" })
      .first()
      .getByRole("button")
      .click();
    await expect(page.getByText("Shared total · ₹456")).toBeVisible();
    await page.getByText("Review group order").click();
    await page.getByText("Confirm group order").click();
    await expect(page.getByText(/Group order placed/)).toBeVisible({
      timeout: 12000,
    });
  } finally {
    await guest.close();
  }
});
test("voice transcript is editable, replies spoken and no automatic purchase", async ({
  page,
}) => {
  await page.addInitScript(() => {
    (window as any).SpeechRecognition = class {
      start() {
        (this as any).onresult({
          results: [[{ transcript: "Bhai, kuch halka chahiye" }]],
        });
        setTimeout(() => (this as any).onend(), 10);
      }
      abort() {}
    };
    window.speechSynthesis.speak = (u) => {
      (window as any).spoken = u.text;
    };
  });
  await page.goto(base);
  await page.getByText("Try Genie free").click();
  await page.getByLabel("Voice input").click();
  await expect(page.getByLabel("Message Genie")).toHaveValue(
    "Bhai, kuch halka chahiye",
  );
  await page.getByLabel("Send message").click();
  await expect(page.getByText("Add it", { exact: true })).toBeVisible({
    timeout: 20000,
  });
  await expect(page.locator(".emptyBag")).toBeVisible();
  const spokenDish = await page.locator(".offerInfo h3").innerText();
  await expect
    .poll(() => page.evaluate(() => (window as any).spoken))
    .toContain(spokenDish);
  await expect(page.locator(".track")).toHaveCount(0);
  await page.screenshot({ path: "test-results/desktop.png" });
});
test("denied microphone leaves typing available and cart questions never buy", async ({
  page,
}) => {
  await page.addInitScript(() => {
    (window as any).SpeechRecognition = class {
      start() {
        setTimeout(() => {
          (this as any).onerror({ error: "not-allowed" });
          (this as any).onend();
        }, 10);
      }
      abort() {}
    };
  });
  await page.goto(base);
  await page.getByText("Try Genie free").click();
  await page.getByLabel("Voice input").click();
  await expect(page.getByRole("alert")).toContainText("microphone access");
  await page.evaluate(() => {
    const bad = () => {
      if (
        document
          .querySelector(".trace summary")
          ?.textContent?.match(/\b1 steps/)
      )
        document.body.dataset.badSteps = "yes";
    };
    new MutationObserver(bad).observe(document.body, {
      childList: true,
      subtree: true,
      characterData: true,
    });
  });
  await page.getByLabel("Message Genie").fill("What is in my basket?");
  await page.getByLabel("Send message").click();
  await expect(page.locator(".bot").last()).toContainText("cart is empty", {
    timeout: 20000,
  });
  await expect(page.locator(".trace")).toContainText("view cart");
  expect(await page.locator("body").getAttribute("data-bad-steps")).toBeNull();
  await expect(page.getByText("Yes, confirm")).toHaveCount(0);
  await expect(page.locator(".track")).toHaveCount(0);
});
test("chicken variety request compares real choices and keeps the cart empty", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(base);
  await page.getByText("Try Genie free").click();
  await page.getByLabel("Message Genie").fill("I want chicken diff types");
  await page.getByLabel("Send message").click();
  await page.getByText("Switch to non-veg & suggest").click({ timeout: 20000 });
  const picks = page.locator(".compareMeals button");
  await page.locator(".compareMeals summary").click({ timeout: 30000 });
  await expect(picks).toHaveCount(3);
  const names = await picks.locator("strong").allTextContents();
  expect(names.every((name) => /chicken/i.test(name))).toBeTruthy();
  expect(new Set(names.map((s) => s.split(" (")[0])).size).toBe(3);
  await picks.nth(1).click();
  await expect(page.locator(".offerInfo h3")).toHaveText(names[1], {
    timeout: 15000,
  });
  await expect(page.locator(".emptyBag")).toBeVisible();
  await page.getByLabel("Message Genie").fill("something cheaper");
  await page.getByLabel("Send message").click();
  await expect(page.getByLabel("New chat")).toBeEnabled({ timeout: 25000 });
  await expect(page.locator(".emptyBag")).toBeVisible();
});
test("mic handles interim text and stops when returning home", async ({
  page,
}) => {
  await page.addInitScript(() => {
    (window as any).SpeechRecognition = class {
      start() {
        for (const transcript of ["chick", "chicken curry"])
          (this as any).onresult({ results: [[{ transcript }]] });
      }
      abort() {
        (window as any).aborted = true;
      }
    };
  });
  await page.goto(base);
  await page.getByText("Try Genie free").click();
  const input = page.getByLabel("Message Genie");
  await input.fill("Suggest");
  await page.getByLabel("Voice input").click();
  await expect(input).toHaveValue("Suggest chicken curry");
  await expect(page.getByLabel("Send message")).toBeDisabled();
  await page.getByText("Back to home").click();
  await expect
    .poll(() => page.evaluate(() => (window as any).aborted))
    .toBe(true);
  await page.getByText("Open Genie").click();
  await expect(input).toBeEditable();
});
