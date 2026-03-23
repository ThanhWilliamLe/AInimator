import { render, screen } from "@testing-library/react";
import { describe, it, expect, beforeEach } from "vitest";
import { TimelineBar } from "../TimelineBar";
import { useAnimationStore } from "@/stores/animation-store";

describe("TimelineBar", () => {
  beforeEach(() => {
    useAnimationStore.setState(useAnimationStore.getInitialState());
  });

  it("renders transport controls", () => {
    render(<TimelineBar />);
    expect(screen.getByRole("button", { name: /play/i })).toBeInTheDocument();
  });

  it("renders frame counter", () => {
    useAnimationStore.setState({ currentFrame: 5, totalFrames: 30 });
    render(<TimelineBar />);
    expect(screen.getByText("5/30")).toBeInTheDocument();
  });

  it("renders scrub track", () => {
    render(<TimelineBar />);
    expect(screen.getByRole("slider")).toBeInTheDocument();
  });
});
