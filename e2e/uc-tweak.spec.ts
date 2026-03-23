// UC-2: Tweak animation flow
// Tests sending a tweak instruction for an active clip.

import { test, expect } from "@playwright/test";
import { AppPage } from "./pages/app.page";
import { loadProjectAndEnterApp } from "./helpers";

test.describe("UC-2: Tweak animation", () => {
  test.beforeEach(async ({ page }) => {
    await loadProjectAndEnterApp(page);
  });

  test("with active clip, sending a prompt triggers tweak and shows result", async ({ page }) => {
    const app = new AppPage(page);

    // The mock project auto-selects the first clip (walk-confident).
    // Verify the "Tweaking" indicator is visible.
    await expect(page.getByText("Tweaking")).toBeVisible();
    // Verify clip name appears in the sidebar list (use specific sidebar locator)
    const clipInSidebar = page.locator("aside li").filter({ hasText: "walk-confident" });
    await expect(clipInSidebar).toBeVisible();

    // Send a tweak instruction
    await app.sendPrompt("make the arms swing wider");

    // Wait for the tweaked result card
    await app.waitForResultCard();

    // Verify a result card appeared
    const firstCard = app.resultCards.first();
    await expect(firstCard).toBeVisible();
    await expect(firstCard.getByText("Accept")).toBeVisible();
  });

  test("tweak result shows modified clip in result card", async ({ page }) => {
    const app = new AppPage(page);

    await app.sendPrompt("add more bounce to the hips");
    await app.waitForResultCard();

    // The result card should display clip info (duration, frame count)
    const firstCard = app.resultCards.first();
    // clipWalk has duration 1.0s and 30 frames (1.0 * 30fps)
    await expect(firstCard.getByText(/1\.0s/)).toBeVisible();
  });
});
