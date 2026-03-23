// Shared helpers for E2E tests.
// Provides common setup routines to navigate past the welcome screen
// into the main AppShell with mock data loaded.

import { type Page } from "@playwright/test";

/**
 * Navigate to the app and load a project via "Open Project".
 * The mock handler returns projectState (with skeleton + 1 clip),
 * transitioning the app from WelcomeScreen to AppShell.
 */
export async function loadProjectAndEnterApp(page: Page) {
  await page.goto("/");
  // Wait for the welcome screen to render
  await page.getByText("AI Animator").waitFor({ state: "visible" });
  // Click Open Project — in dev mode, falls back to mock project load
  await page.getByRole("button", { name: /Open Project/ }).click();
  // Wait for AppShell to appear (the sidebar should be visible)
  await page.locator('aside[role="complementary"]').waitFor({ state: "visible", timeout: 5000 });
}
