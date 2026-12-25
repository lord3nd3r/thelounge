import {ScriptPermission} from "../types/scripting";

export type MircTranslatedPopup = {
	scope: "nicklist" | "query" | "channel" | "user" | "chat";
	type: "item" | "separator" | "submenu";
	label?: string;
	command?: string;
	commands?: string[];
	items?: MircTranslatedPopup[];
};

export type MircTranslatedAliasEntry =
	| string
	| {
			command?: string;
			commands?: string[];
	  };

export type MircTranslationResult = {
	name: string;
	aliases: Record<string, MircTranslatedAliasEntry>;
	popups: MircTranslatedPopup[];
	scriptCode: string;
	suggestedPermissions: ScriptPermission[];
	warnings: string[];
	stats: {
		aliasCount: number;
		popupCount: number;
		remoteEventCount: number;
	};
};

const SUPPORTED_MIRC_EVENTS: Record<string, string> = {
	TEXT: "TEXT",
	ACTION: "ACTION",
	NOTICE: "NOTICE",
	JOIN: "JOIN",
	PART: "PART",
	QUIT: "QUIT",
	KICK: "KICK",
	NICK: "NICK",
	INPUT: "INPUT",
	CONNECT: "CONNECT",
	DISCONNECT: "DISCONNECT",
	TOPIC: "TOPIC",
	INVITE: "INVITE",
};

const UNSUPPORTED_COMMAND_PATTERN =
	/^\/?(dll|comopen|comcall|comclose|sockopen|sockwrite|sockread|run|dde|write|writeini|remini|bwrite|bread|hmake|hadd|hsave|hload|dialog|did|window|aline|dline|splay|flash|beep|exit)\b/i;

