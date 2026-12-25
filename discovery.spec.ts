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

test("startup covers slow menus once and respects motion settings", async ({
  page,
}) => {
  let resume!: () => void;
  const gate = new Promise<void>((resolve) => {
    resume = resolve;
  });
  await page.route("**/api/restaurants?*", async (route) => {
    await gate;
    await route.continue();
  });
  await page.goto(process.env.TEST_URL || "http://127.0.0.1:4317", {
    waitUntil: "domcontentloaded",
  });
  await expect(page.locator("#welcome")).toBeVisible();
  resume();
  await expect(page.locator("#welcome")).toHaveCount(0);
  const pepper = page.locator(".feast img").first();
  const pose = () => pepper.evaluate((el) => getComputedStyle(el).transform);
  const first = await pose();
  await expect.poll(pose).not.toBe(first);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect.poll(pose).toBe("none");
});

for (const width of [360, 1280])
  test(
    "return home from Genie and keep the draft " + width,
    async ({ page }) => {
      await page.setViewportSize({ width, height: 800 });
      await page.goto(process.env.TEST_URL || "http://127.0.0.1:4317");
      await page.getByText("Try Genie free").click();
      const draft = page.getByLabel("Message Genie");
      await draft.fill("A spicy snack");
      const home = page.getByRole("button", { name: "Back to home" });
      await home.click();
      await expect(page.locator(".landingHero")).toBeInViewport();
      await expect(page.locator(".desk")).toBeHidden();
      await page.getByRole("button", { name: "Open Genie" }).click();
      await expect(draft).toHaveValue("A spicy snack");
      await page.getByLabel("Twiggy Genie home").click();
      await expect(page.locator(".landingHero")).toBeInViewport();
    },
  );
test("signup returns discard credentials and handle expired links", async ({
  page,
}) => {
  const base = process.env.TEST_URL || "http://127.0.0.1:4317";
  await page.goto(
    base + "/#access_token=example&refresh_token=unused&type=signup",
  );
  await expect(page.getByRole("dialog")).toContainText("Sign in to finish");
  await expect(page).toHaveURL(base + "/");
  await page.getByLabel("Choose a new password for this account").check();
  await expect(
    page.getByRole("button", { name: "Set password and sign in" }),
  ).toBeVisible();
  await page.getByLabel("Close", { exact: true }).click();
  await page.getByLabel("Sign in", { exact: true }).click();
  await expect(
    page.getByLabel("Choose a new password for this account"),
  ).toHaveCount(0);
  await page.goto(base + "/?error_code=otp_expired#error=access_denied");
  await expect(page.getByRole("dialog")).toContainText("invalid or expired");
  await expect(page).toHaveURL(base + "/");
  await page.route("**/api/resend", async (route) => {
    expect(route.request().postDataJSON()).toEqual({
      email: "demo@example.com",
    });
    await route.fulfill({ json: { verify: true } });
  });
  await page.locator("input[type=email]").fill("demo@example.com");
  await page.getByText("Resend verification email").click();
  await expect(page.getByRole("alert")).toContainText("newest link");
});

test("repeat signup keeps sign-in available while verification cools down", async ({
  page,
}) => {
  await page.route("**/api/signup", (route) =>
    route.fulfill({
      status: 429,
      json: {
        retryAfter: 42,
        error: "Check your inbox and spam folder for the latest link.",
      },
    }),
  );
  await page.goto(process.env.TEST_URL || "http://127.0.0.1:4317");
  await page.getByLabel("Sign in", { exact: true }).click();
  const dialog = page.getByRole("dialog");
  const signup = dialog.getByRole("button", {
    name: "Create account",
    exact: true,
  });
  await signup.click();
  await dialog.locator("input[type=email]").fill("test@example.org");
  await dialog.locator("input[type=password]").fill("test-password");
  await signup.click();
  await expect(dialog.getByRole("alert")).toContainText("Check your inbox");
  await expect(dialog.locator("input[type=email]")).toHaveValue(
    "test@example.org",
  );
  await expect(
    dialog.getByRole("button", { name: /Resend in 0:/ }),
  ).toBeDisabled();
  await expect(
    dialog.getByRole("button", { name: "Sign in", exact: true }),
  ).toBeEnabled();
});

