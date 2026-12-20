# Contributing

Use Node 24.12+. Install dependencies with `npm install` (then commit the reviewed generated lockfile). Run `npm test`, `npm run typecheck`, `npm run lint`, `npm run build`, and `npm run evaluate`. Keep engineering fixtures visibly separate from runtime evidence. Do not weaken quality gates, remove failing tests, invent sponsor APIs, or call local diagnostic runs Omega execution. No automatic merges or live external changes without explicit authorization.

Before implementing the missing runtime adapters, verify official installed Omega exports and the documented Tirion headless interface. Read docs/ARCHITECTURE.md for current boundaries. Every repair must be tied to its actual candidate SHA and independent checks. Keep README and SUBMISSION honest as implementation advances.
