import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, it, expect, beforeEach } from "vitest";
import { TransportControls } from "../TransportControls";
import { useAnimationStore } from "@/stores/animation-store";

describe("TransportControls", () => {
  beforeEach(() => {
    useAnimationStore.setState(useAnimationStore.getInitialState());
  });

  it("renders transport buttons", () => {
    render(<TransportControls />);
    expect(screen.getByRole("button", { name: /play/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /skip to start/i })).toBeInTheDocument();
  });

  it("toggles play on click", async () => {
    render(<TransportControls />);
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: /play/i }));
    expect(useAnimationStore.getState().playing).toBe(true);
  });

  it("steps forward", async () => {
    useAnimationStore.setState({ totalFrames: 30 });
    render(<TransportControls />);
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: /step forward/i }));
    expect(useAnimationStore.getState().currentFrame).toBe(1);
  });
});
