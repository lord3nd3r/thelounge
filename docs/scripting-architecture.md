# The Lounge — Isolated Scripting Engine Architecture

## Overview

The Lounge's native scripting engine brings mIRC/HexChat-style event-driven scripting, timers, persistent variables, and inter-script communication directly into The Lounge's persistent server architecture without requiring users to write full Node.js plugins.

Scripts run server-side inside per-script WebAssembly-isolated QuickJS sandboxes (`quickjs-emscripten`), so:

- Scripts and timers continue running while the user's browser is closed, as long as the user's Lounge `Client` session remains active.
- Scripts cannot access Node.js APIs, the filesystem, network sockets, host prototypes, environment variables, or other users' data.
- Existing Node.js plugin packages (`packages/*`), built-in commands (`server/plugins/inputs/*`), and declarative customizations (`customAliases`, `contextVariables`, `customContextMenus`) continue to work untouched.

---

## 1. Sandbox Isolation Model

We explicitly **do not** use Node.js `vm` as a security boundary. Instead, every enabled user script executes inside its own dedicated **QuickJS-in-WebAssembly** runtime (`quickjs-emscripten`):

- **Separate WASM Linear Memory**: Each script gets its own `QuickJSRuntime` and `QuickJSContext` backed by an isolated WASM heap. There are no shared JavaScript objects or prototypes between scripts or between a script and Node.js.
- **Zero Node.js Globals**: Inside the sandbox, `process`, `require`, `module`, `exports`, `Buffer`, `fs`, `child_process`, `fetch`, and `setTimeout` (host) do not exist. `globalThis.constructor` resolves to QuickJS's own internal `Function`, never the host V8 `Function`.
- **Hard Memory & Stack Limits**:
  - Default heap limit: **8 MiB** per script runtime (configurable ceiling: **16 MiB**).
  - Default call stack limit: **512 KiB**.
  - Memory exhaustion throws an internal QuickJS allocation error and never crashes the Node.js process.
- **Strict CPU / Infinite-Loop Protection**:
  - Before every evaluation and every event/timer/IPC callback, an interrupt handler (`shouldInterruptAfterDeadline`) is installed with a default **500 ms** deadline (configurable ceiling: **2000 ms**).
  - Infinite loops (`while (true) {}`) are terminated deterministically by QuickJS's bytecode interrupt hook.
  - Pending microtask jobs are drained with a bounded step limit under the same deadline.
- **Safe Boundary Marshaling**:
  - Values crossing between Node.js and QuickJS are strictly plain, JSON-safe primitives/arrays/objects with bounded recursion depth (max 8), bounded string lengths (max 16 KiB), and bounded key counts (max 200).
- **Error Isolation & Auto-Disable**:
  - Uncaught errors, timeouts, and OOM errors are caught per script, logged to the user's audit/execution log, and never propagate to the IRC event loop or other users.
  - After **5 consecutive errors** (or immediately on an out-of-memory error), the script is automatically disabled and its WASM runtime is disposed.
- **Emergency Kill Switch**:
  - `emergencyStopAll()` immediately disables all scripts for the user, clears all active timers, disposes all QuickJS runtimes, persists the disabled state, and records an audit entry.

---

## 2. Per-User Isolation & Server-Side Persistence

Each Lounge `Client` owns an independent `ScriptManager` instance with its own runtimes, timers, rate limiters, IPC bus, and log ring buffer.

### Storage Layout

In private/multi-user mode, user scripting state is stored under the Lounge home directory:

```text
<THELOUNGE_HOME>/scripts/<safe-user-key>/
├── scripts.json      # Script records (id, name, description, code, enabled, permissions, metadata)
└── variables.json    # Persistent user-scoped script variables with quotas
```

- **Path Traversal Protection**: User identifiers are sanitized and verified with `path.resolve` prefix checks so a user key can never escape `<THELOUNGE_HOME>/scripts/`.
- **Atomic Writes**: Files are written to a temporary sibling file and atomically renamed to prevent corruption.
- **Quotas**:
  - Max **50 scripts** per user; max **128 KiB** per script source.
  - Max **200 persistent variables** per user; max **128 chars** per key; max **16 KiB** per serialized value; max **256 KiB** total variable storage per user.