function normalizeMircCommandTemplate(raw: string, warnings: string[]): string {
	let cmd = raw.trim();

	if (!cmd) {
		return "";
	}

	if (!cmd.startsWith("/")) {
		cmd = "/" + cmd;
	}

	if (/\$\d+-/.test(cmd)) {
		const higherSlice = /\$[2-9]-/.exec(cmd);

		if (higherSlice) {
			warnings.push(
				"Alias/popup uses positional slice (" + higherSlice[0] + "): approximated as $*."
			);
		}

		cmd = cmd.replace(/\$\d+-/g, "$*");
	}

	cmd = cmd
		.replace(/\$\$?1\b/g, (m) => (m === "$$1" ? "{{nick}}" : "$1"))
		.replace(/\$nick\b/gi, "{{nick}}")
		.replace(/\$chan\b/gi, "{{channel}}")
		.replace(/\$network\b/gi, "{{network}}")
		.replace(/\$server\b/gi, "{{network}}")
		.replace(/\$me\b/gi, "{{me}}");

	cmd = cmd.replace(/(^|\s)#(?=\s|$)/g, "$1{{channel}}");

	return cmd.trim();
}

function splitMircCommands(raw: string): string[] {
	const parts: string[] = [];
	let current = "";
	let inQuotes = false;

	for (let i = 0; i < raw.length; i++) {
		const ch = raw[i];

		if (ch === '"' && raw[i - 1] !== "\\") {
			inQuotes = !inQuotes;
			current += ch;
		} else if (ch === "|" && !inQuotes) {
			if (current.trim()) {
				parts.push(current.trim());
			}

			current = "";
		} else {
			current += ch;
		}
	}

	if (current.trim()) {
		parts.push(current.trim());
	}

	return parts;
}

function mapMircExprToJs(expr: string, permissions: Set<ScriptPermission>): string {
	let out = expr.trim();

	if (/%[a-zA-Z0-9_.-]+/.test(out)) {
		permissions.add("storage");
		out = out.replace(
			/%([a-zA-Z0-9_.-]+)/g,
			(_m, v: string) => "lounge.vars.get(" + JSON.stringify(v) + ")"
		);
	}

	out = out
		.replace(/\$nick\b/gi, "ev.nick")
		.replace(/\$chan\b/gi, "ev.channel")
		.replace(/\$network\b/gi, "ev.network")
		.replace(/\$me\b/gi, "ev.selfNick")
		.replace(/\$1-\b/g, "ev.text")
		.replace(/\$1\b/g, "(ev.text || '').split(/\\s+/)[0]")
		.replace(/\$2\b/g, "(ev.text || '').split(/\\s+/)[1]")
		.replace(/\$3\b/g, "(ev.text || '').split(/\\s+/)[2]")
		.replace(/(^|[^=!<>])==(?!=)/g, "$1===");

	return out;
}

function mapMircTextToJsExpr(raw: string, permissions: Set<ScriptPermission>): string {
	const trimmed = raw.trim();

	if (!trimmed) {
		return '""';
	}

	const tokens: string[] = [];
	const pattern = /(\$nick|\$chan|\$network|\$me|\$1-|\$[1-9]|%[a-zA-Z0-9_.-]+)/gi;
	let lastIndex = 0;
	let match: RegExpExecArray | null;

	while ((match = pattern.exec(trimmed)) !== null) {
		if (match.index > lastIndex) {
			tokens.push(JSON.stringify(trimmed.slice(lastIndex, match.index)));
		}

		const tok = match[1];
		const lower = tok.toLowerCase();

		if (lower === "$nick") {
			tokens.push("(ev.nick || '')");
		} else if (lower === "$chan") {
			tokens.push("(ev.channel || '')");
		} else if (lower === "$network") {
			tokens.push("(ev.network || '')");
		} else if (lower === "$me") {
			tokens.push("(ev.selfNick || '')");
		} else if (lower === "$1-") {
			tokens.push("(ev.text || '')");
		} else if (/^\$[1-9]$/.test(lower)) {
			const idx = Number(lower.slice(1)) - 1;
			tokens.push("((ev.text || '').split(/\\s+/)[" + String(idx) + "] || '')");
		} else if (tok.startsWith("%")) {
			permissions.add("storage");
			tokens.push("String(lounge.vars.get(" + JSON.stringify(tok.slice(1)) + ") ?? '')");
		}

		lastIndex = pattern.lastIndex;
	}

	if (lastIndex < trimmed.length) {
		tokens.push(JSON.stringify(trimmed.slice(lastIndex)));
	}

	return tokens.length > 0 ? tokens.join(" + ") : '""';
}

function mapTargetToJs(target: string, permissions: Set<ScriptPermission>): string {
	const t = target.trim();

	if (t === "#" || t.toLowerCase() === "$chan") {
		return "ev.channel";
	}

	if (t.toLowerCase() === "$nick") {
		return "ev.nick";
	}

	return mapMircTextToJsExpr(t, permissions);
}

function translateMircStatement(
	rawLine: string,
	permissions: Set<ScriptPermission>,
	warnings: string[],
	indent = "\t"
): string[] {
	const line = rawLine.trim();

	if (!line || line.startsWith(";")) {
		return [];
	}

	const ifMatch = /^if\s*\(([^)]+)\)\s+(.+)$/i.exec(line);

	if (ifMatch) {
		const cond = mapMircExprToJs(ifMatch[1], permissions);
		const body = translateMircStatement(ifMatch[2], permissions, warnings, indent + "\t");

		if (body.length > 0) {
			return [indent + "if (" + cond + ") {", ...body, indent + "}"];
		}

		return [];
	}

	const subCommands = splitMircCommands(line);

	if (subCommands.length > 1) {
		return subCommands.flatMap((c) => translateMircStatement(c, permissions, warnings, indent));
	}

	const cleaned = line.startsWith("/") ? line.slice(1).trim() : line;

	if (UNSUPPORTED_COMMAND_PATTERN.test(cleaned)) {
		warnings.push('Unsupported mIRC command skipped: "' + line.slice(0, 80) + '"');
		return [indent + "// Unsupported mIRC command: " + line];
	}

	const msgMatch = /^msg\s+(\S+)\s+(.+)$/i.exec(cleaned);

	if (msgMatch) {
		permissions.add("irc:send");
		const target = mapTargetToJs(msgMatch[1], permissions);
		const text = mapMircTextToJsExpr(msgMatch[2], permissions);
		return [indent + "lounge.irc.say(ev.network, " + target + ", " + text + ");"];
	}

	const noticeMatch = /^notice\s+(\S+)\s+(.+)$/i.exec(cleaned);

	if (noticeMatch) {
		permissions.add("irc:send");
		const target = mapTargetToJs(noticeMatch[1], permissions);
		const text = mapMircTextToJsExpr(noticeMatch[2], permissions);
		return [indent + "lounge.irc.notice(ev.network, " + target + ", " + text + ");"];
	}

	const describeMatch = /^describe\s+(\S+)\s+(.+)$/i.exec(cleaned);

	if (describeMatch) {
		permissions.add("irc:send");
		const target = mapTargetToJs(describeMatch[1], permissions);
		const text = mapMircTextToJsExpr(describeMatch[2], permissions);
		return [indent + "lounge.irc.action(ev.network, " + target + ", " + text + ");"];
	}

	const meMatch = /^me\s+(.+)$/i.exec(cleaned);

	if (meMatch) {
		permissions.add("irc:send");
		const text = mapMircTextToJsExpr(meMatch[1], permissions);
		return [indent + "lounge.irc.action(ev.network, ev.channel, " + text + ");"];
	}

	const echoMatch = /^echo\s+(?:-[a-z0-9]+\s+)?(.+)$/i.exec(cleaned);

	if (echoMatch) {
		const text = mapMircTextToJsExpr(echoMatch[1], permissions);
		return [indent + "lounge.log.info(" + text + ");"];
	}

	const setMatch = /^set\s+(?:-[a-z]+\s+)?%([a-zA-Z0-9_.-]+)\s+(.+)$/i.exec(cleaned);

	if (setMatch) {
		permissions.add("storage");
		const varName = JSON.stringify(setMatch[1]);
		const valExpr = mapMircTextToJsExpr(setMatch[2], permissions);
		return [indent + "lounge.vars.set(" + varName + ", " + valExpr + ");"];
	}

	const incMatch = /^inc\s+%([a-zA-Z0-9_.-]+)(?:\s+(\d+))?$/i.exec(cleaned);

	if (incMatch) {
		permissions.add("storage");
		const varName = JSON.stringify(incMatch[1]);
		const step = Number(incMatch[2] || 1);
		return [
			indent +
				"lounge.vars.set(" +
				varName +
				", Number(lounge.vars.get(" +
				varName +
				") || 0) + " +
				String(step) +
				");",
		];
	}

	const decMatch = /^dec\s+%([a-zA-Z0-9_.-]+)(?:\s+(\d+))?$/i.exec(cleaned);

	if (decMatch) {
		permissions.add("storage");
		const varName = JSON.stringify(decMatch[1]);
		const step = Number(decMatch[2] || 1);
		return [
			indent +
				"lounge.vars.set(" +
				varName +
				", Number(lounge.vars.get(" +
				varName +
				") || 0) - " +
				String(step) +
				");",
		];
	}

	const unsetMatch = /^unset\s+%([a-zA-Z0-9_.-]+)$/i.exec(cleaned);

	if (unsetMatch) {
		permissions.add("storage");
		return [indent + "lounge.vars.delete(" + JSON.stringify(unsetMatch[1]) + ");"];
	}

	const timerMatch = /^timer([a-zA-Z0-9_.-]*)\s+(\d+)\s+(\d+)\s+(.+)$/i.exec(cleaned);

	if (timerMatch) {
		permissions.add("timers");
		const timerName = JSON.stringify(timerMatch[1] || "mirc-timer");
		const reps = Number(timerMatch[2]);
		const delayMs = Math.max(1000, Number(timerMatch[3]) * 1000);
		const inner = translateMircStatement(timerMatch[4], permissions, warnings, indent + "\t");
		const method = reps === 0 ? "setInterval" : "setTimeout";

		if (reps > 1) {
			warnings.push(
				"mIRC timer with repeat count " + String(reps) + " translated to single setTimeout."
			);
		}

		return [
			indent +
				"lounge.timers." +
				method +
				"(" +
				timerName +
				", " +
				String(delayMs) +
				", () => {",
			...inner,
			indent + "});",
		];
	}

	const ircCmdMatch = /^(kick|ban|mode|join|part|topic|nick|invite|whois|raw|quote)\b(.*)$/i.exec(
		cleaned
	);

	if (ircCmdMatch) {
		permissions.add("irc:command");
		const cmdExpr = mapMircTextToJsExpr("/" + cleaned, permissions);
		return [indent + "lounge.irc.command(ev.network, ev.channel, " + cmdExpr + ");"];
	}

	permissions.add("irc:command");
	warnings.push(
		'Generic mIRC command translated via lounge.irc.command: "' + line.slice(0, 80) + '"'
	);
	const fallbackExpr = mapMircTextToJsExpr("/" + cleaned, permissions);
	return [indent + "lounge.irc.command(ev.network, ev.channel, " + fallbackExpr + ");"];
}

