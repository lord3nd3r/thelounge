export type OperPromptFieldName =
	| "duration"
	| "channel"
	| "newNick"
	| "target"
	| "modes"
	| "what"
	| "reason"
	| "message";

export type OperPromptField = {
	name: OperPromptFieldName;
	label: string;
	placeholder?: string;
	defaultValue?: string;
	required?: boolean;
	presets?: string[];
	options?: string[];
};

export type OperPromptRequest = {
	title: string;
	targetLabel: string;
	channelId: number;
	fields: OperPromptField[];
	buildCommand: (values: Record<string, string>) => string;
	confirmLabel?: string;
	danger?: boolean;
};

export function sanitizeOperArg(value: unknown): string {
	if (typeof value !== "string") {
		return "";
	}

	return value.replace(/[\r\n\0]/g, " ").trim();
}

export function formatOperAkillDuration(raw: string): string {
	const cleaned = sanitizeOperArg(raw);

	if (!cleaned || cleaned === "0" || cleaned === "+0") {
		return "+0";
	}

	return cleaned.startsWith("+") ? cleaned : `+${cleaned}`;
}
