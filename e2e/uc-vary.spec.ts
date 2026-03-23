// UC-3: Vary animation flow
// Tests clicking Vary on a result card to generate a variation.

import { test, expect } from "@playwright/test";
import { AppPage } from "./pages/app.page";
import { loadProjectAndEnterApp } from "./helpers";

test.describe("UC-3: Vary animation", () => {
  test.beforeEach(async ({ page }) => {
    await loadProjectAndEnterApp(page);
  });

  test("clicking Vary on result card generates a new variation", async ({ page }) => {
    const app = new AppPage(page);

    // First, generate/tweak to get a result card
    await app.sendPrompt("energetic run cycle");
    await app.waitForResultCard();

    // Click Vary on the first result card
    await app.varyFirstResult();

    // Wait for a second result card to appear (the variation)
    await expect(app.resultCards).toHaveCount(2, { timeout: 5000 });

    // The second result card should also have Accept/Reject buttons
    const secondCard = app.resultCards.nth(1);
    await expect(secondCard.getByText("Accept")).toBeVisible();
  });
});