function buildFilterObject(
	eventType: string,
	matchPattern: string,
	target: string,
	warnings: string[]
): Record<string, string> {
	const filter: Record<string, string> = {};

	if (target && target !== "*" && target !== "#") {
		if (target === "?") {
			warnings.push(
				'mIRC target "?" (private query) on ' +
					eventType +
					": add a channel/nick check in the handler if needed."
			);
		} else {
			filter.channel = target;
		}
	}

	if (matchPattern && matchPattern !== "*") {
		const stripped = matchPattern.replace(/^\*+|\*+$/g, "");

		if (stripped && !/[*?]/.test(stripped)) {
			filter.contains = stripped;
		} else {
			const escaped = matchPattern
				.replace(/[.+^$()|[\]\\]/g, "\\$&")
				.replace(/\*/g, ".*")
				.replace(/\?/g, ".");
			filter.regex = "^" + escaped + "$";
			filter.regexFlags = "i";
		}
	}

	return filter;
}

function mapMenuScope(rawScope: string, warnings: string[]): MircTranslatedPopup["scope"] | null {
	const s = rawScope.trim().toLowerCase();

	if (s === "nicklist") {
		return "nicklist";
	}

	if (s === "query") {
		return "query";
	}

	if (s === "channel") {
		return "channel";
	}

	if (s === "status" || s === "chat") {
		return "chat";
	}

	if (s === "user") {
		return "user";
	}

	warnings.push('Unsupported mIRC menu scope "' + rawScope + '" mapped to "chat".');
	return "chat";
}

