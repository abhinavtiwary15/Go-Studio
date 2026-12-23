import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

test.describe("Go Studio Step 4 Features (Direction, Version Tree/Compare, Library, Usage)", () => {
  test("creative direction controls, version tree + compare, /library, and /usage with axe-core", async ({
    page,
  }) => {
    const email = `features-${Date.now()}@example.com`;
    await page.goto("/login");
    await page.getByRole("tab", { name: "Sign up" }).click();
    await page.locator('input[name="name"]').fill("Features User");
    await page.locator('input[name="email"]').fill(email);
    await page.locator('input[name="password"]').fill("StudioPassword123!");
    await page.locator('button[type="submit"]').click();
    await expect(page.locator("#studio-prompt-input")).toBeVisible();

    // 1. Creative direction controls -> submit run and verify payload
    const dirBtn = page.getByRole("button", {
      name: "Toggle creative direction controls",
    });
    await expect(dirBtn).toBeVisible();
    if ((await dirBtn.getAttribute("aria-expanded")) !== "true") {
      await dirBtn.click();
    }
    await expect(page.getByLabel("Aspect ratio")).toBeVisible();

    await page.getByLabel("Aspect ratio").selectOption("16:9");
    await page.getByLabel("Style").selectOption("cinematic");
    await page.getByLabel("Camera").selectOption("close-up");
    await page.getByLabel("Lighting").selectOption("golden-hour");

    const runRequestPromise = page.waitForRequest(
      (req) =>
        req.method() === "POST" && /\/api\/conversations\/[^/]+\/runs$/.test(req.url()),
    );

    await page
      .locator("#studio-prompt-input")
      .fill("A glass perfume bottle on travertine");
    await page.getByRole("button", { name: "Send prompt" }).click();

    const runReq = await runRequestPromise;
    const runPayload = runReq.postDataJSON() as {
      directionControls?: Record<string, string>;
    };
    expect(runPayload.directionControls).toMatchObject({
      aspectRatio: "16:9",
      style: "cinematic",
      camera: "close-up",
      lighting: "golden-hour",
    });

    await expect(
      page.getByAltText(
        "Generated image for: A glass perfume bottle on travertine",
      ),
    ).toBeVisible();
    await expect(
      page.locator('a[href^="/api/artifacts/"]').first(),
    ).toBeVisible({ timeout: 30_000 });

    // 2. Edit result -> Version tree + Compare mode in Canvas panel
    await page.getByRole("button", { name: "Edit this result" }).first().click();
    await page
      .locator("#studio-prompt-input")
      .fill("Add soft morning shadows");
    await page.getByRole("button", { name: "Send prompt" }).click();

    await expect(
      page.getByAltText("Generated image for: Add soft morning shadows"),
    ).toBeVisible();

    const compareBtn = page.getByRole("button", { name: "Compare" });
    await expect(compareBtn).toBeVisible();
    await compareBtn.click();
    await expect(page.getByText("Side-by-side comparison")).toBeVisible();

    // 3. Asset Library (/library)
    await page.goto("/library");
    await expect(
      page.getByRole("heading", { name: "Asset Library" }),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Edit in chat" }).first(),
    ).toBeVisible();

    await page.getByRole("button", { name: "Videos" }).click();
    await expect(
      page.getByRole("button", { name: "Edit in chat" }),
    ).toHaveCount(0);

    await page.getByRole("button", { name: "Images" }).click();
    await expect(
      page.getByRole("button", { name: "Edit in chat" }).first(),
    ).toBeVisible();

    await page.getByRole("button", { name: "All" }).click();
    await page.getByRole("button", { name: "Edit in chat" }).first().click();
    await expect(page).toHaveURL(/\?conversationId=.*&editArtifactId=/);
    await expect(page.locator("#studio-prompt-input")).toBeVisible();

    // 4. Usage & Budget (/usage) + axe-core WCAG 2.2 AA scan
    await page.goto("/usage");
    await expect(
      page.getByRole("heading", { name: "Usage & Budget" }),
    ).toBeVisible();
    await expect(page.getByText("Budget Cap")).toBeVisible();
    await expect(page.getByText("Settled Spend")).toBeVisible();
    await expect(page.getByText("reserve").first()).toBeVisible();
    await expect(page.getByText("settle").first()).toBeVisible();

    const usageAxe = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag22aa"])
      .analyze();
    const usageViolations = usageAxe.violations.filter(
      (v) => v.impact === "critical" || v.impact === "serious",
    );
    expect(usageViolations).toEqual([]);
  });
});
