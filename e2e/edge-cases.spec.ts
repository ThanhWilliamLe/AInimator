// Edge case validation tests.
// Tests keyboard shortcuts, clear chat, viewport stability,
// and sidebar tab switching.

import { test, expect } from "@playwright/test";
import { AppPage } from "./pages/app.page";
import { loadProjectAndEnterApp } from "./helpers";

test.describe("Edge cases", () => {
  test.beforeEach(async ({ page }) => {
    await loadProjectAndEnterApp(page);
  });

  test("viewport renders without crash on initial load", async ({ page }) => {
    // Canvas should exist (Three.js renders to canvas)
    const canvas = page.locator("canvas").first();
    await expect(canvas).toBeAttached();

    // Reset camera button in the viewport overlay (title attribute distinguishes it)
    const resetBtn = page.getByTitle("Reset camera");
    await expect(resetBtn).toBeVisible();
  });

  test("sidebar Project tab shows skeleton and clips", async ({ page }) => {
    const app = new AppPage(page);

    await expect(app.projectTab).toHaveAttribute("aria-selected", "true");
    await expect(page.getByText("Warrior_Rig")).toBeVisible();
    await expect(page.getByText("5 bones")).toBeVisible();
  });

  test("sidebar Context tab is accessible", async ({ page }) => {
    const app = new AppPage(page);

    await app.switchSidebarTab("Context");
    await expect(app.contextTab).toHaveAttribute("aria-selected", "true");
    await expect(page.getByRole("heading", { name: "Style Profile" })).toBeVisible();
  });

  test("sidebar Settings tab is accessible", async ({ page }) => {
    const app = new AppPage(page);

    await app.switchSidebarTab("Settings");
    await expect(app.settingsTab).toHaveAttribute("aria-selected", "true");
  });

  // Previously skipped due to React crash — fixed with error boundary + version pre-load
  test("sidebar Versions tab is accessible", async ({ page }) => {
    const app = new AppPage(page);

    await app.switchSidebarTab("Versions");
    await expect(app.versionsTab).toHaveAttribute("aria-selected", "true");
    // Should show undo history heading
    await expect(page.getByText("Undo History")).toBeVisible();
  });

  test("clear chat removes messages but project state persists", async ({ page }) => {
    const app = new AppPage(page);

    // Send a prompt to create a message
    await app.sendPrompt("test prompt for clear");
    await app.waitForResultCard();

    // Now clear chat
    await app.clearChatButton.click();

    // Result cards should be gone
    await expect(app.resultCards).toHaveCount(0, { timeout: 3000 });

    // Project state should persist: skeleton info should still be visible
    await expect(page.getByText("Warrior_Rig")).toBeVisible();
    await expect(page.getByText("5 bones")).toBeVisible();
  });

  test("empty prompt does not send", async ({ page }) => {
    const app = new AppPage(page);

    // Press Enter with empty input
    await app.chatInput.press("Enter");

    // No result card should appear
    await expect(app.resultCards).toHaveCount(0);
  });

  test("sidebar toggle collapses and expands", async ({ page }) => {
    const app = new AppPage(page);

    // Sidebar should start expanded (w-64 class)
    await expect(app.sidebar).toHaveClass(/w-64/);

    // Toggle to collapse
    await app.toggleSidebarButton.click();

    // Should be collapsed (w-12 class, no w-64)
    await expect(app.sidebar).toHaveClass(/w-12/);
    await expect(app.sidebar).not.toHaveClass(/w-64/);

    // Toggle back to expand
    await app.toggleSidebarButton.click();
    await expect(app.sidebar).toHaveClass(/w-64/);
  });

  test("reset camera button is clickable", async ({ page }) => {
    // Use the viewport overlay button (identified by title attribute)
    const resetBtn = page.getByTitle("Reset camera");
    await resetBtn.click();
    // If no error thrown, the test passes
  });
});
