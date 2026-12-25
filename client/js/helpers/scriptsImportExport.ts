import {
	ALL_SCRIPT_PERMISSIONS,
	ScriptPermission,
	ScriptRecord,
	ScriptSaveInput,
	ScriptVariableEntry,
} from "../../../shared/types/scripting";
import {
	MircTranslatedAliasEntry,
	MircTranslatedPopup,
	translateMircScript,
} from "../../../shared/scripting/mircTranslator";

export type ScriptPermissionMeta = {
	id: ScriptPermission;
	label: string;
	description: string;
	risk: "low" | "medium" | "high";
};

export const SCRIPT_PERMISSION_META: readonly ScriptPermissionMeta[] = [
	{
		id: "irc:send",
		label: "Send IRC Messages",
		description:
			"Allow sending channel/private messages, actions, and notices (say, action, notice).",
		risk: "medium",
	},
	{
		id: "irc:command",
		label: "Run Lounge Commands",
		description: "Allow invoking slash commands through The Lounge input dispatcher.",
		risk: "medium",
	},
	{
		id: "irc:raw",
		label: "Send Raw IRC Lines",
		description: "Allow sending raw IRC protocol lines directly to connected servers.",
		risk: "high",
	},
	{
		id: "timers",
		label: "Server-Side Timers",
		description:
			"Allow creating setTimeout and setInterval timers that run even when the browser is closed.",
		risk: "low",
	},
	{
		id: "storage",
		label: "Persistent Variables",
		description:
			"Allow reading and writing persistent user-scoped script variables on the server.",
		risk: "low",
	},
	{
		id: "events:raw",
		label: "Listen to Raw IRC Events",
		description: "Allow subscribing to raw incoming/outgoing IRC protocol lines (RAW event).",
		risk: "medium",
	},
	{
		id: "scripts:ipc",
		label: "Inter-Script Bus (IPC)",
		description:
			"Allow emitting and listening to messages on your user-scoped script event bus.",
		risk: "low",
	},
	{
		id: "ui:dialogs",
		label: "Custom Dialogs & Notifications",
		description:
			"Allow opening declarative modal dialogs, custom panels, and toast notifications.",
		risk: "low",
	},
	{
		id: "net:http",
		label: "Outbound HTTPS & Webhooks",
		description:
			"Allow SSRF-protected outbound HTTPS requests (public IPs only, no redirects, rate-limited).",
		risk: "high",
	},
];

export type ScriptExample = {
	id: string;
	name: string;
	description: string;
	permissions: ScriptPermission[];
	code: string;
};