test("profile shows the member photo and name, with a compact mobile fallback", async ({
  page,
}) => {
  const avatarUrl = "https://lh3.googleusercontent.com/a/fixture";
  await page.route("**/api/me", (route) =>
    route.fulfill({
      json: {
        id: "member",
        email: "member@example.org",
        displayName: "Anu Kumar",
        avatarUrl,
        kind: "supabase",
        profile: {},
      },
    }),
  );
  await page.route(avatarUrl, (route) =>
    route.fulfill({
      path: "public/genie-chat.svg",
      contentType: "image/svg+xml",
    }),
  );
  await page.goto(process.env.TEST_URL || "http://127.0.0.1:4317");
  const account = page.getByLabel("Profile", { exact: true });
  await expect(account.locator(".accountFirstName")).toHaveText("Anu");
  await expect(account.locator("img")).toBeVisible();
  for (const width of [1280, 1051, 820, 390, 320]) {
    await page.setViewportSize({ width, height: 820 });
    await expect(account.locator("img")).toBeInViewport();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(width);
  }
  await account.click();
  await expect(page.locator(".accountSummary")).toContainText("Anu Kumar");
  await expect(page.locator(".accountSummary")).toContainText(
    "member@example.org",
  );
  await page.unroute(avatarUrl);
  await page.route(avatarUrl, (route) => route.abort());
  await page.reload();
  await expect(account.locator(".accountPortrait")).toHaveText("AK");
  await expect(account.locator(".accountPortrait")).toBeVisible();
});

test("nutrition controls scale portions and distinguish restaurant and dish ratings", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 850 });
  await page.goto(process.env.TEST_URL || "http://127.0.0.1:4317");
  const tile = page.locator(".restaurantTile").first();
  await tile.locator(".foodGuide").click();
  const panel = page.locator(".foodSheet[open]");
  await expect(panel).toContainText("Restaurant rating");
  const energy = panel.locator(".guideEnergy b");
  const initial = Number((await energy.innerText()).match(/\d+/)?.[0]);
  await panel.getByText("2×", { exact: true }).click();
  await expect(energy).toHaveText("~" + 2 * initial + " kcal");
  await page.keyboard.press("Escape");
  await tile.locator(".card").click();
  await page.locator(".menuItem .foodGuide").first().click();
  await expect(panel).toContainText("Dish rating");
  await panel.getByLabel("Close nutrition").click();
  await expect(page.locator(".restaurantMenu")).toBeVisible();
});
test("Genie explains a pick without changing the cart", async ({ page }) => {
  await page.goto(process.env.TEST_URL || "http://127.0.0.1:4317");
  await page
    .getByLabel("Ask Genie about food")
    .fill("Suggest a meal under ₹400");
  await page.getByRole("button", { name: "Ask Genie", exact: true }).click();
  await page
    .getByRole("button", { name: /Full nutrition & rating/ })
    .click({ timeout: 20000 });
  await expect(page.locator(".genieReason").last()).toContainText("g protein", {
    timeout: 15000,
  });
  await expect(page.locator(".genieReason").last()).toContainText(
    "/5 on the menu",
  );
  await expect(page.locator(".emptyBag")).toBeVisible();
});

test("Genie can explain a named dish before suggesting an order", async ({
  page,
}) => {
  await page.goto(process.env.TEST_URL || "http://127.0.0.1:4317");
  await page.getByLabel("Ask Genie about food").fill("Is gulab jamun healthy?");
  await page.getByRole("button", { name: "Ask Genie", exact: true }).click();
  await expect(page.locator(".bot").last()).toContainText("syrup", {
    timeout: 20000,
  });
  await expect(page.locator(".bot").last()).toContainText("g carbs");
  await expect(page.locator(".emptyBag")).toBeVisible();
});

