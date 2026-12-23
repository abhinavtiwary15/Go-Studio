import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

test.describe("Phase 3 Public Landing Page & Guest Trial E2E", () => {
  test("landing page / loads without redirect, passes axe-core & mobile layout, and hands off prompt to /studio without auto-running", async ({
    page,
  }) => {
    await page.goto("/");
    await expect(page).toHaveURL(/\/$/);
    await expect(
      page.getByRole("heading", { name: /say what you want to see/i }),
    ).toBeVisible();

    // 3 starter cards visible
    await expect(page.getByText("Product photo")).toBeVisible();
    await expect(page.getByText("Headshot")).toBeVisible();
    await expect(page.getByText("Animate a photo")).toBeVisible();

    // WCAG 2.2 AA scan on /
    const axe = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag22aa"])
      .analyze();
    const criticalOrSerious = axe.violations.filter(
      (v) => v.impact === "critical" || v.impact === "serious",
    );
    expect(criticalOrSerious).toEqual([]);

    // Mobile viewport check (375x812)
    await page.setViewportSize({ width: 375, height: 812 });
    const hasHorizontalOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth,
    );
    expect(hasHorizontalOverflow).toBe(false);
    await page.setViewportSize({ width: 1280, height: 800 });

    // Submitting prompt navigates to /studio?prompt=... without auto-running
    await page
      .locator("#landing-prompt-input")
      .fill("A ceramic teapot on warm oak");
    await page.locator('form button[type="submit"]').click();
    await expect(page).toHaveURL(/\/studio\?prompt=A%20ceramic%20teapot/);
    await expect(page.locator("#studio-prompt-input")).toHaveValue(
      "A ceramic teapot on warm oak",
    );
    await expect(page.locator("img")).toHaveCount(0);

    // Clicking a starter card on / also navigates to /studio?prompt=... without auto-running
    await page.goto("/");
    await page.getByRole("link", { name: /Product photo/i }).click();
    await expect(page).toHaveURL(/\/studio\?prompt=/);
    await expect(page.locator("#studio-prompt-input")).toHaveValue(
      /pour-over kettle/i,
    );
    await expect(page.locator("img")).toHaveCount(0);
  });

  test("auth gates redirect unauthenticated and guest users away from /library and /usage", async ({
    page,
  }) => {
    await page.goto("/library");
    await expect(page).toHaveURL(/\/login/);

    await page.goto("/usage");
    await expect(page).toHaveURL(/\/login/);

    // Now initialize anonymous guest on /studio and verify /library & /usage still redirect to /login
    await page.goto("/studio");
    await expect(page.locator("#studio-prompt-input")).toBeVisible();
    await expect(page.getByText(/Guest trial: 1 free image/i)).toBeVisible();

    await page.goto("/library");
    await expect(page).toHaveURL(/\/login/);

    await page.goto("/usage");
    await expect(page).toHaveURL(/\/login/);
  });

  test("guest 1st image succeeds, 2nd run & edit blocked, cross-guest isolated, and claim-on-signup unlocks /library & /usage", async ({
    page,
    browser,
  }) => {
    await page.goto("/studio");
    await expect(page.locator("#studio-prompt-input")).toBeVisible();
    await expect(page.getByText(/Guest trial: 1 free image/i)).toBeVisible();

    // 1. Guest runs 1st image prompt
    await page
      .locator("#studio-prompt-input")
      .fill("Minimalist ceramic cup on linen");
    await page.getByRole("button", { name: "Send prompt" }).click();

    await expect(
      page.getByAltText("Generated image for: Minimalist ceramic cup on linen"),
    ).toBeVisible();
    await expect(
      page.getByRole("link", { name: /Download/i }).first(),
    ).toBeVisible();

    // Capture guest conversation & artifact IDs for cross-guest check
    const convListRes = await page.request.get("/api/conversations");
    expect(convListRes.ok()).toBe(true);
    const convList = (await convListRes.json()) as {
      conversations: Array<{ id: string }>;
    };
    const guestConvId = convList.conversations[0]?.id;
    expect(guestConvId).toBeTruthy();

    const convDetailRes = await page.request.get(
      `/api/conversations/${guestConvId}`,
    );
    const convDetail = (await convDetailRes.json()) as {
      artifacts: Array<{ id: string }>;
    };
    const guestArtifactId = convDetail.artifacts[0]?.id;
    expect(guestArtifactId).toBeTruthy();

    // 2. Edit & 2nd run are blocked for guest -> sign-up prompt shown
    await page.getByRole("button", { name: "Edit this result" }).first().click();
    await expect(
      page.getByText(/Editing results requires a free account/i),
    ).toBeVisible();
    await expect(page.getByText(/trial complete|sign up/i).first()).toBeVisible();
    await expect(page.getByRole("button", { name: "Send prompt" })).toBeDisabled();

    // 3. Cross-guest isolation: Guest B in fresh context cannot read Guest A's conversation or artifact
    const guestBContext = await browser.newContext();
    try {
      const guestBPage = await guestBContext.newPage();
      await guestBPage.goto("/studio");
      await expect(guestBPage.locator("#studio-prompt-input")).toBeVisible();

      const convResB = await guestBPage.request.get(
        `/api/conversations/${guestConvId}`,
      );
      expect([403, 404]).toContain(convResB.status());

      const artResB = await guestBPage.request.get(
        `/api/artifacts/${guestArtifactId}`,
      );
      expect([403, 404]).toContain(artResB.status());
    } finally {
      await guestBContext.close();
    }

    // 4. Claim on sign-up: Guest A signs up -> migrates conversation/artifact & unlocks /library and /usage
    const claimedEmail = `claimed-${Date.now()}@example.com`;
    await page.goto("/login?mode=signup&from=guest");
    await page.locator('input[name="name"]').fill("Claimed Creator");
    await page.locator('input[name="email"]').fill(claimedEmail);
    await page.locator('input[name="password"]').fill("StudioPassword123!");
    await page.locator('button[type="submit"]').click();

    await expect(page).toHaveURL(/\/studio/);
    await expect(page.locator("#studio-prompt-input")).toBeVisible();

    await page.goto("/library");
    await expect(
      page.getByRole("heading", { name: "Asset Library" }),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Edit in chat" }).first(),
    ).toBeVisible();

    await page.goto("/usage");
    await expect(
      page.getByRole("heading", { name: "Usage & Budget" }),
    ).toBeVisible();
    await expect(page.getByText("Budget Cap")).toBeVisible();
  });
});
