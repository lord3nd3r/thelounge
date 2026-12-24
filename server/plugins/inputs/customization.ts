/** Small declarative customization layer. Templates only substitute text; they
 * cannot evaluate JavaScript or call server APIs. */
export type TemplateContext = Record<string, string>;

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