export const SCRIPT_EXAMPLES: readonly ScriptExample[] = [
	{
		id: "auto-greeter",
		name: "Auto-Greeter",
		description: "Greets users who join a specific channel, skipping your own nick.",
		permissions: ["irc:send"],
		code: `// Auto-Greeter example
// Update the channel filter below before enabling.
lounge.on("JOIN", {channel: "#welcome"}, (ev) => {
	if (ev.nick === ev.selfNick) {
		return;
	}

	lounge.irc.say(ev.network, ev.channel, "Welcome to " + ev.channel + ", " + ev.nick + "!");
	lounge.log.info("Greeted " + ev.nick + " in " + ev.channel);
});
`,
	},
	{
		id: "keyword-notifier",
		name: "Keyword Watch & Counter",
		description:
			"Tracks keyword mentions across channels and stores the count in persistent variables.",
		permissions: ["storage"],
		code: `// Keyword Watch & Counter
lounge.on("TEXT", {regex: "\\b(deploy|outage|incident)\\b", regexFlags: "i"}, (ev) => {
	const count = Number(lounge.vars.get("keywordHits") || 0) + 1;
	lounge.vars.set("keywordHits", count);
	lounge.vars.set("lastKeywordHit", {
		network: ev.network,
		channel: ev.channel,
		nick: ev.nick,
		text: ev.text,
		at: ev.timestamp,
	});
	lounge.log.warn("Keyword hit #" + count + " from " + ev.nick + " in " + ev.channel + ": " + ev.text);
});
`,
	},
	{
		id: "periodic-reminder",
		name: "Periodic Reminder Timer",
		description:
			"Runs a server-side interval timer that logs a heartbeat even while the browser is closed.",
		permissions: ["timers", "storage"],
		code: `// Periodic Reminder Timer (runs server-side while your session is active)
lounge.timers.setInterval("hourly-heartbeat", 60 * 60 * 1000, () => {
	const runs = Number(lounge.vars.get("heartbeatRuns") || 0) + 1;
	lounge.vars.set("heartbeatRuns", runs);
	lounge.log.info("Server-side heartbeat #" + runs);
});
`,
	},
	{
		id: "moderation-dialog",
		name: "Moderation Dialog Panel",
		description:
			"Opens a declarative custom modal dialog from a context menu action and displays a confirmation toast.",
		permissions: ["ui:dialogs", "irc:command"],
		code: `// Moderation Dialog Panel
// Trigger from a user context menu entry with scriptAction: "open-mod-dialog"
let activeDialogId = null;

lounge.on("MENU", {action: "open-mod-dialog"}, (ev) => {
	activeDialogId = lounge.ui.openDialog({
		title: "Moderate " + (ev.nick || "user"),
		mode: "modal",
		width: "sm",
		controls: [
			{type: "paragraph", text: "Select an action for " + (ev.nick || "user") + " in " + (ev.channel || ""), tone: "muted"},
			{type: "text", id: "nick", label: "Nickname", value: ev.nick || "", required: true},
			{type: "text", id: "channel", label: "Channel", value: ev.channel || "", required: true},
			{type: "text", id: "network", label: "Network", value: ev.network || "", required: true},
			{type: "select", id: "action", label: "Action", value: "kick", options: [
				{label: "Kick", value: "kick"},
				{label: "Ban (+b)", value: "ban"},
				{label: "Whois", value: "whois"},
			]},
			{type: "text", id: "reason", label: "Reason", placeholder: "Optional reason"},
			{type: "button", id: "run", label: "Execute", variant: "primary", submit: true},
		],
	});
});

lounge.on("DIALOG", (ev) => {
	if (ev.dialogId !== activeDialogId || ev.kind !== "submit") {
		return;
	}

	const {nick, channel, network, action, reason} = ev.values || {};
	if (action === "kick") {
		lounge.irc.command(network, channel, "/kick " + nick + (reason ? " " + reason : ""));
	} else if (action === "ban") {
		lounge.irc.command(network, channel, "/ban " + nick);
	} else if (action === "whois") {
		lounge.irc.command(network, channel, "/whois " + nick);
	}

	lounge.ui.closeDialog(ev.dialogId);
	lounge.ui.notify({title: "Action sent", body: action + " -> " + nick, level: "success"});
});
`,
	},
	{
		id: "custom-command-handler",
		name: "Channel !ping Responder",
		description: "Responds to !ping messages in a channel with a rate-limited pong reply.",
		permissions: ["irc:send"],
		code: `// Channel !ping Responder
lounge.on("TEXT", {regex: "^!ping\\b", regexFlags: "i"}, (ev) => {
	if (!ev.channel || ev.nick === ev.selfNick) {
		return;
	}

	lounge.irc.say(ev.network, ev.channel, ev.nick + ": pong!");
});
`,
	},
];

const VALID_PERMISSION_SET = new Set<string>(ALL_SCRIPT_PERMISSIONS);

export function filterValidPermissions(raw: unknown): ScriptPermission[] {
	if (!Array.isArray(raw)) {
		return [];
	}

	const out: ScriptPermission[] = [];

	for (const item of raw) {
		if (typeof item === "string" && VALID_PERMISSION_SET.has(item)) {
			if (!out.includes(item as ScriptPermission)) {
				out.push(item as ScriptPermission);
			}
		}
	}

	return out;
}

