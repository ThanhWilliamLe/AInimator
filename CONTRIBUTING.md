# Contributing to AI Animator

Thanks for your interest in contributing! AI Animator is an AI-powered tool that generates Unity animation clips using LLMs.

## Prerequisites

- [Node.js](https://nodejs.org/) 24+
- [pnpm](https://pnpm.io/) 10+
- [Rust](https://rustup.rs/) (stable toolchain)
- [Tauri prerequisites](https://v2.tauri.app/start/prerequisites/) for your platform

## Development Setup

```bash
# Clone the repo
git clone https://github.com/<owner>/ai-animator.git
cd ai-animator

# Install frontend dependencies
pnpm install

# Run in development mode (hot reload)
pnpm tauri dev
```

## Testing

```bash
# Frontend tests (Vitest + Testing Library)
pnpm test

# Rust tests
cd src-tauri && cargo test

# Typecheck
pnpm typecheck

# Lint
pnpm lint
cargo clippy -- -D warnings
```

## Code Quality

All PRs must pass:
- `pnpm lint` — ESLint
- `pnpm format:check` — Prettier
- `pnpm typecheck` — TypeScript strict mode
- `pnpm test` — 208+ frontend tests
- `cargo clippy -- -D warnings` — Rust lints
- `cargo test` — 195+ Rust tests

## Project Structure

```
src/                     # React frontend (TypeScript)
  components/            # UI components (conversation, sidebar, viewport, timeline)
  stores/                # Zustand state management
  lib/                   # Animation engine, IPC layer
  types/                 # TypeScript type definitions
src-tauri/               # Rust backend
  src/llm/               # LLM backends (Claude API, Claude Code CLI, Gemini CLI)
  src/models/            # Data model (clips, skeletons, sessions)
  src/validation/        # 5-step validation pipeline
  src/anim/              # .anim parser/serializer
  src/version/           # Undo buffer + snapshot system
  src/export/            # Unity .anim export
```

## Pull Request Guidelines

1. **Discuss first** — Open an issue before starting significant work
2. **Write tests** — New features need tests; bug fixes need regression tests
3. **Pass all checks** — CI must be green before merge
4. **One concern per PR** — Keep PRs focused and reviewable
5. **Describe your changes** — Include what changed, why, and how to test it

## Architecture Notes

- **Frontend:** React 19 + Tailwind CSS 4 + React Three Fiber (3D viewport)
- **Backend:** Rust (Tauri v2) — handles LLM communication, file I/O, validation
- **IPC:** Tauri commands (frontend → backend) + events (backend → frontend)
- **LLM backends:** Claude API (HTTP), Claude Code CLI (subprocess), Gemini CLI (subprocess)

## License

By contributing, you agree that your contributions will be licensed under the same license as the project.
