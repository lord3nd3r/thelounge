import socket from "../socket";
import {sanitizeMenuIcon} from "./contextMenu";
import type {ClientChan, ClientNetwork} from "../types";

export const MAX_TOOLBAR_BUTTONS = 12;
export const MAX_KEYBINDINGS = 30;
export const MAX_HIGHLIGHT_RULES = 50;
export const MAX_QOL_COMMANDS = 10;
export const MAX_HIGHLIGHT_REGEX_LENGTH = 200;

// Reject common catastrophic backtracking (ReDoS) patterns
const UNSAFE_REGEX_PATTERN = /\([^)]*[+*][^)]*\)[+*?{]/;

export type CustomQolWhen = {
	network?: string;
	channel?: string;
};

export type CustomQolAction = {
	command?: string;
	commands?: string[];
	scriptId?: string;
	scriptAction?: string;
};

export type CustomToolbarButton = CustomQolAction & {
	id: string;
	label: string;
	icon?: string;
	tooltip?: string;
	when?: CustomQolWhen;
};

export type CustomKeybinding = CustomQolAction & {
	id: string;
	combo: string;
	label?: string;
	when?: CustomQolWhen;
};

export type CustomHighlightRule = {
	id: string;
	name: string;
	pattern: string;
	isRegex?: boolean;
	caseSensitive?: boolean;
	network?: string;
	channel?: string;
	nick?: string;
	highlight?: boolean;
	notify?: boolean;
	enabled?: boolean;
};

export type CustomHighlightEvaluation = {
	matched: boolean;
	highlight: boolean;
	notify: boolean;
	ruleName?: string;
};

function matchesGlob(pattern: string | undefined, value: string | undefined): boolean {
	if (!pattern || !pattern.trim()) {
		return true;
	}

	if (!value) {
		return false;
	}

	const escaped = pattern
		.trim()
		.replace(/[.+^$()|[\]\\]/g, "\\$&")
		.replace(/\*/g, ".*")
		.replace(/\?/g, ".");

	try {
		return new RegExp("^" + escaped + "$", "i").test(value);
	} catch {
		return false;
	}
}

export function isSafeClientRegex(pattern: string): boolean {
	if (typeof pattern !== "string" || !pattern || pattern.length > MAX_HIGHLIGHT_REGEX_LENGTH) {
		return false;
	}

	if (UNSAFE_REGEX_PATTERN.test(pattern)) {
		return false;
	}

	try {
		new RegExp(pattern);
		return true;
	} catch {
		return false;
	}
}

export function matchesQolWhen(
	when: CustomQolWhen | undefined,
	networkName: string | undefined,
	channelName: string | undefined
): boolean {
	if (!when) {
		return true;
	}

	if (when.network && !matchesGlob(when.network, networkName)) {
		return false;
	}

	if (when.channel && !matchesGlob(when.channel, channelName)) {
		return false;
	}

	return true;
}

function sanitizeWhen(raw: unknown): CustomQolWhen | undefined {
	if (!raw || typeof raw !== "object") {
		return undefined;
	}

	const obj = raw as Record<string, unknown>;
	const network = typeof obj.network === "string" ? obj.network.trim().slice(0, 128) : undefined;
	const channel = typeof obj.channel === "string" ? obj.channel.trim().slice(0, 128) : undefined;

	if (!network && !channel) {
		return undefined;
	}

	return {network, channel};
}

function sanitizeAction(obj: Record<string, unknown>): CustomQolAction {
	const command = typeof obj.command === "string" ? obj.command.trim().slice(0, 512) : undefined;
	const commands = Array.isArray(obj.commands)
		? obj.commands
				.filter((c): c is string => typeof c === "string" && c.trim().length > 0)
				.slice(0, MAX_QOL_COMMANDS)
				.map((c) => c.trim().slice(0, 512))
		: undefined;
	const scriptId =
		typeof obj.scriptId === "string" && obj.scriptId.trim()
			? obj.scriptId.trim().slice(0, 128)
			: undefined;
	const scriptAction =
		typeof obj.scriptAction === "string" && obj.scriptAction.trim()
			? obj.scriptAction.trim().slice(0, 128)
			: undefined;

	return {
		...(command ? {command} : {}),
		...(commands && commands.length > 0 ? {commands} : {}),
		...(scriptId ? {scriptId} : {}),
		...(scriptAction ? {scriptAction} : {}),
	};
}

export function parseCustomToolbarButtons(rawJson: string | undefined): CustomToolbarButton[] {
	if (!rawJson || !rawJson.trim()) {
		return [];
	}

	try {
		const parsed: unknown = JSON.parse(rawJson);

		if (!Array.isArray(parsed)) {
			return [];
		}

		const result: CustomToolbarButton[] = [];

		for (let i = 0; i < parsed.length && result.length < MAX_TOOLBAR_BUTTONS; i++) {
			const item = parsed[i];

			if (!item || typeof item !== "object") {
				continue;
			}

			const obj = item as Record<string, unknown>;
			const label = typeof obj.label === "string" ? obj.label.trim().slice(0, 40) : "";

			if (!label) {
				continue;
			}

			const action = sanitizeAction(obj);

			if (!action.command && !action.commands && !action.scriptAction) {
				continue;
			}

			result.push({
				id:
					typeof obj.id === "string" && obj.id.trim()
						? obj.id.trim().slice(0, 64)
						: "tb-" + String(i + 1),
				label,
				icon: sanitizeMenuIcon(obj.icon),
				tooltip:
					typeof obj.tooltip === "string" && obj.tooltip.trim()
						? obj.tooltip.trim().slice(0, 120)
						: undefined,
				when: sanitizeWhen(obj.when),
				...action,
			});
		}

		return result;
	} catch {
		return [];
	}
}

const MODIFIER_ORDER = ["Ctrl", "Alt", "Shift", "Meta"] as const;

export function normalizeKeyCombo(raw: string): string | null {
	if (typeof raw !== "string" || !raw.trim() || raw.length > 64) {
		return null;
	}

	const parts = raw
		.split("+")
		.map((p) => p.trim())
		.filter(Boolean);

	if (parts.length === 0) {
		return null;
	}

	const mods = new Set<string>();
	let key = "";

	for (const part of parts) {
		const lower = part.toLowerCase();

		if (lower === "ctrl" || lower === "control") {
			mods.add("Ctrl");
		} else if (lower === "alt" || lower === "option") {
			mods.add("Alt");
		} else if (lower === "shift") {
			mods.add("Shift");
		} else if (
			lower === "meta" ||
			lower === "cmd" ||
			lower === "command" ||
			lower === "super"
		) {
			mods.add("Meta");
		} else {
			key =
				part.length === 1
					? part.toUpperCase()
					: part[0].toUpperCase() + part.slice(1).toLowerCase();
		}
	}

	if (!key) {
		return null;
	}

	const isFunctionKey = /^F([1-9]|1[0-2])$/.test(key);
	const hasPrimaryModifier = mods.has("Ctrl") || mods.has("Alt") || mods.has("Meta");

	// Require Ctrl/Alt/Meta (or F1-F12) so ordinary typing is never hijacked
	if (!hasPrimaryModifier && !isFunctionKey) {
		return null;
	}

	const orderedMods = MODIFIER_ORDER.filter((m) => mods.has(m));
	return [...orderedMods, key].join("+");
}

export function eventToKeyCombo(e: {
	key: string;
	ctrlKey?: boolean;
	altKey?: boolean;
	shiftKey?: boolean;
	metaKey?: boolean;
}): string | null {
	if (!e.key || ["Control", "Alt", "Shift", "Meta"].includes(e.key)) {
		return null;
	}

	const parts: string[] = [];

	if (e.ctrlKey) {
		parts.push("Ctrl");
	}

	if (e.altKey) {
		parts.push("Alt");
	}

	if (e.shiftKey) {
		parts.push("Shift");
	}

	if (e.metaKey) {
		parts.push("Meta");
	}

	parts.push(e.key === " " ? "Space" : e.key);
	return normalizeKeyCombo(parts.join("+"));
}

export function parseCustomKeybindings(rawJson: string | undefined): CustomKeybinding[] {
	if (!rawJson || !rawJson.trim()) {
		return [];
	}

	try {
		const parsed: unknown = JSON.parse(rawJson);

		if (!Array.isArray(parsed)) {
			return [];
		}

		const result: CustomKeybinding[] = [];

		for (let i = 0; i < parsed.length && result.length < MAX_KEYBINDINGS; i++) {
			const item = parsed[i];

			if (!item || typeof item !== "object") {
				continue;
			}

			const obj = item as Record<string, unknown>;
			const combo = typeof obj.combo === "string" ? normalizeKeyCombo(obj.combo) : null;

			if (!combo) {
				continue;
			}

			const action = sanitizeAction(obj);

			if (!action.command && !action.commands && !action.scriptAction) {
				continue;
			}

			result.push({
				id:
					typeof obj.id === "string" && obj.id.trim()
						? obj.id.trim().slice(0, 64)
						: "kb-" + String(i + 1),
				combo,
				label:
					typeof obj.label === "string" && obj.label.trim()
						? obj.label.trim().slice(0, 80)
						: undefined,
				when: sanitizeWhen(obj.when),
				...action,
			});
		}

		return result;
	} catch {
		return [];
	}
}

export function parseCustomHighlightRules(rawJson: string | undefined): CustomHighlightRule[] {
	if (!rawJson || !rawJson.trim()) {
		return [];
	}

	try {
		const parsed: unknown = JSON.parse(rawJson);

		if (!Array.isArray(parsed)) {
			return [];
		}

		const result: CustomHighlightRule[] = [];

		for (let i = 0; i < parsed.length && result.length < MAX_HIGHLIGHT_RULES; i++) {
			const item = parsed[i];

			if (!item || typeof item !== "object") {
				continue;
			}

			const obj = item as Record<string, unknown>;
			const pattern = typeof obj.pattern === "string" ? obj.pattern.trim() : "";

			if (!pattern || pattern.length > MAX_HIGHLIGHT_REGEX_LENGTH) {
				continue;
			}

			const isRegex = Boolean(obj.isRegex);

			if (isRegex && !isSafeClientRegex(pattern)) {
				continue;
			}

			result.push({
				id:
					typeof obj.id === "string" && obj.id.trim()
						? obj.id.trim().slice(0, 64)
						: "hl-" + String(i + 1),
				name:
					typeof obj.name === "string" && obj.name.trim()
						? obj.name.trim().slice(0, 60)
						: pattern.slice(0, 40),
				pattern,
				isRegex,
				caseSensitive: Boolean(obj.caseSensitive),
				network:
					typeof obj.network === "string" && obj.network.trim()
						? obj.network.trim().slice(0, 128)
						: undefined,
				channel:
					typeof obj.channel === "string" && obj.channel.trim()
						? obj.channel.trim().slice(0, 128)
						: undefined,
				nick:
					typeof obj.nick === "string" && obj.nick.trim()
						? obj.nick.trim().slice(0, 128)
						: undefined,
				highlight: obj.highlight !== false,
				notify: Boolean(obj.notify),
				enabled: obj.enabled !== false,
			});
		}

		return result;
	} catch {
		return [];
	}
}

export function evaluateCustomHighlightRules(
	rawJson: string | undefined,
	ctx: {
		network?: string;
		channel?: string;
		nick?: string;
		text?: string;
	}
): CustomHighlightEvaluation {
	const rules = parseCustomHighlightRules(rawJson);

	if (rules.length === 0 || !ctx.text) {
		return {matched: false, highlight: false, notify: false};
	}

	let matched = false;
	let highlight = false;
	let notify = false;
	let ruleName: string | undefined;

	for (const rule of rules) {
		if (rule.enabled === false) {
			continue;
		}

		if (rule.network && !matchesGlob(rule.network, ctx.network)) {
			continue;
		}

		if (rule.channel && !matchesGlob(rule.channel, ctx.channel)) {
			continue;
		}

		if (rule.nick && !matchesGlob(rule.nick, ctx.nick)) {
			continue;
		}

		let hit = false;

		if (rule.isRegex) {
			try {
				const re = new RegExp(rule.pattern, rule.caseSensitive ? "" : "i");
				hit = re.test(ctx.text);
			} catch {
				hit = false;
			}
		} else if (rule.caseSensitive) {
			hit = ctx.text.includes(rule.pattern);
		} else {
			hit = ctx.text.toLowerCase().includes(rule.pattern.toLowerCase());
		}

		if (hit) {
			matched = true;

			if (!ruleName) {
				ruleName = rule.name;
			}

			if (rule.highlight !== false) {
				highlight = true;
			}

			if (rule.notify) {
				notify = true;
			}
		}
	}

	return {matched, highlight, notify, ruleName};
}

function interpolateQolTemplate(
	template: string,
	network: ClientNetwork | undefined,
	channel: ClientChan | undefined
): string {
	return template
		.replace(/\{\{\s*network\s*\}\}/gi, network?.name || "")
		.replace(/\{\{\s*channel\s*\}\}/gi, channel?.name || "")
		.replace(/\{\{\s*me\s*\}\}/gi, network?.nick || "");
}

export function executeQolAction(
	action: CustomQolAction,
	network: ClientNetwork | undefined,
	channel: ClientChan | undefined,
	scope: "toolbar" | "keybind"
): void {
	if (action.scriptAction) {
		socket.emit("scripts:invoke", {
			action: action.scriptAction,
			scriptId: action.scriptId,
			scope,
			network: network?.name,
			networkUuid: network?.uuid,
			channel: channel?.name,
		});
	}

	if (!channel) {
		return;
	}

	const cmds: string[] = [];

	if (action.command) {
		cmds.push(action.command);
	}

	if (action.commands && action.commands.length > 0) {
		cmds.push(...action.commands);
	}

	for (const cmd of cmds.slice(0, MAX_QOL_COMMANDS)) {
		const text = interpolateQolTemplate(cmd, network, channel).trim();

		if (text) {
			socket.emit("input", {
				target: channel.id,
				text,
			});
		}
	}
}
