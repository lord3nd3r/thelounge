import {
	ALL_SCRIPT_PERMISSIONS,
	ScriptPermission,
	ScriptRecord,
} from "../../../shared/types/scripting";

export const DEFAULT_SCRIPT_PERMISSIONS: readonly ScriptPermission[] = [];

export const PERMISSION_DESCRIPTIONS: Record<ScriptPermission, string> = {
	"irc:send": "Send IRC channel messages, private messages, actions, and notices",
	"irc:command": "Execute The Lounge slash commands",
	"irc:raw": "Send raw IRC protocol lines to connected networks",
	timers: "Create and manage server-side timers and intervals",
	storage: "Read and write persistent user-scoped script variables",
	"events:raw": "Subscribe to raw IRC protocol events",
	"scripts:ipc": "Emit and listen to messages on the user's inter-script event bus",
	"ui:dialogs": "Open declarative modal dialogs, custom panels, and toast notifications",
	"net:http": "Make SSRF-protected outbound HTTPS requests and webhook calls",
};

const VALID_PERMISSIONS = new Set<string>(ALL_SCRIPT_PERMISSIONS);

export function isValidScriptPermission(value: unknown): value is ScriptPermission {
	return typeof value === "string" && VALID_PERMISSIONS.has(value);
}

export function normalizePermissions(input: unknown): ScriptPermission[] {
	if (!Array.isArray(input)) {
		return [];
	}

	const unique = new Set<ScriptPermission>();

	for (const item of input) {
		if (isValidScriptPermission(item)) {
			unique.add(item);
		}
	}

	return Array.from(unique);
}

export function hasPermission(
	script: Pick<ScriptRecord, "permissions">,
	permission: ScriptPermission
): boolean {
	return script.permissions.includes(permission);
}
