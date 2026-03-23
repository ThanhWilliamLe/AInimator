// UC-4: Build context flow
// Tests adding reference clips, analyzing, and confirming a style profile.

import { test, expect } from "@playwright/test";
import { AppPage } from "./pages/app.page";
import { loadProjectAndEnterApp } from "./helpers";

test.describe("UC-4: Build context", () => {
  test.beforeEach(async ({ page }) => {
    await loadProjectAndEnterApp(page);
  });

  test("navigate to Context tab and see empty state", async ({ page }) => {
    const app = new AppPage(page);

    await app.switchSidebarTab("Context");

    // Should see empty state messages
    await expect(page.getByText("No style profile")).toBeVisible();
    await expect(page.getByText("No reference clips selected")).toBeVisible();
  });

  test("add reference clip and analyze produces style profile card", async ({ page }) => {
    const app = new AppPage(page);

    await app.switchSidebarTab("Context");

    // The mock project has one clip (walk-confident). Add it as reference.
    const addClipButton = page.locator("aside").getByRole("button", { name: /walk-confident/ });
    await addClipButton.click();

    // The clip should now appear in the reference list
    await expect(page.locator("aside li").filter({ hasText: "walk-confident" })).toBeVisible();

    // Click Analyze Style
    const analyzeBtn = page.locator("aside").getByRole("button", { name: /Analyze Style/ });
    await analyzeBtn.click();

    // Wait for the context confirmation card in conversation panel.
    // The mock emits llm:complete after ~500ms with a style profile.
    // Use first() to handle potential StrictMode double-firing.
    await expect(page.getByText("Style Profile Updated").first()).toBeVisible({ timeout: 5000 });
  });

  test("confirm style profile saves it", async ({ page }) => {
    const app = new AppPage(page);

    await app.switchSidebarTab("Context");

    // Add clip and analyze
    const addClipButton = page.locator("aside").getByRole("button", { name: /walk-confident/ });
    await addClipButton.click();
    const analyzeBtn = page.locator("aside").getByRole("button", { name: /Analyze Style/ });
    await analyzeBtn.click();

    // Wait for confirmation card
    await expect(page.getByText("Style Profile Updated").first()).toBeVisible({ timeout: 5000 });

    // Click Confirm on the first pending card
    const confirmBtn = page.getByRole("button", { name: "Confirm" }).first();
    await confirmBtn.click();

    // Should see "Saved to project" confirmation
    await expect(page.getByText("Saved to project").first()).toBeVisible({ timeout: 3000 });

    // Style active indicator should appear in conversation panel
    await expect(page.getByText("Style active")).toBeVisible();
  });
});
