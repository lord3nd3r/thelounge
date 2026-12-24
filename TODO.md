# Local development

## Phase 1 · Repository audit and baseline

- [x] Branch from clean master at `70db8bcb` on `dev/local-development`.
- [x] Install with Node 24.19.0 and Yarn 1.22.22 using the frozen lockfile.
- [x] Build the Vue client with Vite and compile the TypeScript server and shared modules.
- [x] Pack locally and check that the extracted CLI reports `v4.6.0-pre.2`.
- [x] Lint passed. Vitest passed 333 tests in 38 files with loopback access.

## Phase 2 · Restore client coverage

- [ ] Include nine omitted helper suites under `test/client/js/helpers`. The existing Vitest patterns only discover client files with test suffixes.
- [ ] Fix malformed IRC ports supplying blank fields to the Connect route in `client/js/socket-events/init.ts`. Two excluded tests reproduce this.
- [ ] Fix the invalid JSON fallback in `client/js/socket.ts` that prevents the message suite from loading without server-provided transports.
- [ ] Check the parser assertions against Vue's rendered DOM.

## Phase 3 · Verify locally

- [ ] Correct the README build instructions and document test prerequisites.
- [ ] Repeat the production build, lint, full tests and packaged CLI check on Linux.
- [ ] Review changes and commit locally. Leave remote branches and release workflows untouched.
