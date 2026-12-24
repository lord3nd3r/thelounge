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

## Phase 5 · IRC connection lifecycle

- [x] Exercise registration, channel joins, two-way messages, disconnect and reconnect over TCP using a temporary IRC fixture bound to `127.0.0.1`.
- [x] Reproduce a stale startup command after a quick reconnect. Cancel delayed commands and joins on socket close and verify only the new session's work runs.
- [x] Repeat the loopback test against the compiled JavaScript from the local package and verify the packaged CLI version.
- [x] Run the production build and 449 tests in 51 files on Linux.

## Phase 6 · TLS verification

- [x] Honor `defaults.rejectUnauthorized` for new networks created with `/connect` or `/server`. Leave the form and saved network settings unchanged.
- [x] Test both configured values and verify that the default rejects an untrusted loopback certificate before registration.
- [x] Exercise registration, messaging and reconnect with an ephemeral trusted certificate. Restore the test worker's trust settings after the test.
- [x] Verify the production build, lint, type checks and 453 tests across 51 files on Linux with Node 24.19.0. All three IRC lifecycle tests also passed against the extracted local package.

The trusted certificate test requires Node's `tls.setDefaultCACertificates` and skips when unavailable. Public IRC networks, native Windows and macOS remain unverified.

## Phase 7 · Multiline messages and replies

- [x] Route ordinary and slash-escaped pastes through the message handler on all networks. A later line starting with `/me` stays literal even without multiline support.
- [x] Preserve command sequences when the first line starts with a command. Handle CRLF and blank lines without changing the caller's input object.
- [x] Match local reply indicators to the tags sent for messages, actions and notices.
- [x] Check the IRC frames over loopback TCP and TLS before and after negotiating multiline support. Verify a reply exceeding the line limit falls back to separately tagged messages.
- [x] Pass the production build, lint, type checks and 458 tests across 52 files on Linux. Repeat all three lifecycle tests against the extracted package.

## Phase 8 · History, search and WHOIS verification

- [x] Verify multiline text, message IDs and reply context survive SQLite reload and search.
- [x] Check for an extra matching row before offering older search results. Compare full local dates for search markers.
- [x] Verify the inherited WHOIS IP display with simulated server replies. The compiled server handled 338, 378 and omitted IPs. Vue tests cover IPv4, IPv6 and an actual host without an IP.
- [ ] Verify operator and ordinary-user WHOIS on the intended IRC daemon with authorized test accounts.
- [ ] Test the interface in a browser and on native Windows and macOS.
- [ ] Implement jumping from a search result to its original conversation position.
