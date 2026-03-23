// src/components/conversation/__tests__/ResultCard.test.tsx
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, it, expect, vi } from "vitest";
import { ResultCard } from "../ResultCard";

describe("ResultCard", () => {
  const props = {
    clipName: "walk-confident",
    duration: 1.0,
    frameCount: 30,
    description: "Confident walk loop",
    status: "pending" as const,
    onAccept: vi.fn(),
    onVary: vi.fn(),
    onCompare: vi.fn(),
    onReject: vi.fn(),
  };

  it("renders clip info", () => {
    render(<ResultCard {...props} />);
    expect(screen.getByText("walk-confident")).toBeInTheDocument();
    expect(screen.getByText(/1\.0s/)).toBeInTheDocument();
    expect(screen.getByText(/30f/)).toBeInTheDocument();
  });

  it("renders action buttons", () => {
    render(<ResultCard {...props} />);
    expect(screen.getByRole("button", { name: /accept/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /vary/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /compare/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /reject/i })).toBeInTheDocument();
  });

  it("calls onAccept when Accept clicked", async () => {
    render(<ResultCard {...props} />);
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: /accept/i }));
    expect(props.onAccept).toHaveBeenCalled();
  });

  it("dims when status is undone", () => {
    render(<ResultCard {...props} status="undone" />);
    expect(screen.getByTestId("result-card")).toHaveClass("opacity-50");
  });
});
