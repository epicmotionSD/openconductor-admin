# Copilot instructions for openconductor-empire-mcp

## Architecture (big picture)
- Node + TypeScript MCP server that runs over stdio; entry point is [src/index.ts](src/index.ts).
- Tool groups live in [src/tools](src/tools) and are registered via `register*Tools` functions.
- Central configuration is in [src/config.ts](src/config.ts) (service env vars/endpoints) and [src/constants.ts](src/constants.ts) (project metadata and paths).
- Local product ops data is JSON in [data](data): features/roadmap/changelog.

## Core data flow
- MCP server → tool handlers → external APIs (Stripe/Supabase/Vercel/GitHub/Sentry) or local JSON via file helpers.
- Supabase is accessed via REST helper `supabaseRequest` in [src/tools/backend.ts](src/tools/backend.ts).

## Tooling patterns (must follow)
- Each tool file defines Zod schemas, then calls `server.registerTool` with `annotations` and a typed handler.
- Use `readOnlyHint`, `destructiveHint`, `idempotentHint`, `openWorldHint` consistently (see [src/tools/docs.ts](src/tools/docs.ts)).
- File I/O must go through [src/services/file-service.ts](src/services/file-service.ts) to enforce size limits and truncation.
- Tool output shape: `{ content: [{ type: 'text', text: ... }], isError?: true }`.

## Integrations & env vars
- Integrations: Stripe, Supabase, Vercel, GitHub, Sentry (see [src/config.ts](src/config.ts)).
- Common env vars used by tools: `STRIPE_SECRET_KEY`, `SUPABASE_URL`, `SUPABASE_SERVICE_KEY`, `VERCEL_TOKEN`, `GITHUB_TOKEN`, `SENTRY_AUTH_TOKEN`, `SENTRY_ORG`.

## Developer workflows
- Build: `npm run build` (tsc) → output in dist/; run: `npm start`.
- Watch mode: `npm run dev` (tsc --watch).
- Typecheck: `npm run lint` (tsc --noEmit).

## Project-specific conventions
- Tool names are prefixed with `empire_` (e.g., `empire_backend_query`).
- Add new tools under [src/tools](src/tools) and register them in [src/index.ts](src/index.ts).
- Avoid direct filesystem access outside file-service helpers.
