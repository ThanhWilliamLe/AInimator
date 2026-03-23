// UC-6: Export clips flow
// Tests exporting clips via the sidebar Export All button.

import { test, expect } from "@playwright/test";
import { AppPage } from "./pages/app.page";
import { loadProjectAndEnterApp } from "./helpers";

test.describe("UC-6: Export clips", () => {
  test.beforeEach(async ({ page }) => {
    await loadProjectAndEnterApp(page);
  });

  test("Export All button is visible when clips exist", async ({ page }) => {
    const app = new AppPage(page);

    // Project tab is default; Export All should be visible since mock has 1 clip
    await expect(app.exportAllButton).toBeVisible();
  });

  test("clicking Export All shows confirmation in conversation", async ({ page }) => {
    const app = new AppPage(page);

    // Click Export All
    await app.exportAllButton.click();

    // Should see export confirmation message in conversation panel
    await expect(page.getByText(/Exported.*clip\(s\) to \.anim/)).toBeVisible({ timeout: 3000 });
  });
});
