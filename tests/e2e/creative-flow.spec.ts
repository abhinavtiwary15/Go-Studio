import { expect, test } from "@playwright/test";

test.describe("Go Studio M1 & M2 Creative Flow E2E", () => {
  test("sign up, clarification/approval, edit result, reload persistence, and cross-user isolation", async ({
    page,
    browser,
  }) => {
    const suffix = `${Date.now()}_${Math.floor(Math.random() * 10_000)}`;
    const userAEmail = `creator-a-${suffix}@example.com`;
    const userBEmail = `creator-b-${suffix}@example.com`;
    const password = "StudioPassword123!";

    // 1. Sign up User A on /login
    await page.goto("/login");
    await page.getByRole("tab", { name: "Sign up" }).click();
    await page.locator('input[name="name"]').fill("Creator A");
    await page.locator('input[name="email"]').fill(userAEmail);
    await page.locator('input[name="password"]').fill(password);
    await page.locator('button[type="submit"]').click();

    await expect(page.locator("#studio-prompt-input")).toBeVisible({
      timeout: 45_000,
    });

    // 2. Submit prompt triggering clarification -> approval -> result card
    await page
      .locator("#studio-prompt-input")
      .fill("Design a cinematic poster for a botanical tea brand");
    await page.getByRole("button", { name: "Send prompt" }).click();

    await expect(page.getByText("Quick clarification")).toBeVisible();
    const firstOption = page.locator("fieldset button").first();
    await expect(firstOption).toBeVisible();
    await firstOption.click();
    await page.getByRole("button", { name: "Submit answer" }).click();

    await expect(page.getByText("Approval required")).toBeVisible();
    await page.getByRole("button", { name: "Approve" }).click();

    const editButtons = page.getByRole("button", { name: "Edit this result" });
    await expect(editButtons.first()).toBeVisible();

    // Fetch User A's conversation & artifact IDs for step 5 cross-user check
    const convListRes = await page.request.get("/api/conversations");
    expect(convListRes.ok()).toBe(true);
    const convListJson = (await convListRes.json()) as {
      conversations: Array<{ id: string }>;
    };
    const conversationId = convListJson.conversations[0]?.id;
    expect(conversationId).toBeTruthy();

    const convDetailRes = await page.request.get(
      `/api/conversations/${conversationId}`,
    );
    expect(convDetailRes.ok()).toBe(true);
    const convDetailJson = (await convDetailRes.json()) as {
      artifacts: Array<{ id: string }>;
    };
    const firstArtifactId = convDetailJson.artifacts[0]?.id;
    expect(firstArtifactId).toBeTruthy();

    // 3. Click "Edit this result" -> submit edit prompt -> verify new child result appears
    await editButtons.first().click();
    await expect(page.getByText(/Editing: Result 1/)).toBeVisible();

    await page
      .locator("#studio-prompt-input")
      .fill("Make the lighting warmer and add gold foil");
    await page.getByRole("button", { name: "Send prompt" }).click();

    await expect(
      page.getByAltText(
        "Generated image for: Make the lighting warmer and add gold foil",
      ),
    ).toBeVisible();

    // 4. Reload page -> verify conversation history and results persist
    await page.reload();
    await expect(page.locator("#studio-prompt-input")).toBeVisible({
      timeout: 45_000,
    });

    const historyNav = page.getByRole("navigation", {
      name: "Conversation history",
    });
    const convButton = historyNav.getByRole("button").first();
    await expect(convButton).toBeVisible();
    await convButton.click();

    await expect(
      page.getByText("Design a cinematic poster for a botanical tea brand"),
    ).toBeVisible();
    await expect(
      page.getByText("Make the lighting warmer and add gold foil"),
    ).toBeVisible();
    await expect(
      page.getByAltText(
        "Generated image for: Design a cinematic poster for a botanical tea brand",
      ),
    ).toBeVisible();
    await expect(
      page.getByAltText(
        "Generated image for: Make the lighting warmer and add gold foil",
      ),
    ).toBeVisible();
    expect(await editButtons.count()).toBeGreaterThanOrEqual(2);

    // 5. Open a fresh browser context as User B -> verify User B cannot read User A's conversation or artifact API URLs (403/404)
    const contextB = await browser.newContext();
    try {
      const pageB = await contextB.newPage();
      await pageB.goto("/login");
      await pageB.getByRole("tab", { name: "Sign up" }).click();
      await pageB.locator('input[name="name"]').fill("Creator B");
      await pageB.locator('input[name="email"]').fill(userBEmail);
      await pageB.locator('input[name="password"]').fill(password);
      await pageB.locator('button[type="submit"]').click();

      await expect(pageB.locator("#studio-prompt-input")).toBeVisible();

      const otherConvRes = await pageB.request.get(
        `/api/conversations/${conversationId}`,
      );
      expect([403, 404]).toContain(otherConvRes.status());

      const otherArtRes = await pageB.request.get(
        `/api/artifacts/${firstArtifactId}`,
      );
      expect([403, 404]).toContain(otherArtRes.status());
    } finally {
      await contextB.close();
    }
  });
});