- **Public Mode**: When `Config.values.public` is enabled (ephemeral anonymous clients), storage operates strictly in memory with no disk writes.

---

## 3. Permission Model

Scripts default to **least privilege** (`permissions: []`). Privileged capabilities must be explicitly granted per script:

| Permission    | Capability                                                                                 |
| ------------- | ------------------------------------------------------------------------------------------ |
| `irc:send`    | Send channel/private messages, actions, and notices (`lounge.irc.say`, `action`, `notice`) |
| `irc:command` | Execute Lounge slash commands via normal input dispatch (`lounge.irc.command`)             |
| `irc:raw`     | Send raw IRC protocol lines (`lounge.irc.raw`)                                             |
| `timers`      | Register and clear timers (`lounge.timers.setTimeout`, `setInterval`, `clear`)             |
| `storage`     | Read and write persistent user-scoped variables (`lounge.vars.*`)                          |
| `events:raw`  | Subscribe to `RAW` IRC protocol events                                                     |
| `scripts:ipc` | Emit and subscribe to messages on the user's inter-script event bus (`lounge.bus.*`)       |

Every denied call is rejected cleanly, throws a sandbox-visible permission error, and writes an `audit` entry to the user's script logs.

---

## 4. Rate Limiting & Recursion Protection

- **Token-Bucket IRC Rate Limiter**:
  - Per-script bucket: **10 tokens** burst capacity, **2 tokens/sec** refill.
  - Per-user aggregate bucket: **30 tokens** burst capacity, **5 tokens/sec** refill.
  - Applies to all outbound IRC actions (`irc:send`, `irc:command`, `irc:raw`) to prevent IRC flood kicks and server abuse.
- **Recursion / Re-Entrancy Guards**:
  - Event dispatch, `INPUT` dispatch, and inter-script `bus.emit` each track active call depth per user (max depth **4**).
  - Self-triggering loops (e.g., an `INPUT` handler calling `lounge.irc.command` or two scripts pinging each other on `lounge.bus`) are halted cleanly and logged.
- **Timer Guardrails**:
  - Minimum timer delay/interval: **100 ms** (clamped/enforced).
  - Maximum **20 active timers** per script, **100 active timers** per user.

---

## 5. IRC Event Bridge & Filtering

The event bridge (`server/plugins/scripting/eventBridge.ts`) attaches non-invasively to each network's `irc-framework` instance during `Client.connectToNetwork` and hooks `INPUT` in `Client.inputLine`.

### Supported Events

`CONNECT`, `DISCONNECT`, `JOIN`, `PART`, `QUIT`, `KICK`, `NICK`, `TEXT`, `ACTION`, `NOTICE`, `PRIVMSG`, `MODE`, `TOPIC`, `INVITE`, `CTCP`, `CTCPREPLY`, `RAW`, `TIMER`, `INPUT`, `MENU` (triggered via `scripts:invoke` from custom context menu actions).

Note: Incoming `privmsg` events emit both `PRIVMSG` and `TEXT` so scripts can use either mIRC-style `TEXT` or IRC-style `PRIVMSG`. `RAW` events are only delivered to scripts holding `events:raw`.

### Event Filtering

Listeners accept an optional filter object:

```js
lounge.on("TEXT", {
  network: "Libera.Chat",   // case-insensitive match on network name, uuid, or host
  channel: "#thelounge",    // case-insensitive match on channel or target
  nick: "alice",            // case-insensitive match on sender nick
  contains: "hello",        // case-insensitive substring match on text/raw
  regex: "^!ping\\b",       // bounded (<=256 chars), ReDoS-checked regular expression
  regexFlags: "i"           // allowed flags: i, m, u
}, (event) => { ... });
```

---

## 6. Script API Reference (`lounge`)

Every script receives a frozen global `lounge` object:

- **Metadata**: `lounge.meta` (`{ scriptId, scriptName, permissions }`)
- **Events**:
  - `lounge.on(eventType, callback)` or `lounge.on(eventType, filter, callback)` -> returns `listenerId`
  - `lounge.off(listenerId)`
