// Page Object Model for the WelcomeScreen.
// Shown when no project is loaded, or project loaded but no model imported.

import { type Page, type Locator } from "@playwright/test";

export class WelcomePage {
  readonly page: Page;

  // Initial welcome (no project)
  readonly heading: Locator;
  readonly subtitle: Locator;
  readonly newProjectButton: Locator;
  readonly openProjectButton: Locator;

  // Post-project-create (awaiting model import)
  readonly dropZoneText: Locator;
  readonly browseFilesButton: Locator;
  readonly importingIndicator: Locator;

  // Error display
  readonly errorMessage: Locator;

  constructor(page: Page) {
    this.page = page;

    // Initial welcome screen
    this.heading = page.getByText("AI Animator");
    this.subtitle = page.getByText("Generate and tweak animation clips with LLMs");
    this.newProjectButton = page.getByRole("button", { name: /New Project/ });
    this.openProjectButton = page.getByRole("button", { name: /Open Project/ });

    // Post-project (import model step)
    this.dropZoneText = page.getByText(/Drop a rigged model/);
    this.browseFilesButton = page.getByRole("button", { name: /Browse files/ });
    this.importingIndicator = page.getByText("Importing...");

    // Error
    this.errorMessage = page.locator(".text-red-400");
  }

  /** Navigate to the app root. */
  async goto() {
    await this.page.goto("/");
    await this.page.waitForSelector("div");
  }

  /** Click "New Project" — in dev mode this will use mock path. */
  async createNewProject() {
    await this.newProjectButton.click();
  }

  /** Click "Open Project" — in dev mode this will load mock project state. */
  async openProject() {
    await this.openProjectButton.click();
  }

  /** Click "Browse files" to trigger mock import. */
  async browseFiles() {
    await this.browseFilesButton.click();
  }
}