test("Genie uses the model to find a lighter option within a saved vegetarian diet and request budget", async ({
  page,
}) => {
  await page.goto(process.env.TEST_URL || "http://127.0.0.1:4317");
  await page
    .getByLabel("Ask Genie about food")
    .fill("Suggest chole bhature under ₹400");
  await page.getByRole("button", { name: "Ask Genie", exact: true }).click();
  const reply = page.waitForResponse(
    (response) =>
      response.url().endsWith("/api/chat") &&
      response.request().postData()?.includes("healthier alternative") === true,
  );
  await page
    .getByRole("button", { name: "Find a healthier option" })
    .click({ timeout: 20000 });
  const stream = await (await reply).text();
  const event = stream
    .split("\n")
    .filter((line) => line.startsWith("data: "))
    .map((line) => JSON.parse(line.slice(6)))
    .find((data) => data.type === "done");
  expect(event?.model).toBe(true);
  expect(event?.offer?.diet).toBe("veg");
  expect(event?.offer?.price * event?.offer?.quantity).toBeLessThan(400);
  expect(event?.offer?.name.toLowerCase()).not.toContain("chole bhature");
  await expect(page.locator(".genieReason").last()).toContainText("fewer kcal");
  await expect(page.locator(".emptyBag")).toBeVisible();
});

test("on-device AI writes a grounded follow-up and falls back when the model fails", async ({
  page,
}) => {
  await page.addInitScript(() => {
    const inputs: any[] = [];
    Object.assign(window, {
      testModelInputs: inputs,
      LanguageModel: {
        availability: async () => "available",
        create: async () => ({
          destroy() {},
          async prompt(text: string) {
            const input = JSON.parse(text);
            inputs.push(input);
            if (input.question.includes("carbs"))
              throw Error("model unavailable");
            return "Here’s how the options fit your budget and protein goal.";
          },
        }),
      },
    });
  });
  await page.goto(process.env.TEST_URL || "http://127.0.0.1:4317");
  await page
    .getByLabel("Ask Genie about food")
    .fill("Suggest a meal under ₹400");
  await page.getByRole("button", { name: "Ask Genie", exact: true }).click();
  await expect(page.locator(".mealOffer")).toBeVisible({ timeout: 20000 });
  await page.getByRole("button", { name: "Enable AI replies" }).click();
  await expect(
    page.getByRole("button", { name: "AI replies on" }),
  ).toBeVisible();
  const question = "Which pick has more protein?";
  await page.getByLabel("Message Genie").fill(question);
  await page.getByRole("button", { name: "Send message" }).click();
  await expect(page.locator(".genieWritten").last()).toContainText(
    "protein goal",
  );
  const [input] = await page.evaluate(() => (window as any).testModelInputs);
  expect(input.question).toBe(question);
  expect(input.diet).toBe("veg");
  expect(input.budget).toBeLessThanOrEqual(400);
  expect(input.choices[0].estimatedPerServing.protein).toBeGreaterThan(0);
  await page.getByLabel("Message Genie").fill("How many carbs does this have?");
  await page.getByRole("button", { name: "Send message" }).click();
  await expect(
    page.getByText("On-device reply unavailable for this question."),
  ).toBeVisible();
  await expect(page.locator(".genieReason").last()).toContainText("g carbs");
  await expect(page.locator(".emptyBag")).toBeVisible();
});

test("the small model download is opt-in on a browser without Gemini Nano", async ({
  page,
}) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, "LanguageModel", {
      configurable: true,
      value: undefined,
    });
  });
  let starts = 0;
  await page.route("**/assets/genie-model-*.js", async (route) => {
    starts++;
    await route.fulfill({
      contentType: "application/javascript",
      body: `self.onmessage = ({data}) => {
        if (data.kind === "load") self.postMessage({kind:"ready"});
        if (data.kind === "prompt") self.postMessage({
          kind:"reply", text:"This option costs ₹999999."
        });
      };`,
    });
  });
  await page.goto(process.env.TEST_URL || "http://127.0.0.1:4317");
  await page
    .getByLabel("Ask Genie about food")
    .fill("Suggest a meal under ₹400");
  await page.getByRole("button", { name: "Ask Genie", exact: true }).click();
  await expect(page.locator(".mealOffer").first()).toBeVisible({
    timeout: 20000,
  });
  await page.getByRole("button", { name: "Enable AI replies" }).click();
  const download = page.getByRole("button", {
    name: /Download small AI model/,
  });
  await expect(download).toBeVisible();
  expect(starts).toBe(0);
  await download.click();
  await expect(
    page.getByRole("button", { name: "AI replies on" }),
  ).toBeVisible();
  expect(starts).toBe(1);
  await page.getByLabel("Message Genie").fill("Which pick has more protein?");
  await page.getByRole("button", { name: "Send message" }).click();
  await expect(
    page.getByText("On-device reply unavailable for this question."),
  ).toBeVisible();
  await expect(page.locator(".genieReason").last()).toContainText("g protein");
  await expect(page.locator(".genieWritten")).toHaveCount(0);
  await expect(page.locator(".emptyBag")).toBeVisible();
});