export type ImportedScriptPreview = {
	name: string;
	description: string;
	code: string;
	requestedPermissions: ScriptPermission[];
};

export type ImportParseResult = {
	scripts: ImportedScriptPreview[];
	variables: {key: string; value: unknown}[];
	translatedAliases?: Record<string, MircTranslatedAliasEntry>;
	translatedPopups?: MircTranslatedPopup[];
	warnings: string[];
	errors: string[];
};

export function parseImportedScripts(filename: string, rawText: string): ImportParseResult {
	const scripts: ImportedScriptPreview[] = [];
	const variables: {key: string; value: unknown}[] = [];
	const warnings: string[] = [];
	const errors: string[] = [];

	if (typeof rawText !== "string" || rawText.trim().length === 0) {
		errors.push("Imported file is empty.");
		return {scripts, variables, warnings, errors};
	}

	const lowerName = filename.toLowerCase();

	if (lowerName.endsWith(".mrc") || lowerName.endsWith(".ini")) {
		const baseName = filename.replace(/\.(mrc|ini)$/i, "").trim() || "Imported mIRC Script";
		const translated = translateMircScript(rawText, baseName.slice(0, 80));

		if (translated.scriptCode) {
			scripts.push({
				name: translated.name,
				description: "Translated from mIRC file " + filename,
				code: translated.scriptCode,
				requestedPermissions: translated.suggestedPermissions,
			});
		}

		warnings.push(...translated.warnings);

		if (
			!translated.scriptCode &&
			translated.stats.aliasCount === 0 &&
			translated.stats.popupCount === 0
		) {
			errors.push("No supported mIRC aliases, popups, or remote events were found.");
		} else {
			warnings.push(
				"Translated mIRC scripts start disabled with zero permissions until you review and opt in."
			);
		}

		return {
			scripts,
			variables,
			translatedAliases: translated.stats.aliasCount > 0 ? translated.aliases : undefined,
			translatedPopups: translated.stats.popupCount > 0 ? translated.popups : undefined,
			warnings,
			errors,
		};
	}

	if (lowerName.endsWith(".js")) {
		const baseName = filename.replace(/\.js$/i, "").trim() || "Imported Script";
		scripts.push({
			name: baseName.slice(0, 80),
			description: `Imported from ${filename}`,
			code: rawText,
			requestedPermissions: [],
		});
		warnings.push(
			"Imported .js scripts start disabled with no permissions until you review and enable them."
		);
		return {scripts, variables, warnings, errors};
	}

	let parsed: unknown;

	try {
		parsed = JSON.parse(rawText);
	} catch {
		errors.push("Invalid JSON format. Provide a .js script or a valid .json export bundle.");
		return {scripts, variables, warnings, errors};
	}

	if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
		errors.push("JSON root must be an object (either a single script or a backup bundle).");
		return {scripts, variables, warnings, errors};
	}

	const obj = parsed as Record<string, unknown>;

	if (Array.isArray(obj.scripts)) {
		for (const item of obj.scripts) {
			if (!item || typeof item !== "object") {
				warnings.push("Skipped invalid script entry in bundle.");
				continue;
			}

			const rec = item as Record<string, unknown>;

			if (typeof rec.name !== "string" || typeof rec.code !== "string") {
				warnings.push("Skipped script entry missing name or code.");
				continue;
			}

			scripts.push({
				name: rec.name.trim().slice(0, 80) || "Imported Script",
				description:
					typeof rec.description === "string" ? rec.description.slice(0, 300) : "",
				code: rec.code,
				requestedPermissions: filterValidPermissions(rec.permissions),
			});
		}

		if (Array.isArray(obj.variables)) {
			for (const v of obj.variables) {
				if (
					v &&
					typeof v === "object" &&
					typeof (v as Record<string, unknown>).key === "string"
				) {
					variables.push({
						key: (v as Record<string, unknown>).key as string,
						value: (v as Record<string, unknown>).value,
					});
				}
			}
		}
	} else if (typeof obj.name === "string" && typeof obj.code === "string") {
		scripts.push({
			name: obj.name.trim().slice(0, 80) || "Imported Script",
			description: typeof obj.description === "string" ? obj.description.slice(0, 300) : "",
			code: obj.code,
			requestedPermissions: filterValidPermissions(obj.permissions),
		});
	} else {
		errors.push("JSON object does not contain a valid script or scripts array.");
		return {scripts, variables, warnings, errors};
	}

	if (scripts.length === 0 && variables.length === 0) {
		errors.push("No valid scripts or variables found in import file.");
	} else if (scripts.length > 0) {
		warnings.push(
			"All imported scripts are saved as disabled by default so you can review permissions before enabling."
		);
	}

	return {scripts, variables, warnings, errors};
}

