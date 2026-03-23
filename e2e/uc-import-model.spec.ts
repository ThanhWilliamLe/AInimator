// UC-5: Import model flow
// Tests the welcome screen, project creation, and transition to the main app.

import { test, expect } from "@playwright/test";
import { WelcomePage } from "./pages/welcome.page";

test.describe("UC-5: Import model", () => {
  test("app loads with welcome screen showing New/Open buttons", async ({ page }) => {
    const welcome = new WelcomePage(page);
    await welcome.goto();

    await expect(welcome.heading).toBeVisible();
    await expect(welcome.subtitle).toBeVisible();
    await expect(welcome.newProjectButton).toBeVisible();
    await expect(welcome.openProjectButton).toBeVisible();
  });

  test("New Project transitions to model import drop zone", async ({ page }) => {
    const welcome = new WelcomePage(page);
    await welcome.goto();

    await welcome.createNewProject();

    // After creating project (no skeleton), should show drop zone
    await expect(welcome.dropZoneText).toBeVisible({ timeout: 3000 });
    await expect(welcome.browseFilesButton).toBeVisible();
  });

  test("Open Project loads skeleton and enters AppShell", async ({ page }) => {
    const welcome = new WelcomePage(page);
    await welcome.goto();

    await welcome.openProject();

    // AppShell should appear with sidebar
    const sidebar = page.locator('aside[role="complementary"]');
    await expect(sidebar).toBeVisible({ timeout: 5000 });

    // Verify sidebar shows bone count from mock skeleton (5 bones)
    await expect(page.getByText("5 bones")).toBeVisible();

    // Verify skeleton name is displayed
    await expect(page.getByText("Warrior_Rig")).toBeVisible();
  });

  test("viewport canvas renders after project load", async ({ page }) => {
    const welcome = new WelcomePage(page);
    await welcome.goto();

    await welcome.openProject();

    // Wait for the canvas element (Three.js viewport) to exist
    const canvas = page.locator("canvas").first();
    await expect(canvas).toBeVisible({ timeout: 5000 });
  });
});