function parsePopupBlock(
	scopes: MircTranslatedPopup["scope"][],
	blockLines: string[],
	warnings: string[]
): MircTranslatedPopup[] {
	const result: MircTranslatedPopup[] = [];

	for (const scope of scopes) {
		const root: MircTranslatedPopup[] = [];
		const stack: MircTranslatedPopup[][] = [root];

		for (const raw of blockLines) {
			const trimmed = raw.trim();

			if (!trimmed || trimmed.startsWith(";")) {
				continue;
			}

			const dotMatch = /^(\.+)(.*)$/.exec(trimmed);
			const depth = dotMatch ? Math.min(dotMatch[1].length, 3) : 0;
			const content = (dotMatch ? dotMatch[2] : trimmed).trim();

			while (stack.length > depth + 1) {
				stack.pop();
			}

			const targetList = stack[stack.length - 1];

			if (content === "-") {
				targetList.push({scope, type: "separator"});
				continue;
			}

			const colonIdx = content.indexOf(":");

			if (colonIdx < 0) {
				const submenu: MircTranslatedPopup = {
					scope,
					type: "submenu",
					label: content,
					items: [],
				};
				targetList.push(submenu);

				if (submenu.items && stack.length <= 3) {
					stack.push(submenu.items);
				}

				continue;
			}

			const label = content.slice(0, colonIdx).trim();
			const rawCmd = content.slice(colonIdx + 1).trim();

			if (!rawCmd) {
				const submenu: MircTranslatedPopup = {
					scope,
					type: "submenu",
					label,
					items: [],
				};
				targetList.push(submenu);

				if (submenu.items && stack.length <= 3) {
					stack.push(submenu.items);
				}

				continue;
			}

			const split = splitMircCommands(rawCmd)
				.map((c) => normalizeMircCommandTemplate(c, warnings))
				.filter(Boolean);

			if (split.length === 1) {
				targetList.push({scope, type: "item", label, command: split[0]});
			} else if (split.length > 1) {
				targetList.push({scope, type: "item", label, commands: split});
			}
		}

		result.push(...root);
	}

	return result;
}

