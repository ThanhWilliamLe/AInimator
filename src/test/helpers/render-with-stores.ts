// src/test/helpers/render-with-stores.ts
import { render, type RenderOptions } from "@testing-library/react";
import type { ReactElement } from "react";

// Stores auto-reset in beforeEach — no provider wrapper needed with Zustand
// This helper exists for future provider needs (e.g., R3F Canvas wrapper)
export function renderWithStores(ui: ReactElement, options?: RenderOptions) {
  return render(ui, options);
}
