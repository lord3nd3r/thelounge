# Local development

## Phase 1 · Repository audit and baseline

- [x] Branch from clean master at `70db8bcb` on `dev/local-development`.
- [x] Install with Node 24.19.0 and Yarn 1.22.22 using the frozen lockfile.
- [x] Build the Vue client with Vite and compile the TypeScript server and shared modules.
- [x] Pack locally and check that the extracted CLI reports `v4.6.0-pre.2`.
- [x] Lint passed. Vitest passed 333 tests in 38 files with loopback access.

## Phase 2 · Restore client coverage

- [x] Include nine omitted helper suites under `test/client/js/helpers`. The existing Vitest patterns only discover client files with test suffixes.
- [x] Fix malformed IRC ports supplying blank fields to the Connect route in `client/js/socket-events/init.ts`. Two excluded tests reproduce this.
- [x] Fix the invalid JSON fallback in `client/js/socket.ts` that prevents the message suite from loading without server-provided transports.
- [x] Update Vue DOM assertions and preserve plain text for text-default symbols and explicit text variants.

## Phase 3 · Verify locally

- [x] Correct the README build instructions and document test prerequisites.
- [x] Linux verification passed the production build, lint, all 444 tests in 48 files and the packaged CLI version check.
- [x] Review changes and commit locally. Leave remote branches and release workflows untouched.

## Phase 4 · Plugin startup and type checks

- [x] Reproduce the startup race in ts-node and compiled JavaScript. The first lookup found zero commands, then 47 on the next event-loop turn.
- [x] Register built-in commands synchronously and attach IRC listeners before connecting. Preserve registration order and leave third-party command registration unchanged.
- [x] Cover command aliases, listener timing and offline command dispatch. Guard `/part` when no IRC client exists.
- [x] Include client and test TypeScript checks in `yarn test`. Load Vite declarations and serialize the TLS flag for Vue Router.
- [x] Verify all 47 commands are immediately available in development, compiled and locally packed builds. The production build and 447 tests across 49 files passed on Linux.

The startup checks used a deferred connection without contacting a live IRC network. Windows and macOS remain unverified.