test("cloud Genie answers a budgeted nutrition follow-up without a browser model", async ({
  page,
}) => {
  test.skip(
    process.env.TEST_CLOUD_REPLIES !== "1",
    "Requires the cloud model weights",
  );
  await page.addInitScript(() => {
    Object.defineProperty(window, "LanguageModel", {
      configurable: true,
      value: undefined,
    });
    Object.defineProperty(window, "Worker", {
      configurable: true,
      value: undefined,
    });
  });
  await page.goto(process.env.TEST_URL || "http://127.0.0.1:4317");
  await page
    .getByLabel("Ask Genie about food")
    .fill("Suggest a vegetarian meal under ₹400");
  await page.getByRole("button", { name: "Ask Genie", exact: true }).click();
  await expect(page.locator(".mealOffer").first()).toBeVisible({
    timeout: 25000,
  });
  const incoming = page.waitForResponse(
    (r) =>
      r.url().endsWith("/api/chat") &&
      r.request().postData()?.includes("Which pick has more protein?") === true,
  );
  await page.getByLabel("Message Genie").fill("Which pick has more protein?");
  await page.getByRole("button", { name: "Send message" }).click();
  const events = (await (await incoming).text())
    .split("\n")
    .filter((line) => line.startsWith("data: "))
    .map((line) => JSON.parse(line.slice(6)));
  const done = events.find((event) => event.type === "done");
  expect(done?.source).toBe("SmolLM2 135M · Cloud");
  expect(done?.menuReply).toBe(false);
  expect(done?.offer?.cloud).toBe(true);
  expect(done?.offer?.diet).toBe("veg");
  expect(done?.requestBudget).toBeLessThan(400);
  await expect(page.locator(".mealOffer").last()).toContainText("Cloud AI");
  await expect(page.locator(".genieReason").last()).toContainText(
    "estimated protein",
  );
  await expect(page.locator(".genieReason").last()).toContainText(
    "₹" + done.requestBudget,
  );
  await expect(page.locator(".emptyBag")).toBeVisible();
});

test("a healthier alternative to the cart is a comparison rather than a cart edit", async ({
  page,
}) => {
  const base = process.env.TEST_URL || "http://127.0.0.1:4317";
  await page.goto(base);
  await page.getByRole("button", { name: "Try Genie free" }).click();
  await expect(page.getByLabel("Message Genie")).toBeVisible({
    timeout: 20000,
  });
  const found = await page.request.post(base + "/api/search", {
    data: { q: "Chole Bhature", restaurant: "R097" },
  });
  const dishes = await found.json();
  const dish = dishes[0];
  expect(dish).toBeTruthy();
  const added = await page.request.post(base + "/api/cart", {
    data: { action: "add", dish: dish.id, quantity: 1 },
  });
  expect(added.ok()).toBe(true);
  const before = await (await page.request.get(base + "/api/cart")).json();
  await page.reload();
  const question = "Suggest a healthier alternative to the dish in my cart";
  await page.getByLabel("Message Genie").fill(question);
  await page.getByRole("button", { name: "Send message" }).click();
  await expect(page.locator(".genieReason").last()).toContainText(
    "fewer kcal per serving than the dish in your cart",
    { timeout: 20000 },
  );
  const after = await (await page.request.get(base + "/api/cart")).json();
  expect(after.version).toBe(before.version);
  expect(after.total).toBe(before.total);
});
