export const ALL_SCRIPT_PERMISSIONS = [
	"irc:send",
	"irc:command",
	"irc:raw",
	"timers",
	"storage",
	"events:raw",
	"scripts:ipc",
] as const;

export type ScriptPermission = typeof ALL_SCRIPT_PERMISSIONS[number];

export const ALL_SCRIPT_EVENT_TYPES = [
	"CONNECT",
	"DISCONNECT",
	"JOIN",
	"PART",
	"QUIT",
	"KICK",
	"NICK",
	"TEXT",
	"ACTION",
	"NOTICE",
	"PRIVMSG",
	"MODE",
	"TOPIC",
	"INVITE",
	"CTCP",
	"CTCPREPLY",
	"RAW",
	"TIMER",
	"INPUT",
	"MENU",
] as const;

export type ScriptEventType = typeof ALL_SCRIPT_EVENT_TYPES[number];

export type ScriptEventFilter = {
	network?: string;
	channel?: string;
	nick?: string;
	contains?: string;
	regex?: string;
	regexFlags?: string;
	action?: string;
	scope?: string;
};

export type ScriptRecord = {
	id: string;
	name: string;
	description: string;
	code: string;
	enabled: boolean;
	permissions: ScriptPermission[];
	createdAt: number;
	updatedAt: number;
	lastError?: string;
	consecutiveErrors: number;
	autoDisabled: boolean;
};

export type ScriptSaveInput = {
	id?: string;
	name: string;
	description?: string;
	code: string;
	enabled?: boolean;
	permissions?: ScriptPermission[];
};

export type ScriptLogLevel = "debug" | "info" | "warn" | "error" | "audit";

export type ScriptLogEntry = {
	id: string;
	timestamp: number;
	scriptId: string;
	scriptName: string;
	level: ScriptLogLevel;
	message: string;
	details?: Record<string, unknown>;
};

export type ScriptTimerSummary = {
	id: string;
	scriptId: string;
	scriptName: string;
	name: string;
	intervalMs: number;
	repeat: boolean;
	createdAt: number;
	nextRunAt: number;
	runCount: number;
};

export type ScriptValidationIssue = {
	message: string;
	line?: number;
	column?: number;
};

export type ScriptValidationResult = {
	valid: boolean;
	errors: ScriptValidationIssue[];
	warnings: string[];
};

export type ScriptVariableEntry = {
	key: string;
	value: unknown;
	updatedAt: number;
};

export type ScriptEventPayload = {
	type: ScriptEventType;
	timestamp: number;
	network?: string;
	networkUuid?: string;
	networkHost?: string;
	selfNick?: string;
	channel?: string;
	target?: string;
	nick?: string;
	ident?: string;
	hostname?: string;
	newNick?: string;
	kicked?: string;
	text?: string;
	command?: string;
	args?: string[];
	modes?: {mode: string; param?: string}[];
	raw?: string;
	direction?: "in" | "out";
	ctcpType?: string;
	timerId?: string;
	timerName?: string;
	action?: string;
	scope?: string;
	url?: string;
	msgid?: string;
	me?: string;
};

export type ScriptInvokePayload = {
	scriptId?: string;
	action: string;
	scope: string;
	network?: string;
	networkUuid?: string;
	channel?: string;
	nick?: string;
	me?: string;
	text?: string;
	url?: string;
	msgid?: string;
};
