/** Small declarative customization layer. Templates only substitute text; they
 * cannot evaluate JavaScript or call server APIs. */
export type TemplateContext = Record<string, string>;

export const MAX_ALIAS_COMMANDS = 10;

export type RichAliasWhen = {
	network?: string;
	channel?: string;
	minArgs?: number;
	maxArgs?: number;
};

export type RichAliasDefinition = {
	command?: string;
	commands?: string[];
	network?: string;
	channel?: string;
	when?: RichAliasWhen;
};

export function parseJsonObject(value: unknown): Record<string, unknown> {
	if (typeof value !== "string" || value.length > 32_768) {
		return {};
	}

	try {
		const parsed: unknown = JSON.parse(value);
		return parsed && typeof parsed === "object" && !Array.isArray(parsed)
			? (parsed as Record<string, unknown>)
			: {};
	} catch {
		return {};
	}
}

export function expandTemplate(template: string, context: TemplateContext): string {
	return template.replace(/\{\{([a-zA-Z][\w-]*)\}\}/g, (match, key: string) =>
		Object.prototype.hasOwnProperty.call(context, key) ? context[key] : match
	);
}

export function expandContextVariables(
	variables: Record<string, unknown>,
	context: TemplateContext
): TemplateContext {
	const expanded = {...context};

	for (const [key, value] of Object.entries(variables)) {
		if (/^[a-zA-Z][\w-]{0,31}$/.test(key) && typeof value === "string" && value.length <= 512) {
			expanded[key] = expandTemplate(value, context);
		}
	}

	return expanded;
}

export function expandAlias(template: string, args: string[], context: TemplateContext): string {
	return expandTemplate(template, context)
		.replace(/\$\*/g, args.join(" "))
		.replace(/\$(\d+)/g, (_match, index: string) => args[Number(index) - 1] || "");
}

export function matchesScopePattern(
	pattern: string | undefined,
	value: string | undefined
): boolean {
	if (!pattern || !pattern.trim()) {
		return true;
	}

	if (!value) {
		return false;
	}

	const normalizedPattern = pattern.trim().toLowerCase();
	const normalizedValue = value.toLowerCase();

	if (!normalizedPattern.includes("*")) {
		return normalizedPattern === normalizedValue;
	}

	const escaped = normalizedPattern.replace(/[.+?^$()|[\]\\]/g, "\\$&").replace(/\*/g, ".*");

	try {
		return new RegExp(`^${escaped}$`, "i").test(normalizedValue);
	} catch {
		return false;
	}
}

export function resolveAliasCommands(
	aliases: Record<string, unknown>,
	cmd: string,
	args: string[],
	context: TemplateContext
): string[] | null {
	const raw = aliases[cmd];

	if (raw === undefined || raw === null) {
		return null;
	}

	if (typeof raw === "string") {
		if (raw.length > 512 || /[\r\n]/.test(raw)) {
			return null;
		}

		const expanded = expandAlias(raw, args, context);

		if (!expanded.trim() || expanded.length > 2048 || /[\r\n]/.test(expanded)) {
			return null;
		}

		return [expanded];
	}

	if (typeof raw !== "object" || Array.isArray(raw)) {
		return null;
	}

	const def = raw as RichAliasDefinition;
	const networkPattern = def.when?.network ?? def.network;
	const channelPattern = def.when?.channel ?? def.channel;

	if (!matchesScopePattern(networkPattern, context.network)) {
		return null;
	}

	if (!matchesScopePattern(channelPattern, context.channel)) {
		return null;
	}

	const nonEmptyArgsCount = args.filter((a) => a.length > 0).length;

	if (typeof def.when?.minArgs === "number" && nonEmptyArgsCount < def.when.minArgs) {
		return null;
	}

	if (typeof def.when?.maxArgs === "number" && nonEmptyArgsCount > def.when.maxArgs) {
		return null;
	}

	const templates: string[] = [];

	if (Array.isArray(def.commands)) {
		for (const item of def.commands.slice(0, MAX_ALIAS_COMMANDS)) {
			if (typeof item === "string") {
				templates.push(item);
			}
		}
	} else if (typeof def.command === "string") {
		templates.push(def.command);
	}

	if (templates.length === 0) {
		return null;
	}

	const resolved: string[] = [];

	for (const tpl of templates) {
		if (tpl.length > 512 || /[\r\n]/.test(tpl)) {
			continue;
		}

		const expanded = expandAlias(tpl, args, context);

		if (expanded.trim() && expanded.length <= 2048 && !/[\r\n]/.test(expanded)) {
			resolved.push(expanded);
		}
	}

	return resolved.length > 0 ? resolved : null;
}