- **IRC Actions**:
  - `lounge.irc.say(network, target, message)` _(requires `irc:send`)_
  - `lounge.irc.action(network, target, message)` _(requires `irc:send`)_
  - `lounge.irc.notice(network, target, message)` _(requires `irc:send`)_
  - `lounge.irc.command(network, target, commandLine)` _(requires `irc:command`)_
  - `lounge.irc.raw(network, rawLine)` _(requires `irc:raw`)_
  - `lounge.irc.getNetworks()` -> read-only snapshot `[{ uuid, name, host, nick, connected, channels: [{ id, name, type }] }]`
- **Persistent Variables** _(requires `storage`)_:
  - `lounge.vars.get(key)`
  - `lounge.vars.set(key, value)`
  - `lounge.vars.delete(key)`
  - `lounge.vars.keys()`
- **Timers** _(requires `timers`)_:
  - `lounge.timers.setTimeout(name, delayMs, callback)` (or `(delayMs, callback)`) -> returns `timerId`
  - `lounge.timers.setInterval(name, intervalMs, callback)` (or `(intervalMs, callback)`) -> returns `timerId`
  - `lounge.timers.clear(timerIdOrName)`
  - `lounge.timers.list()`
- **Inter-Script IPC Bus** _(requires `scripts:ipc`)_:
  - `lounge.bus.on(topic, callback)` -> returns `subscriptionId`
  - `lounge.bus.off(subscriptionId)`
  - `lounge.bus.emit(topic, payload)`
- **Declarative Dialogs & Notifications** _(requires `ui:dialogs`, zero raw HTML)_:
  - `lounge.ui.openDialog({ title, mode?: "modal" | "panel", width?: "sm" | "md" | "lg", controls })` -> returns `dialogId`
  - `lounge.ui.updateDialog(dialogId, patch)`
  - `lounge.ui.closeDialog(dialogId)`
  - `lounge.ui.notify({ title, body, level?: "info" | "success" | "warn" | "error", timeoutMs? })`
- **Logging**:
  - `lounge.log.debug(...args)`, `info(...args)`, `warn(...args)`, `error(...args)`

---

## 7. Existing Plugin & Customization Compatibility

- All existing `server/plugins/inputs/*` built-in commands retain precedence.
- All installed Node.js packages under `packages/*` (including `irc-now-playing`) retain full `PublicClient` and command registration precedence.
- Declarative `customAliases`, `contextVariables`, and `customContextMenus` continue working without modification.
- Scripting hooks are strictly additive and isolated behind `try/catch` boundaries so scripting errors can never disrupt core IRC message delivery.

## SSRF-Protected Outbound HTTPS (`net:http`)

- Scripts requesting `net:http` (high-risk, disabled by default) may call `lounge.http.request`, `lounge.http.get`, and `lounge.http.post`.
- Strict SSRF validation (`server/plugins/scripting/httpClient.ts`):
  - Only `https://` URLs without embedded credentials are permitted.
  - Hostnames are resolved via `dns.promises.lookup({all: true})` and rejected if **any** resolved IP falls in loopback, RFC1918 private, CGNAT (`100.64.0.0/10`), link-local / cloud metadata (`169.254.0.0/16`), multicast, unspecified, IPv6 ULA (`fc00::/7`), IPv6 link-local (`fe80::/10`), or IPv4-mapped IPv6 (`::ffff:*`) ranges.
  - Automatic redirects are disabled (`redirect: "manual"`) so redirect targets cannot bypass IP validation.
  - Bounded request body (32 KiB), response body (64 KiB), timeout (5 s default / 10 s cap), and per-script rate limit (10 requests/min).
  - Non-blocking delivery: `lounge.http.*` returns a `requestId` synchronously and dispatches `HTTP_RESPONSE` exclusively back to the owning script.

## mIRC & HexChat Compatibility

See `docs/mirc-hexchat-compatibility.md` for supported `.mrc` / `.ini` alias, popup, and remote event translation rules and HexChat API equivalents.