function collectBracedBlock(lines: string[], startIdx: number): {body: string[]; endIdx: number} {
	const body: string[] = [];
	let depth = 0;
	let started = false;

	for (let i = startIdx; i < lines.length; i++) {
		const line = lines[i];

		for (const ch of line) {
			if (ch === "{") {
				depth++;
				started = true;
			} else if (ch === "}") {
				depth--;
			}
		}

		if (i > startIdx) {
			const stripped = line.replace(/^\s*\{|\}\s*$/g, "").trim();

			if (stripped) {
				body.push(stripped);
			}
		}

		if (started && depth <= 0) {
			return {body, endIdx: i};
		}
	}

	return {body, endIdx: lines.length - 1};
}

export function translateMircScript(
	source: string,
	scriptName = "Imported mIRC Script"
): MircTranslationResult {
	const normalizedSource = source.replace(/\r\n/g, "\n");
	const rawLines = normalizedSource.split("\n");
	const aliases: Record<string, MircTranslatedAliasEntry> = {};
	const popups: MircTranslatedPopup[] = [];
	const scriptBlocks: string[] = [];
	const permissions = new Set<ScriptPermission>();
	const warnings: string[] = [];
	let section: "none" | "aliases" | "script" = "none";
	let remoteEventCount = 0;

	const lines = rawLines.map((line) => {
		const secMatch = /^\[(aliases|script|popups)\]\s*$/i.exec(line.trim());

		if (secMatch) {
			return line.trim();
		}

		return line.replace(/^n\d+=/i, "");
	});

	for (let i = 0; i < lines.length; i++) {
		const trimmed = lines[i].trim();

		if (!trimmed || trimmed.startsWith(";")) {
			continue;
		}

		if (/^\[aliases\]$/i.test(trimmed)) {
			section = "aliases";
			continue;
		}

		if (/^\[script\]$/i.test(trimmed)) {
			section = "script";
			continue;
		}

		const menuMatch = /^menu\s+([a-z0-9_,* -]+)\s*\{(.*)$/i.exec(trimmed);

		if (menuMatch) {
			const scopeList = menuMatch[1]
				.split(",")
				.map((s) => mapMenuScope(s, warnings))
				.filter((s): s is MircTranslatedPopup["scope"] => Boolean(s));

			const block = collectBracedBlock(lines, i);
			const inlineTail = menuMatch[2].replace(/\}\s*$/, "").trim();
			const bodyLines = inlineTail ? [inlineTail, ...block.body] : block.body;
			popups.push(...parsePopupBlock(scopeList, bodyLines, warnings));
			i = block.endIdx;
			continue;
		}

		const onMatch5 = /^on\s+[^:]+:(TEXT|ACTION|NOTICE|INPUT):([^:]*):([^:]+):(.*)$/i.exec(
			trimmed
		);
		const onMatch4 = !onMatch5 ? /^on\s+[^:]+:([A-Z]+):([^:]*):(.*)$/i.exec(trimmed) : null;
		const onMatch = onMatch5 || onMatch4;

		if (onMatch) {
			const rawEvent = onMatch[1].toUpperCase();
			const mappedEvent = SUPPORTED_MIRC_EVENTS[rawEvent];
			const matchPattern = onMatch5 ? onMatch5[2].trim() : "*";
			const target = onMatch5 ? onMatch5[3].trim() : onMatch4![2].trim();
			const rest = onMatch5 ? onMatch5[4].trim() : onMatch4![3].trim();

			if (!mappedEvent) {
				warnings.push('Unsupported mIRC event "on *:' + rawEvent + '" was skipped.');

				if (rest.includes("{") && !rest.includes("}")) {
					const block = collectBracedBlock(lines, i);
					i = block.endIdx;
				}

				continue;
			}

			let bodyLines: string[] = [];

			if (rest.startsWith("{")) {
				const inlineInner = rest
					.slice(1)
					.replace(/\}\s*$/, "")
					.trim();

				if (rest.includes("}")) {
					bodyLines = inlineInner ? [inlineInner] : [];
				} else {
					const block = collectBracedBlock(lines, i);
					bodyLines = inlineInner ? [inlineInner, ...block.body] : block.body;
					i = block.endIdx;
				}
			} else if (rest) {
				bodyLines = [rest];
			}

			const filter = buildFilterObject(mappedEvent, matchPattern, target, warnings);
			const jsBody = bodyLines.flatMap((l) =>
				translateMircStatement(l, permissions, warnings, "\t")
			);
			const filterArg = Object.keys(filter).length > 0 ? ", " + JSON.stringify(filter) : "";

			scriptBlocks.push(
				"lounge.on(" +
					JSON.stringify(mappedEvent) +
					filterArg +
					", (ev) => {\n" +
					jsBody.join("\n") +
					"\n});"
			);
			remoteEventCount++;
			continue;
		}

		const aliasMatch = /^alias\s+(?:-l\s+)?([a-zA-Z0-9_-]+)\s+(.+)$/i.exec(trimmed);

		if (aliasMatch) {
			const aliasName = aliasMatch[1].toLowerCase();
			const rest = aliasMatch[2].trim();
			let cmdLines: string[] = [];

			if (rest.startsWith("{")) {
				const inlineInner = rest
					.slice(1)
					.replace(/\}\s*$/, "")
					.trim();

				if (rest.includes("}")) {
					cmdLines = inlineInner ? [inlineInner] : [];
				} else {
					const block = collectBracedBlock(lines, i);
					cmdLines = inlineInner ? [inlineInner, ...block.body] : block.body;
					i = block.endIdx;
				}
			} else {
				cmdLines = [rest];
			}

			const cmds = cmdLines
				.flatMap((l) => splitMircCommands(l))
				.map((c) => normalizeMircCommandTemplate(c, warnings))
				.filter(Boolean);

			if (cmds.length === 1) {
				aliases[aliasName] = cmds[0];
			} else if (cmds.length > 1) {
				aliases[aliasName] = {commands: cmds};
			}

			continue;
		}

		if (section === "aliases") {
			const bareAlias = /^\/?([a-zA-Z0-9_-]+)\s+(.+)$/.exec(trimmed);

			if (bareAlias) {
				const aliasName = bareAlias[1].toLowerCase();
				const cmds = splitMircCommands(bareAlias[2])
					.map((c) => normalizeMircCommandTemplate(c, warnings))
					.filter(Boolean);

				if (cmds.length === 1) {
					aliases[aliasName] = cmds[0];
				} else if (cmds.length > 1) {
					aliases[aliasName] = {commands: cmds};
				}

				continue;
			}
		}

		if (/^(ctcp|raw|dialog|on\s)/i.test(trimmed)) {
			warnings.push('Unsupported mIRC construct skipped: "' + trimmed.slice(0, 80) + '"');
		}
	}

	const headerLines = [
		"// Translated from mIRC script: " + scriptName,
		"// Review generated code and permissions carefully before enabling.",
	];

	const scriptCode =
		scriptBlocks.length > 0 ? [...headerLines, "", ...scriptBlocks, ""].join("\n") : "";

	return {
		name: scriptName,
		aliases,
		popups,
		scriptCode,
		suggestedPermissions: Array.from(permissions),
		warnings,
		stats: {
			aliasCount: Object.keys(aliases).length,
			popupCount: popups.length,
			remoteEventCount,
		},
	};
}
