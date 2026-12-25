export const ALL_SCRIPT_PERMISSIONS = [
	"irc:send",
	"irc:command",
	"irc:raw",
	"timers",
	"storage",
	"events:raw",
	"scripts:ipc",
	"ui:dialogs",
	"net:http",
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
	"DIALOG",
	"HTTP_RESPONSE",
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
	dialogId?: string;
	tag?: string;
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

export type ScriptDialogInteractionKind = "submit" | "action" | "change" | "close";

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
	dialogId?: string;
	kind?: ScriptDialogInteractionKind;
	controlId?: string;
	values?: Record<string, string | boolean>;
	requestId?: string;
	tag?: string;
	ok?: boolean;
	status?: number;
	headers?: Record<string, string>;
	body?: string;
	error?: string;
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

export type ScriptDialogOption = {
	label: string;
	value: string;
};

export type ScriptDialogTabItem = {
	id: string;
	label: string;
	// eslint-disable-next-line no-use-before-define
	controls: ScriptDialogControl[];
};

export type ScriptDialogControl =
	| {type: "heading"; text: string; level?: 2 | 3 | 4}
	| {type: "paragraph"; text: string; tone?: "default" | "muted" | "info" | "warn" | "error"}
	| {type: "divider"}
	| {
			type: "text";
			id: string;
			label: string;
			placeholder?: string;
			value?: string;
			required?: boolean;
			inputType?: "text" | "number" | "password";
	  }
	| {
			type: "textarea";
			id: string;
			label: string;
			placeholder?: string;
			value?: string;
			rows?: number;
	  }
	| {type: "checkbox"; id: string; label: string; checked?: boolean}
	| {type: "radio"; id: string; label: string; options: ScriptDialogOption[]; value?: string}
	| {type: "select"; id: string; label: string; options: ScriptDialogOption[]; value?: string}
	| {
			type: "button";
			id: string;
			label: string;
			variant?: "default" | "primary" | "danger";
			submit?: boolean;
	  }
	| {type: "tabs"; id: string; tabs: ScriptDialogTabItem[]; activeTab?: string}
	| {type: "table"; id?: string; columns: string[]; rows: string[][]; caption?: string}
	| {type: "list"; id?: string; items: string[]; ordered?: boolean}
	| {type: "progress"; id?: string; label?: string; value: number; max?: number};

export type ScriptDialogSpec = {
	title: string;
	mode?: "modal" | "panel";
	width?: "sm" | "md" | "lg";
	controls: ScriptDialogControl[];
};

export type ScriptDialogDefinition = {
	dialogId: string;
	scriptId: string;
	scriptName: string;
	title: string;
	mode: "modal" | "panel";
	width: "sm" | "md" | "lg";
	controls: ScriptDialogControl[];
	createdAt: number;
	updatedAt: number;
};

export type ScriptDialogInteraction = {
	dialogId: string;
	kind: ScriptDialogInteractionKind;
	controlId?: string;
	values?: Record<string, string | boolean>;
};

export type ScriptNotificationLevel = "info" | "success" | "warn" | "error";

export type ScriptNotificationSpec = {
	title: string;
	body: string;
	level?: ScriptNotificationLevel;
	timeoutMs?: number;
};

export type ScriptNotificationPayload = {
	id: string;
	scriptId: string;
	scriptName: string;
	title: string;
	body: string;
	level: ScriptNotificationLevel;
	timeoutMs: number;
	timestamp: number;
};

export type ScriptHttpRequestOptions = {
	url: string;
	method?: string;
	headers?: Record<string, string>;
	body?: unknown;
	timeoutMs?: number;
	tag?: string;
};

export type ScriptHttpResponsePayload = {
	requestId: string;
	tag?: string;
	ok: boolean;
	status: number;
	headers: Record<string, string>;
	body: string;
	error?: string;
};
