// Page Object Model for the main AppShell view.
// Provides selectors for sidebar, conversation panel, viewport, and timeline.

import { type Page, type Locator } from "@playwright/test";

export class AppPage {
  readonly page: Page;

  // Sidebar
  readonly sidebar: Locator;
  readonly projectTab: Locator;
  readonly contextTab: Locator;
  readonly versionsTab: Locator;
  readonly settingsTab: Locator;
  readonly toggleSidebarButton: Locator;

  // Sidebar content — Project tab
  readonly skeletonInfo: Locator;
  readonly clipList: Locator;
  readonly exportAllButton: Locator;

  // Sidebar content — Context tab
  readonly styleProfileHeading: Locator;
  readonly analyzeButton: Locator;

  // Conversation panel
  readonly chatInput: Locator;
  readonly sendButton: Locator;
  readonly sessionHeader: Locator;
  readonly clearChatButton: Locator;
  readonly conversationMessages: Locator;
  readonly typingIndicator: Locator;

  // Result cards
  readonly resultCards: Locator;

  // Context confirmation cards
  readonly contextConfirmationCards: Locator;

  // Viewport
  readonly viewport: Locator;
  readonly viewportCanvas: Locator;
  readonly resetCameraButton: Locator;

  constructor(page: Page) {
    this.page = page;

    // Sidebar
    this.sidebar = page.locator('aside[role="complementary"]');
    this.projectTab = page.locator('button[role="tab"][aria-label="Project"]');
    this.contextTab = page.locator('button[role="tab"][aria-label="Context"]');
    this.versionsTab = page.locator('button[role="tab"][aria-label="Versions"]');
    this.settingsTab = page.locator('button[role="tab"][aria-label="Settings"]');
    this.toggleSidebarButton = page.locator('button[aria-label="Toggle sidebar"]');

    // Sidebar content — Project tab
    this.skeletonInfo = page.locator("text=bones");
    this.clipList = page.locator("aside ul");
    this.exportAllButton = page.getByText("Export All");

    // Sidebar content — Context tab
    this.styleProfileHeading = page.getByText("Style Profile", { exact: false });
    this.analyzeButton = page.getByRole("button", { name: /Analyze Style|Re-analyze|Analyzing/ });

    // Conversation panel
    this.chatInput = page.locator('textarea[role="textbox"]');
    this.sendButton = page.locator('button[aria-label="Send message"]');
    this.sessionHeader = page.locator("text=Chat");
    this.clearChatButton = page.getByText("Clear Chat");
    this.conversationMessages = page.locator(".overflow-y-auto");
    this.typingIndicator = page.locator("text=Generating");

    // Result cards
    this.resultCards = page.locator('[data-testid="result-card"]');

    // Context confirmation cards
    this.contextConfirmationCards = page.locator("text=Style Profile Updated").locator("..");

    // Viewport
    this.viewport = page.locator("canvas").first();
    this.viewportCanvas = page.locator("canvas").first();
    this.resetCameraButton = page.getByTitle("Reset camera");
  }

  /** Navigate to the app root and wait for initial load. */
  async goto() {
    await this.page.goto("/");
    // Wait for React to mount
    await this.page.waitForSelector("div");
  }

  /** Type a prompt and submit with Enter. */
  async sendPrompt(text: string) {
    await this.chatInput.fill(text);
    await this.chatInput.press("Enter");
  }

  /** Click a sidebar tab by label. */
  async switchSidebarTab(tab: "Project" | "Context" | "Versions" | "Settings") {
    const tabButton = this.page.locator(`button[role="tab"][aria-label="${tab}"]`);
    await tabButton.click();
  }

  /** Wait for a result card to appear in the conversation. */
  async waitForResultCard() {
    await this.resultCards.first().waitFor({ state: "visible", timeout: 5000 });
  }

  /** Click Accept on the first pending result card. */
  async acceptFirstResult() {
    const acceptBtn = this.resultCards.first().getByText("Accept");
    await acceptBtn.click();
  }

  /** Click Reject on the first pending result card. */
  async rejectFirstResult() {
    const rejectBtn = this.resultCards.first().getByText("Reject");
    await rejectBtn.click();
  }

  /** Click Vary on the first pending result card. */
  async varyFirstResult() {
    const varyBtn = this.resultCards.first().getByText("Vary");
    await varyBtn.click();
  }

  /** Click Compare on the first pending result card. */
  async compareFirstResult() {
    const compareBtn = this.resultCards.first().getByText("Compare");
    await compareBtn.click();
  }

  /** Get the number of clips listed in the sidebar Project tab. */
  async getClipCount(): Promise<number> {
    // Each clip is an li in the clip list
    const items = this.sidebar.locator("ul li");
    return items.count();
  }
}
