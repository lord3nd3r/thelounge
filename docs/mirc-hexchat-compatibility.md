# mIRC & HexChat Scripting Compatibility Guide

The Lounge provides a built-in, safe translation layer (`shared/scripting/mircTranslator.ts`) and `.mrc` / `.ini` importer in the Script Editor (**Scripts -> Import .js / .json / .mrc** or **Paste .mrc**) so you can migrate common mIRC aliases, popups, and remote event scripts into The Lounge's isolated QuickJS runtime and declarative settings.

> **Security note**: All imported/translated scripts start **disabled** with **zero permissions** until you review the generated code, check any warnings, and explicitly grant least-privilege permissions.

---

## 1. Supported mIRC Constructs

### Aliases

| mIRC Syntax                                     | Translated Lounge Format                               |
| ----------------------------------------------- | ------------------------------------------------------ |
| `alias greet /say Hello $1!`                    | `"greet": "/say Hello $1!"` in `customAliases`         |
| `alias multi { /me waves \| /say Hi $1- }`      | `"multi": { "commands": ["/me waves", "/say Hi $*"] }` |
| `[aliases]` INI entries (`n0=np /me plays $1-`) | `"np": "/me plays $*"`                                 |

### Identifier Mapping (Aliases & Popups)

| mIRC Identifier       | Lounge Equivalent |
| --------------------- | ----------------- |
| `$1` .. `$9`          | `$1` .. `$9`      |
| `$1-`                 | `$*`              |
| `$$1`, `$nick`        | `{{nick}}`        |
| `$chan`, `#`          | `{{channel}}`     |
| `$network`, `$server` | `{{network}}`     |
| `$me`                 | `{{me}}`          |

### Popups (`menu`)

| mIRC Syntax                                 | Translated Lounge Format                                             |
| ------------------------------------------- | -------------------------------------------------------------------- |
| `menu nicklist,query,channel { ... }`       | `CustomContextMenuEntry[]` entries per scope                         |
| `.Submenu` / `..Nested`                     | Nested `type: "submenu"` (up to 3 levels)                            |
| `-`                                         | `{ "type": "separator" }`                                            |
| `Whois:/whois $$1`                          | `{ "type": "item", "label": "Whois", "command": "/whois {{nick}}" }` |
| `Op & Voice:/mode # +o $1 \| /mode # +v $1` | `commands: ["/mode {{channel}} +o $1", "/mode {{channel}} +v $1"]`   |

### Remote Events (`on *:EVENT:match:target:{ ... }`)

Supported events: `TEXT`, `ACTION`, `NOTICE`, `JOIN`, `PART`, `QUIT`, `KICK`, `NICK`, `INPUT`, `CONNECT`, `DISCONNECT`, `TOPIC`, `INVITE`.

Supported body commands:

- `msg <target> <text>` -> `lounge.irc.say(ev.network, ...)` (`irc:send`)
- `notice <target> <text>` -> `lounge.irc.notice(ev.network, ...)` (`irc:send`)
- `me <text>` / `describe <target> <text>` -> `lounge.irc.action(ev.network, ...)` (`irc:send`)
- `kick`, `ban`, `mode`, `join`, `part`, `topic`, `nick`, `invite`, `whois` -> `lounge.irc.command(...)` (`irc:command`)
- `set %var val`, `inc %var`, `dec %var`, `unset %var` -> `lounge.vars.set/get/delete(...)` (`storage`)
- `timer[name] <reps> <delaySec> <cmd>` -> `lounge.timers.setTimeout` / `setInterval` (`timers`)
- `echo ...` -> `lounge.log.info(...)`
- Simple single-line `if (cond) cmd` -> JavaScript `if (...) { ... }`

### Unsupported mIRC Features (Explicitly Warned & Skipped)

For multi-user server security and portability, the following mIRC features are **not** supported and produce transparent warnings during import:

- Native DLLs, COM, DDE, and OS process execution (`/dll`, `/comopen`, `/dde`, `/run`)
- Direct filesystem / INI / hash-table I/O (`/write`, `/writeini`, `$read`, `/hmake`, `/hsave`)
- Raw TCP sockets (`/sockopen`, `/sockwrite`, `/sockread`) — use SSRF-safe `lounge.http` (`net:http`) for HTTPS webhooks instead
- Imperative mIRC dialogs (`/dialog`, `/did`) — use declarative `lounge.ui.openDialog(...)` (`ui:dialogs`) instead
- Custom desktop windows & sound effects (`/window`, `/aline`, `/splay`, `/flash`, `/beep`)

---

## 2. HexChat Scripting Equivalents

HexChat scripts (Python / Lua / C) map cleanly to The Lounge's isolated JavaScript `lounge` API:

| HexChat API                                            | The Lounge Equivalent                                                             | Required Permission        |
| ------------------------------------------------------ | --------------------------------------------------------------------------------- | -------------------------- |
| `hexchat.hook_print("Channel Message", cb)`            | `lounge.on("TEXT", (ev) => { ... })`                                              | _(none)_                   |
| `hexchat.hook_print("Channel Action", cb)`             | `lounge.on("ACTION", (ev) => { ... })`                                            | _(none)_                   |
| `hexchat.hook_print("Join", cb)`                       | `lounge.on("JOIN", (ev) => { ... })`                                              | _(none)_                   |
| `hexchat.hook_server("PRIVMSG", cb)`                   | `lounge.on("RAW", {contains: "PRIVMSG"}, (ev) => { ... })`                        | `events:raw`               |
| `hexchat.hook_command("foo", cb)`                      | Custom alias or `lounge.on("INPUT", {regex: "^/foo\\b"}, ...)`                    | _(none)_                   |
| `hexchat.hook_timer(ms, cb)`                           | `lounge.timers.setInterval("name", ms, cb)`                                       | `timers`                   |
| `hexchat.command("SAY hi")`                            | `lounge.irc.say(ev.network, ev.channel, "hi")` or `lounge.irc.command(...)`       | `irc:send` / `irc:command` |
| `hexchat.prnt("info")`                                 | `lounge.log.info("info")` or `lounge.ui.notify({title, body})`                    | _(none)_ / `ui:dialogs`    |
| `hexchat.get_info("channel")` / `"nick"` / `"network"` | `ev.channel`, `ev.selfNick`, `ev.network`                                         | _(none)_                   |
| `hexchat.set_pluginpref` / `get_pluginpref`            | `lounge.vars.set(k, v)` / `lounge.vars.get(k)`                                    | `storage`                  |
| Custom HexChat menu items                              | `customContextMenus` (Popups tab) with `scriptAction` -> `lounge.on("MENU", ...)` | _(none)_                   |
| Custom HexChat userlist/toolbar buttons                | `customToolbarButtons` (Shortcuts & QoL tab)                                      | _(none)_                   |
