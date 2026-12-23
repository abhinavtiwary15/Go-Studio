import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

// Valid 1x1 PNG buffer
const TINY_PNG_BASE64 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";

async function signUpFreshUser(page: Page, prefix: string): Promise<string> {
  const email = `${prefix}-${Date.now()}-${Math.floor(Math.random() * 100_000)}@example.com`;
  await page.goto("/login");
  await page.getByRole("tab", { name: "Sign up" }).click();
  await page.locator('input[name="name"]').fill(`User ${prefix}`);
  await page.locator('input[name="email"]').fill(email);
  await page.locator('input[name="password"]').fill("StudioPassword123!");
  await page.locator('button[type="submit"]').click();
  await expect(page.locator("#studio-prompt-input")).toBeVisible();
  return email;
}

test.describe("Go Studio Full Flows, Accessibility, Keyboard & Mobile", () => {
  test("axe-core WCAG scan on /login and /studio, plus keyboard navigation pass", async ({
    page,
  }) => {
    await page.goto("/login");
    await expect(page.getByRole("tab", { name: "Sign up" })).toBeVisible();

    const loginAxe = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag22aa"])
      .analyze();
    const loginCriticalOrSerious = loginAxe.violations.filter(
      (v) => v.impact === "critical" || v.impact === "serious",
    );
    expect(loginCriticalOrSerious).toEqual([]);

    // Keyboard pass: switch to Sign up and fill form via keyboard
    await page.getByRole("tab", { name: "Sign up" }).focus();
    await page.keyboard.press("Enter");
    const email = `a11y-${Date.now()}@example.com`;
    await page.locator('input[name="name"]').fill("A11y User");
    await page.locator('input[name="email"]').fill(email);
    await page.locator('input[name="password"]').fill("StudioPassword123!");
    await page.locator('input[name="password"]').press("Enter");

    await expect(page.locator("#studio-prompt-input")).toBeVisible();

    const studioAxe = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag22aa"])
      .analyze();
    const studioCriticalOrSerious = studioAxe.violations.filter(
      (v) => v.impact === "critical" || v.impact === "serious",
    );
    expect(studioCriticalOrSerious).toEqual([]);

    // Keyboard pass: submit prompt via Enter, answer clarification & approve via keyboard
    await page.locator("#studio-prompt-input").focus();
    await page.keyboard.type("Design a minimalist poster");
    await page.keyboard.press("Enter");

    await expect(page.getByText("Quick clarification")).toBeVisible({
      timeout: 45_000,
    });
    const firstOpt = page.locator("fieldset button").first();
    await firstOpt.press("Enter");
    await page.getByRole("button", { name: "Submit answer" }).press("Enter");

    await expect(page.getByText("Approval required")).toBeVisible();
    await page.getByRole("button", { name: "Approve" }).press("Enter");

    await expect(
      page.getByAltText("Generated image for: Design a minimalist poster"),
    ).toBeVisible();
  });

  test("covers reject, cancel, and upload flows", async ({ page }) => {
    await signUpFreshUser(page, "flows-1");

    // 1. Upload valid PNG
    const fileInput = page.locator('input[type="file"]');
    await fileInput.setInputFiles({
      name: "ref.png",
      mimeType: "image/png",
      buffer: Buffer.from(TINY_PNG_BASE64, "base64"),
    });
    await expect(page.getByText(/Ref 1:/)).toBeVisible();

    await page
      .locator("#studio-prompt-input")
      .fill("Create a clean studio product shot");
    await page.getByRole("button", { name: "Send prompt" }).click();
    await expect(
      page.getByAltText("Generated image for: Create a clean studio product shot"),
    ).toBeVisible();

    // 2. Reject approval flow
    await page
      .locator("#studio-prompt-input")
      .fill("Design a poster for skincare");
    await page.getByRole("button", { name: "Send prompt" }).click();

    await expect(page.getByText("Quick clarification")).toBeVisible({
      timeout: 45_000,
    });
    await page.locator("fieldset button").first().click();
    await page.getByRole("button", { name: "Submit answer" }).click();

    await expect(page.getByText("Approval required")).toBeVisible();
    await page.getByRole("button", { name: "Reject" }).click();
    await expect(page.getByText("Run cancelled.").first()).toBeVisible();

    // 3. Cancel active run while waiting_for_input
    await page
      .locator("#studio-prompt-input")
      .fill("Design a poster for headphones");
    await page.getByRole("button", { name: "Send prompt" }).click();

    await expect(page.getByText("Quick clarification")).toBeVisible({
      timeout: 45_000,
    });
    await page.getByRole("button", { name: "Cancel active run" }).click();
    await expect(page.getByText("Run cancelled.").nth(1)).toBeVisible();
  });

  test("covers failure, retry, and partial success flows", async ({ page }) => {
    await signUpFreshUser(page, "flows-2");

    // 1. Failure + Retry
    await page.locator("#studio-prompt-input").fill("Please fail this run");
    await page.getByRole("button", { name: "Send prompt" }).click();

    await expect(page.getByText("Generation failed").first()).toBeVisible();
    await page.getByRole("button", { name: "Retry" }).first().click();
    await expect(page.getByText("Generation failed")).toHaveCount(2);

    // 2. Partial success
    await page
      .locator("#studio-prompt-input")
      .fill("Generate a partial landscape");
    await page.getByRole("button", { name: "Send prompt" }).click();

    await expect(page.getByText("Partial result")).toBeVisible();
    await expect(
      page.getByAltText("Generated image for: Generate a partial landscape"),
    ).toBeVisible();
  });

  test("covers over-budget blocking and mobile viewport sheets (375x812)", async ({
    page,
  }) => {
    await signUpFreshUser(page, "budget-mobile");

    // With RUN_RESERVATION_NANO_USD=$4.90 on $5.00 budget, 3 runs succeed ($0.12 settled), 4th is blocked
    for (let i = 1; i <= 3; i += 1) {
      const prompt = `Minimalist ceramic bowl ${i}`;
      await page.locator("#studio-prompt-input").fill(prompt);
      await page.getByRole("button", { name: "Send prompt" }).click();
      await expect(
        page.getByAltText(`Generated image for: ${prompt}`),
      ).toBeVisible();
    }

    await page
      .locator("#studio-prompt-input")
      .fill("Minimalist ceramic bowl 4");
    await page.getByRole("button", { name: "Send prompt" }).click();
    await expect(page.getByText(/Insufficient budget remaining/i)).toBeVisible();

    // Mobile viewport check (375x812): history & canvas sheets open/close cleanly
    await page.setViewportSize({ width: 375, height: 812 });

    await page
      .getByRole("button", { name: "Open conversation history" })
      .click();
    await expect(
      page.getByRole("dialog", { name: "History & Budget" }),
    ).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(
      page.getByRole("dialog", { name: "History & Budget" }),
    ).toBeHidden();

    await page.getByRole("button", { name: "Open canvas preview" }).click();
    await expect(
      page.getByRole("dialog", { name: "Canvas Preview" }),
    ).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(
      page.getByRole("dialog", { name: "Canvas Preview" }),
    ).toBeHidden();
  });
});
