// src/components/conversation/__tests__/ConversationPanel.test.tsx
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, it, expect, beforeEach } from "vitest";
import { ConversationPanel } from "../ConversationPanel";
import { useConversationStore } from "@/stores/conversation-store";
import { useProjectStore } from "@/stores/project-store";
import { skeletonHumanoid } from "@/test/fixtures/skeleton-humanoid";

describe("ConversationPanel", () => {
  beforeEach(() => {
    useConversationStore.setState(useConversationStore.getInitialState());
    useProjectStore.setState(useProjectStore.getInitialState());
  });

  it("shows import prompt when no skeleton", () => {
    render(<ConversationPanel />);
    expect(screen.getByText(/import a model/i)).toBeInTheDocument();
  });

  it("shows typing prompt when skeleton loaded", () => {
    useProjectStore.setState({ skeleton: skeletonHumanoid });
    useConversationStore.getState().setActiveClipId("c_test1");
    render(<ConversationPanel />);
    expect(screen.getByText(/type a prompt/i)).toBeInTheDocument();
  });

  it("disables input when no skeleton (EC-U09)", () => {
    render(<ConversationPanel />);
    expect(screen.getByRole("textbox")).toBeDisabled();
  });

  it("adds user message on send when skeleton loaded", async () => {
    useProjectStore.setState({ skeleton: skeletonHumanoid });
    useConversationStore.getState().setActiveClipId("c_test1");
    render(<ConversationPanel />);
    const user = userEvent.setup();
    const input = screen.getByRole("textbox");
    await user.type(input, "test animation{Enter}");
    expect(screen.getByText("test animation")).toBeInTheDocument();
  });

  it("renders system status messages", () => {
    useConversationStore.getState().setActiveClipId("c_test1");
    useConversationStore.getState().addSystemStatus("Generating...");
    render(<ConversationPanel />);
    expect(screen.getByText("Generating...")).toBeInTheDocument();
  });
});