export function buildScriptSaveFromImport(
	preview: ImportedScriptPreview,
	grantRequestedPermissions: boolean
): ScriptSaveInput {
	return {
		name: preview.name,
		description: preview.description,
		code: preview.code,
		enabled: false,
		permissions: grantRequestedPermissions ? [...preview.requestedPermissions] : [],
	};
}

export function buildScriptExportJson(script: ScriptRecord): string {
	return JSON.stringify(
		{
			format: "thelounge-script",
			version: 1,
			exportedAt: new Date().toISOString(),
			name: script.name,
			description: script.description,
			permissions: script.permissions,
			code: script.code,
		},
		null,
		2
	);
}

export function buildBackupBundleJson(
	scripts: ScriptRecord[],
	variables: ScriptVariableEntry[]
): string {
	return JSON.stringify(
		{
			format: "thelounge-scripting-backup",
			version: 1,
			exportedAt: new Date().toISOString(),
			scripts: scripts.map((s) => ({
				name: s.name,
				description: s.description,
				permissions: s.permissions,
				code: s.code,
			})),
			variables: variables.map((v) => ({
				key: v.key,
				value: v.value,
			})),
		},
		null,
		2
	);
}

export type AliasRow = {
	name: string;
	command: string;
};

export function parseAliasesSetting(raw: unknown): AliasRow[] {
	if (typeof raw !== "string" || !raw.trim()) {
		return [];
	}

	try {
		const parsed = JSON.parse(raw);

		if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
			return [];
		}

		return Object.entries(parsed as Record<string, unknown>)
			.filter(([, val]) => typeof val === "string")
			.map(([name, command]) => ({name, command: command as string}));
	} catch {
		return [];
	}
}

export function serializeAliasesSetting(rows: AliasRow[]): string {
	const out: Record<string, string> = {};

	for (const row of rows) {
		const cleanName = row.name.trim().replace(/^\/+/, "").toLowerCase();
		const cleanCmd = row.command.trim();

		if (cleanName && cleanCmd) {
			out[cleanName] = cleanCmd;
		}
	}

	return JSON.stringify(out, null, 2);
}

export type ContextMenuRow = {
	scope: "user" | "channel";
	label: string;
	command: string;
};

export function parseContextMenusSetting(raw: unknown): ContextMenuRow[] {
	if (typeof raw !== "string" || !raw.trim()) {
		return [];
	}

	try {
		const parsed = JSON.parse(raw);

		if (!Array.isArray(parsed)) {
			return [];
		}

		return parsed
			.filter(
				(item): item is ContextMenuRow =>
					Boolean(item) &&
					typeof item === "object" &&
					(item.scope === "user" || item.scope === "channel") &&
					typeof item.label === "string" &&
					typeof item.command === "string"
			)
			.map((item) => ({
				scope: item.scope,
				label: item.label,
				command: item.command,
			}));
	} catch {
		return [];
	}
}

export function serializeContextMenusSetting(rows: ContextMenuRow[]): string {
	const cleaned = rows
		.map((r) => ({
			scope: r.scope === "channel" ? "channel" : "user",
			label: r.label.trim(),
			command: r.command.trim(),
		}))
		.filter((r) => r.label.length > 0 && r.command.length > 0);

	return JSON.stringify(cleaned, null, 2);
}
