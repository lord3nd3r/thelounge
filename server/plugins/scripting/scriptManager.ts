import crypto from "crypto";
import Network from "../../models/network";
import {
	ScriptDialogDefinition,
	ScriptDialogInteraction,
	ScriptEventFilter,
	ScriptNotificationPayload,
	ScriptInvokePayload,
	ScriptEventPayload,
	ScriptEventType,
	ScriptLogEntry,
	ScriptLogLevel,
	ScriptPermission,
	ScriptRecord,
	ScriptSaveInput,
	ScriptTimerSummary,
	ScriptValidationResult,
	ScriptVariableEntry,
} from "../../../shared/types/scripting";
import {
	MAX_OPEN_DIALOGS_PER_USER,
	sanitizeDialogPatch,
	sanitizeDialogSpec,
	sanitizeDialogValues,
	sanitizeNotificationSpec,
} from "./dialogs";
import {sanitizeHttpRequestOptions, ScriptHttpClient} from "./httpClient";
import {matchesEventFilter} from "./eventBridge";
import {hasPermission, normalizePermissions} from "./permissions";
import {RateLimiterOptions, RecursionGuard, ScriptRateLimiter} from "./rateLimiter";
import {
	SandboxExecutionOutcome,
	SandboxLimits,
	ScriptSandboxInstance,
	validateScriptCode,
} from "./sandbox";
import {
	MAX_SCRIPT_DESCRIPTION_LENGTH,
	MAX_SCRIPT_NAME_LENGTH,
	ScriptStorage,
	ScriptStorageOptions,
} from "./storage";

export const MAX_LOG_ENTRIES = 500;
export const MAX_CONSECUTIVE_ERRORS = 5;
export const DEFAULT_MIN_TIMER_MS = 100;
export const MAX_TIMERS_PER_SCRIPT = 20;
export const MAX_TIMERS_PER_USER = 100;

export type ScriptClientHost = {
	name?: string;
	networks: Network[];
	inputLine: (data: {target: number; text: string}, aliasDepth?: number) => void;
	emit?: (event: any, ...args: any[]) => void;
};

export type ScriptManagerOptions = {
	storage?: ScriptStorageOptions;
	rateLimiter?: RateLimiterOptions;
	sandboxLimits?: SandboxLimits;
	minTimerMs?: number;
	maxConsecutiveErrors?: number;
	httpClient?: ScriptHttpClient;
	maxRecursionDepth?: number;
};

type RegisteredEventListener = {
	id: string;
	scriptId: string;
	eventType: ScriptEventType;
	filter?: ScriptEventFilter;
};

type RegisteredBusListener = {
	id: string;
	scriptId: string;
	topic: string;
};

type ActiveTimer = {
	id: string;
	scriptId: string;
	scriptName: string;
	name: string;
	intervalMs: number;
	repeat: boolean;
	createdAt: number;
	nextRunAt: number;
	runCount: number;
	handle: ReturnType<typeof setTimeout>;
};

export class ScriptManager {
	private readonly client: ScriptClientHost;
	private readonly storage: ScriptStorage;
	private readonly rateLimiter: ScriptRateLimiter;
	private readonly httpClient: ScriptHttpClient;
	private readonly recursionGuard: RecursionGuard;
	private readonly sandboxLimits: SandboxLimits;
	private readonly minTimerMs: number;
	private readonly maxConsecutiveErrors: number;

	private readonly runtimes = new Map<string, ScriptSandboxInstance>();
	private readonly eventListeners = new Map<string, RegisteredEventListener>();
	private readonly busListeners = new Map<string, RegisteredBusListener>();
	private readonly timers = new Map<string, ActiveTimer>();
	private readonly dialogs = new Map<string, ScriptDialogDefinition>();
	private readonly logs: ScriptLogEntry[] = [];

	private initialized = false;
	private disposed = false;

	constructor(client: ScriptClientHost, options: ScriptManagerOptions = {}) {
		this.client = client;
		this.storage = new ScriptStorage(client.name, options.storage);
		this.rateLimiter = new ScriptRateLimiter(options.rateLimiter);
		this.httpClient = options.httpClient ?? new ScriptHttpClient();
		this.recursionGuard = new RecursionGuard(options.maxRecursionDepth ?? 4);
		this.sandboxLimits = options.sandboxLimits ?? {};
		this.minTimerMs = Math.max(10, options.minTimerMs ?? DEFAULT_MIN_TIMER_MS);
		this.maxConsecutiveErrors = Math.max(
			1,
			options.maxConsecutiveErrors ?? MAX_CONSECUTIVE_ERRORS
		);
	}

	async init(): Promise<void> {
		if (this.initialized || this.disposed) {
			return;
		}

		this.initialized = true;
		this.storage.load();

		const scripts = this.storage.listScripts();

		for (const script of scripts) {
			if (script.enabled && !script.autoDisabled) {
				await this.startScriptRuntime(script);
			}
		}
	}

	listScripts(): ScriptRecord[] {
		return this.storage.listScripts();
	}

	getScript(id: string): ScriptRecord | undefined {
		return this.storage.getScript(id);
	}

	async validateScript(code: string): Promise<ScriptValidationResult> {
		return validateScriptCode(code);
	}

	async saveScript(input: ScriptSaveInput): Promise<{
		script?: ScriptRecord;
		validation: ScriptValidationResult;
	}> {
		if (this.disposed) {
			return {
				validation: {
					valid: false,
					errors: [{message: "Script manager is disposed"}],
					warnings: [],
				},
			};
		}

		const name = typeof input.name === "string" ? input.name.trim() : "";

		if (!name || name.length > MAX_SCRIPT_NAME_LENGTH) {
			return {
				validation: {
					valid: false,
					errors: [
						{
							message: `Script name must be between 1 and ${MAX_SCRIPT_NAME_LENGTH} characters`,
						},
					],
					warnings: [],
				},
			};
		}

		const validation = await validateScriptCode(input.code);

		if (!validation.valid) {
			return {validation};
		}

		const now = Date.now();
		const existing = input.id ? this.storage.getScript(input.id) : undefined;
		const id = existing ? existing.id : crypto.randomUUID();
		const permissions =
			input.permissions !== undefined
				? normalizePermissions(input.permissions)
				: existing
				? existing.permissions
				: [];

		const record: ScriptRecord = {
			id,
			name,
			description:
				typeof input.description === "string"
					? input.description.trim().slice(0, MAX_SCRIPT_DESCRIPTION_LENGTH)
					: existing?.description ?? "",
			code: input.code,
			enabled:
				input.enabled !== undefined ? Boolean(input.enabled) : existing?.enabled ?? false,
			permissions,
			createdAt: existing?.createdAt ?? now,
			updatedAt: now,
			lastError: undefined,
			consecutiveErrors: 0,
			autoDisabled: false,
		};

		const saved = this.storage.saveScript(record);
		this.appendLog(
			saved.id,
			saved.name,
			"audit",
			existing ? "Script updated" : "Script created",
			{
				enabled: saved.enabled,
				permissions: saved.permissions,
			}
		);

		this.stopScriptRuntime(saved.id);

		if (saved.enabled) {
			await this.startScriptRuntime(saved);
		}

		return {
			script: this.storage.getScript(saved.id) ?? saved,
			validation,
		};
	}

	deleteScript(id: string): boolean {
		const existing = this.storage.getScript(id);

		if (!existing) {
			return false;
		}

		this.stopScriptRuntime(id);
		this.rateLimiter.resetScript(id);
		const deleted = this.storage.deleteScript(id);

		if (deleted) {
			this.appendLog(id, existing.name, "audit", "Script deleted");
		}

		return deleted;
	}

	async setScriptEnabled(id: string, enabled: boolean): Promise<ScriptRecord | null> {
		const existing = this.storage.getScript(id);

		if (!existing) {
			return null;
		}

		const updated: ScriptRecord = {
			...existing,
			enabled: Boolean(enabled),
			updatedAt: Date.now(),
			consecutiveErrors: enabled ? 0 : existing.consecutiveErrors,
			autoDisabled: enabled ? false : existing.autoDisabled,
			lastError: enabled ? undefined : existing.lastError,
		};

		this.storage.saveScript(updated);
		this.stopScriptRuntime(id);

		this.appendLog(id, updated.name, "audit", enabled ? "Script enabled" : "Script disabled");

		if (updated.enabled) {
			await this.startScriptRuntime(updated);
		}

		return this.storage.getScript(id) ?? updated;
	}

	emergencyStopAll(reason = "Emergency stop triggered by user"): number {
		let stoppedCount = 0;

		for (const timer of Array.from(this.timers.values())) {
			this.clearTimerInternal(timer.id);
		}

		for (const [scriptId, runtime] of Array.from(this.runtimes.entries())) {
			runtime.dispose();
			this.runtimes.delete(scriptId);
			stoppedCount++;
		}

		this.closeAllDialogs();
		this.eventListeners.clear();
		this.busListeners.clear();
		this.rateLimiter.resetAll();

		for (const script of this.storage.listScripts()) {
			if (script.enabled) {
				this.storage.saveScript({
					...script,
					enabled: false,
					updatedAt: Date.now(),
				});
			}
		}

		this.appendLog("system", "System", "audit", reason, {stoppedCount});
		return stoppedCount;
	}

	getLogs(
		options: {scriptId?: string; level?: ScriptLogLevel; limit?: number} = {}
	): ScriptLogEntry[] {
		let items = this.logs;

		if (options.scriptId) {
			items = items.filter((entry) => entry.scriptId === options.scriptId);
		}

		if (options.level) {
			items = items.filter((entry) => entry.level === options.level);
		}

		const limit = Math.min(MAX_LOG_ENTRIES, Math.max(1, options.limit ?? MAX_LOG_ENTRIES));
		return items.slice(-limit).map((entry) => ({...entry}));
	}

	clearLogs(scriptId?: string) {
		if (!scriptId) {
			this.logs.length = 0;
			return;
		}

		for (let i = this.logs.length - 1; i >= 0; i--) {
			if (this.logs[i].scriptId === scriptId) {
				this.logs.splice(i, 1);
			}
		}
	}

	getVariables(): ScriptVariableEntry[] {
		return this.storage.listVariables();
	}

	setVariable(key: string, value: unknown): ScriptVariableEntry {
		return this.storage.setVariable(key, value);
	}

	deleteVariable(key: string): boolean {
		return this.storage.deleteVariable(key);
	}

	listTimers(scriptId?: string): ScriptTimerSummary[] {
		const out: ScriptTimerSummary[] = [];

		for (const timer of this.timers.values()) {
			if (scriptId && timer.scriptId !== scriptId) {
				continue;
			}

			out.push({
				id: timer.id,
				scriptId: timer.scriptId,
				scriptName: timer.scriptName,
				name: timer.name,
				intervalMs: timer.intervalMs,
				repeat: timer.repeat,
				createdAt: timer.createdAt,
				nextRunAt: timer.nextRunAt,
				runCount: timer.runCount,
			});
		}

		return out;
	}

	listDialogs(): ScriptDialogDefinition[] {
		return Array.from(this.dialogs.values()).map((d) => ({...d}));
	}

	closeDialogByUser(dialogId: string): boolean {
		const dialog = this.dialogs.get(dialogId);

		if (!dialog) {
			return false;
		}

		this.dialogs.delete(dialogId);
		this.emitToClient("scripts:dialog:close", {dialogId});

		this.dispatchDialogEvent(dialog.scriptId, {
			type: "DIALOG",
			timestamp: Date.now(),
			dialogId,
			kind: "close",
			values: {},
		});

		return true;
	}

	handleDialogInteraction(interaction: ScriptDialogInteraction): boolean {
		if (
			this.disposed ||
			!interaction ||
			typeof interaction.dialogId !== "string" ||
			!this.dialogs.has(interaction.dialogId)
		) {
			return false;
		}

		const dialog = this.dialogs.get(interaction.dialogId)!;
		const kind =
			interaction.kind === "submit" ||
			interaction.kind === "action" ||
			interaction.kind === "change" ||
			interaction.kind === "close"
				? interaction.kind
				: "action";

		if (kind === "close") {
			return this.closeDialogByUser(dialog.dialogId);
		}

		const values = sanitizeDialogValues(interaction.values);
		const controlId =
			typeof interaction.controlId === "string"
				? interaction.controlId.trim().slice(0, 64)
				: undefined;

		this.dispatchDialogEvent(dialog.scriptId, {
			type: "DIALOG",
			timestamp: Date.now(),
			dialogId: dialog.dialogId,
			kind,
			controlId,
			action: controlId,
			values,
		});

		return true;
	}

	clearTimer(timerId: string): boolean {
		return this.clearTimerInternal(timerId);
	}

	invokeScriptMenuAction(input: ScriptInvokePayload): number {
		if (this.disposed || !input || typeof input.action !== "string" || !input.action.trim()) {
			return 0;
		}

		const action = input.action.trim().slice(0, 128);
		const scope = typeof input.scope === "string" ? input.scope.trim().slice(0, 32) : "user";
		const targetScriptId =
			typeof input.scriptId === "string" && input.scriptId.trim()
				? input.scriptId.trim()
				: undefined;

		const payload: ScriptEventPayload = {
			type: "MENU",
			timestamp: Date.now(),
			action,
			scope,
			network: typeof input.network === "string" ? input.network.slice(0, 128) : undefined,
			networkUuid:
				typeof input.networkUuid === "string" ? input.networkUuid.slice(0, 128) : undefined,
			channel: typeof input.channel === "string" ? input.channel.slice(0, 128) : undefined,
			target: typeof input.channel === "string" ? input.channel.slice(0, 128) : undefined,
			nick: typeof input.nick === "string" ? input.nick.slice(0, 128) : undefined,
			me: typeof input.me === "string" ? input.me.slice(0, 128) : undefined,
			selfNick: typeof input.me === "string" ? input.me.slice(0, 128) : undefined,
			text: typeof input.text === "string" ? input.text.slice(0, 2048) : undefined,
			url: typeof input.url === "string" ? input.url.slice(0, 2048) : undefined,
			msgid: typeof input.msgid === "string" ? input.msgid.slice(0, 128) : undefined,
		};

		let invoked = 0;
		const guardResult = this.recursionGuard.run("event", () => {
			const listeners = Array.from(this.eventListeners.values());

			for (const listener of listeners) {
				if (listener.eventType !== "MENU") {
					continue;
				}

				if (targetScriptId && listener.scriptId !== targetScriptId) {
					continue;
				}

				const script = this.storage.getScript(listener.scriptId);

				if (!script || !script.enabled) {
					continue;
				}

				if (!matchesEventFilter(listener.filter, payload)) {
					continue;
				}

				const runtime = this.runtimes.get(listener.scriptId);

				if (!runtime || runtime.isDisposed()) {
					continue;
				}

				invoked++;
				const outcome = runtime.invokeEventListener(listener.id, payload);
				this.handleExecutionOutcome(listener.scriptId, outcome, `menu:${action}`);
			}
		});

		if (!guardResult.executed) {
			this.appendLog(
				"system",
				"System",
				"audit",
				`Recursion depth limit reached for MENU:${action}`
			);
		}

		return invoked;
	}

	dispatchEvent(eventType: ScriptEventType, payload: ScriptEventPayload) {
		if (this.disposed) {
			return;
		}

		const scope = eventType === "INPUT" ? "input" : "event";
		const guardResult = this.recursionGuard.run(scope, () => {
			const listeners = Array.from(this.eventListeners.values());

			for (const listener of listeners) {
				if (listener.eventType !== eventType) {
					continue;
				}

				const script = this.storage.getScript(listener.scriptId);

				if (!script || !script.enabled) {
					continue;
				}

				if (eventType === "RAW" && !hasPermission(script, "events:raw")) {
					continue;
				}

				if (!matchesEventFilter(listener.filter, payload)) {
					continue;
				}

				const runtime = this.runtimes.get(listener.scriptId);

				if (!runtime || runtime.isDisposed()) {
					continue;
				}

				const outcome = runtime.invokeEventListener(listener.id, payload);
				this.handleExecutionOutcome(listener.scriptId, outcome, `event:${eventType}`);
			}
		});

		if (!guardResult.executed) {
			this.appendLog(
				"system",
				"System",
				"audit",
				`Recursion depth limit reached for ${eventType}`
			);
		}
	}

	dispose() {
		if (this.disposed) {
			return;
		}

		this.disposed = true;

		for (const timer of Array.from(this.timers.values())) {
			this.clearTimerInternal(timer.id);
		}

		for (const runtime of this.runtimes.values()) {
			runtime.dispose();
		}

		this.closeAllDialogs();
		this.runtimes.clear();
		this.eventListeners.clear();
		this.busListeners.clear();
	}

	private async startScriptRuntime(script: ScriptRecord) {
		if (this.disposed) {
			return;
		}

		this.stopScriptRuntime(script.id);

		const instance = new ScriptSandboxInstance(
			{
				scriptId: script.id,
				scriptName: script.name,
				permissions: [...script.permissions],
				onLog: (level, message, details) => {
					this.appendLog(script.id, script.name, level, message, details);
				},
				ircSay: (networkRef, target, message) => {
					this.executeIrcSend(script.id, "say", networkRef, target, message);
				},
				ircAction: (networkRef, target, message) => {
					this.executeIrcSend(script.id, "action", networkRef, target, message);
				},
				ircNotice: (networkRef, target, message) => {
					this.executeIrcSend(script.id, "notice", networkRef, target, message);
				},
				ircCommand: (networkRef, target, commandLine) => {
					this.executeIrcCommand(script.id, networkRef, target, commandLine);
				},
				ircRaw: (networkRef, rawLine) => {
					this.executeIrcRaw(script.id, networkRef, rawLine);
				},
				ircGetNetworks: () => {
					return this.client.networks.map((net) => ({
						uuid: net.uuid,
						name: net.name,
						host: net.host,
						nick: net.nick,
						connected: Boolean(net.irc?.connected),
						channels: net.channels.map((ch) => ({
							id: ch.id,
							name: ch.name,
							type: ch.type,
						})),
					}));
				},
				varsGet: (key) => {
					this.requirePermission(script.id, "storage");
					return this.storage.getVariable(key);
				},
				varsSet: (key, value) => {
					this.requirePermission(script.id, "storage");
					this.storage.setVariable(key, value);
				},
				varsDelete: (key) => {
					this.requirePermission(script.id, "storage");
					return this.storage.deleteVariable(key);
				},
				varsKeys: () => {
					this.requirePermission(script.id, "storage");
					return this.storage.getVariableKeys();
				},
				timerCreate: (name, delayMs, repeat, onFire) => {
					return this.createScriptTimer(script.id, name, delayMs, repeat, onFire);
				},
				timerClear: (idOrName) => {
					this.requirePermission(script.id, "timers");
					return this.clearScriptTimerByIdOrName(script.id, idOrName);
				},
				timerList: () => {
					this.requirePermission(script.id, "timers");
					return this.listTimers(script.id);
				},
				busEmit: (topic, payload) => {
					this.emitBusMessage(script.id, topic, payload);
				},
				uiOpenDialog: (spec) => {
					return this.openScriptDialog(script.id, spec);
				},
				uiUpdateDialog: (dialogId, patch) => {
					return this.updateScriptDialog(script.id, dialogId, patch);
				},
				uiCloseDialog: (dialogId) => {
					return this.closeScriptDialog(script.id, dialogId);
				},
				uiNotify: (spec) => {
					return this.sendScriptNotification(script.id, spec);
				},
				httpRequest: (opts) => {
					return this.executeScriptHttpRequest(script.id, opts);
				},
				onRegisterEvent: (listenerId, eventType, filter) => {
					if (eventType === "RAW") {
						this.requirePermission(script.id, "events:raw");
					}

					this.eventListeners.set(`${script.id}:${listenerId}`, {
						id: listenerId,
						scriptId: script.id,
						eventType,
						filter,
					});
				},
				onUnregisterEvent: (listenerId) => {
					this.eventListeners.delete(`${script.id}:${listenerId}`);
				},
				onRegisterBus: (subId, topic) => {
					this.requirePermission(script.id, "scripts:ipc");
					this.busListeners.set(`${script.id}:${subId}`, {
						id: subId,
						scriptId: script.id,
						topic,
					});
				},
				onUnregisterBus: (subId) => {
					this.busListeners.delete(`${script.id}:${subId}`);
				},
			},
			this.sandboxLimits
		);

		this.runtimes.set(script.id, instance);

		const outcome = await instance.load(script.code);
		this.handleExecutionOutcome(script.id, outcome, "load");
	}

	private stopScriptRuntime(scriptId: string) {
		this.closeDialogsForScript(scriptId);

		for (const timer of Array.from(this.timers.values())) {
			if (timer.scriptId === scriptId) {
				this.clearTimerInternal(timer.id);
			}
		}

		for (const [key, listener] of Array.from(this.eventListeners.entries())) {
			if (listener.scriptId === scriptId) {
				this.eventListeners.delete(key);
			}
		}

		for (const [key, listener] of Array.from(this.busListeners.entries())) {
			if (listener.scriptId === scriptId) {
				this.busListeners.delete(key);
			}
		}

		const runtime = this.runtimes.get(scriptId);

		if (runtime) {
			runtime.dispose();
			this.runtimes.delete(scriptId);
		}
	}

	private requirePermission(scriptId: string, permission: ScriptPermission): ScriptRecord {
		const script = this.storage.getScript(scriptId);

		if (!script) {
			throw new Error("Script not found");
		}

		if (!hasPermission(script, permission)) {
			this.appendLog(script.id, script.name, "audit", `Permission denied: ${permission}`, {
				permission,
			});
			throw new Error(`Permission denied: missing "${permission}"`);
		}

		return script;
	}

	private enforceRateLimit(scriptId: string, action: string) {
		const script = this.storage.getScript(scriptId);
		const check = this.rateLimiter.consume(scriptId);

		if (!check.allowed) {
			this.appendLog(
				scriptId,
				script?.name ?? scriptId,
				"audit",
				`Rate limit exceeded (${check.scope}) for ${action}`,
				{action, scope: check.scope, retryAfterMs: check.retryAfterMs}
			);
			throw new Error(
				`Rate limit exceeded for ${action}; retry after ${check.retryAfterMs}ms`
			);
		}
	}

	private findNetwork(networkRef: string): Network {
		const normalized = networkRef.trim().toLowerCase();

		if (!normalized) {
			throw new Error("Network identifier is required");
		}

		const found = this.client.networks.find(
			(net) =>
				net.uuid.toLowerCase() === normalized ||
				net.name.toLowerCase() === normalized ||
				net.host.toLowerCase() === normalized
		);

		if (!found) {
			throw new Error(`Network not found: ${networkRef}`);
		}

		return found;
	}

	private assertSingleLine(value: string, fieldName: string) {
		if (!value || /[\r\n\0]/.test(value)) {
			throw new Error(`${fieldName} must be a non-empty single-line string`);
		}
	}

	private executeIrcSend(
		scriptId: string,
		kind: "say" | "action" | "notice",
		networkRef: string,
		target: string,
		message: string
	) {
		this.requirePermission(scriptId, "irc:send");
		this.enforceRateLimit(scriptId, `irc:${kind}`);
		this.assertSingleLine(target, "target");
		this.assertSingleLine(message, "message");

		const network = this.findNetwork(networkRef);

		if (!network.irc || !network.irc.connected) {
			throw new Error(`Network "${network.name}" is not connected`);
		}

		if (kind === "say") {
			network.irc.say(target, message);
		} else if (kind === "action") {
			network.irc.action(target, message);
		} else {
			network.irc.notice(target, message);
		}
	}

	private executeIrcCommand(
		scriptId: string,
		networkRef: string,
		targetName: string,
		commandLine: string
	) {
		this.requirePermission(scriptId, "irc:command");
		this.enforceRateLimit(scriptId, "irc:command");
		this.assertSingleLine(commandLine, "commandLine");

		const network = this.findNetwork(networkRef);
		const chan =
			(targetName ? network.getChannel(targetName) : undefined) ?? network.getLobby();

		if (!chan) {
			throw new Error(`Channel not found on network "${network.name}"`);
		}

		const normalized = commandLine.startsWith("/") ? commandLine : `/${commandLine}`;
		const guard = this.recursionGuard.run("input", () => {
			this.client.inputLine({target: chan.id, text: normalized});
		});

		if (!guard.executed) {
			const script = this.storage.getScript(scriptId);
			this.appendLog(
				scriptId,
				script?.name ?? scriptId,
				"audit",
				"Blocked recursive irc.command invocation"
			);
			throw new Error("Recursion depth limit reached for irc.command");
		}
	}

	private executeIrcRaw(scriptId: string, networkRef: string, rawLine: string) {
		this.requirePermission(scriptId, "irc:raw");
		this.enforceRateLimit(scriptId, "irc:raw");
		this.assertSingleLine(rawLine, "rawLine");

		const network = this.findNetwork(networkRef);

		if (!network.irc || !network.irc.connected) {
			throw new Error(`Network "${network.name}" is not connected`);
		}

		network.irc.raw(rawLine);
	}

	private createScriptTimer(
		scriptId: string,
		name: string,
		delayMs: number,
		repeat: boolean,
		onFire: (timerId: string, timerName: string) => SandboxExecutionOutcome
	): string {
		const script = this.requirePermission(scriptId, "timers");

		if (this.timers.size >= MAX_TIMERS_PER_USER) {
			throw new Error(`Maximum active timers per user (${MAX_TIMERS_PER_USER}) reached`);
		}

		let scriptTimerCount = 0;

		for (const existing of this.timers.values()) {
			if (existing.scriptId === scriptId) {
				scriptTimerCount++;
			}
		}

		if (scriptTimerCount >= MAX_TIMERS_PER_SCRIPT) {
			throw new Error(`Maximum active timers per script (${MAX_TIMERS_PER_SCRIPT}) reached`);
		}

		const normalizedDelay = Number.isFinite(delayMs)
			? Math.max(this.minTimerMs, Math.floor(delayMs))
			: this.minTimerMs;
		const timerId = crypto.randomUUID();
		const timerName = (name || `timer-${timerId.slice(0, 8)}`).slice(0, 64);
		const now = Date.now();

		const fire = () => {
			const current = this.timers.get(timerId);

			if (!current || this.disposed) {
				return;
			}

			current.runCount++;

			if (repeat) {
				current.nextRunAt = Date.now() + normalizedDelay;
			} else {
				this.timers.delete(timerId);
			}

			const outcome = onFire(timerId, timerName);
			this.handleExecutionOutcome(scriptId, outcome, `timer:${timerName}`);

			// Also notify any TIMER event listeners on this script
			this.dispatchEvent("TIMER", {
				type: "TIMER",
				timestamp: Date.now(),
				timerId,
				timerName,
			});
		};

		const handle = repeat
			? setInterval(fire, normalizedDelay)
			: setTimeout(fire, normalizedDelay);

		this.timers.set(timerId, {
			id: timerId,
			scriptId,
			scriptName: script.name,
			name: timerName,
			intervalMs: normalizedDelay,
			repeat,
			createdAt: now,
			nextRunAt: now + normalizedDelay,
			runCount: 0,
			handle,
		});

		return timerId;
	}

	private clearScriptTimerByIdOrName(scriptId: string, idOrName: string): boolean {
		for (const timer of this.timers.values()) {
			if (timer.scriptId === scriptId && (timer.id === idOrName || timer.name === idOrName)) {
				return this.clearTimerInternal(timer.id);
			}
		}

		return false;
	}

	private clearTimerInternal(timerId: string): boolean {
		const timer = this.timers.get(timerId);

		if (!timer) {
			return false;
		}

		if (timer.repeat) {
			clearInterval(timer.handle);
		} else {
			clearTimeout(timer.handle);
		}

		this.timers.delete(timerId);
		return true;
	}

	private emitBusMessage(fromScriptId: string, topic: string, payload: unknown) {
		this.requirePermission(fromScriptId, "scripts:ipc");

		if (!topic || topic.length > 128) {
			throw new Error("Bus topic must be a non-empty string up to 128 characters");
		}

		const guard = this.recursionGuard.run("ipc", () => {
			const listeners = Array.from(this.busListeners.values());

			for (const listener of listeners) {
				if (listener.topic !== topic) {
					continue;
				}

				const targetScript = this.storage.getScript(listener.scriptId);

				if (
					!targetScript ||
					!targetScript.enabled ||
					!hasPermission(targetScript, "scripts:ipc")
				) {
					continue;
				}

				const runtime = this.runtimes.get(listener.scriptId);

				if (!runtime || runtime.isDisposed()) {
					continue;
				}

				const outcome = runtime.invokeBusListener(
					listener.id,
					topic,
					payload,
					fromScriptId
				);
				this.handleExecutionOutcome(listener.scriptId, outcome, `bus:${topic}`);
			}
		});

		if (!guard.executed) {
			const script = this.storage.getScript(fromScriptId);
			this.appendLog(
				fromScriptId,
				script?.name ?? fromScriptId,
				"audit",
				`IPC recursion depth limit reached on topic "${topic}"`
			);
			throw new Error("IPC recursion depth limit reached");
		}
	}

	private handleExecutionOutcome(
		scriptId: string,
		outcome: SandboxExecutionOutcome,
		context: string
	) {
		const script = this.storage.getScript(scriptId);

		if (!script) {
			return;
		}

		if (outcome.ok) {
			if (script.consecutiveErrors > 0) {
				this.storage.saveScript({
					...script,
					consecutiveErrors: 0,
				});
			}

			return;
		}

		const errorText = outcome.error || "Unknown script error";
		const consecutiveErrors = script.consecutiveErrors + 1;
		const shouldAutoDisable =
			Boolean(outcome.isOom) || consecutiveErrors >= this.maxConsecutiveErrors;

		this.appendLog(script.id, script.name, "error", `[${context}] ${errorText}`, {
			context,
			isOom: outcome.isOom,
			isTimeout: outcome.isTimeout,
			consecutiveErrors,
		});

		const updated: ScriptRecord = {
			...script,
			lastError: errorText,
			consecutiveErrors,
			enabled: shouldAutoDisable ? false : script.enabled,
			autoDisabled: shouldAutoDisable ? true : script.autoDisabled,
			updatedAt: Date.now(),
		};

		this.storage.saveScript(updated);

		if (shouldAutoDisable) {
			this.stopScriptRuntime(script.id);
			this.appendLog(
				script.id,
				script.name,
				"audit",
				outcome.isOom
					? "Script auto-disabled after exceeding memory limit"
					: `Script auto-disabled after ${consecutiveErrors} consecutive errors`,
				{consecutiveErrors, isOom: outcome.isOom}
			);
		}
	}

	private emitToClient(event: string, payload: unknown) {
		if (typeof this.client.emit === "function") {
			this.client.emit(event, payload);
		}
	}

	private openScriptDialog(scriptId: string, rawSpec: unknown): string {
		const script = this.requirePermission(scriptId, "ui:dialogs");

		if (this.dialogs.size >= MAX_OPEN_DIALOGS_PER_USER) {
			throw new Error(`Maximum open dialogs per user (${MAX_OPEN_DIALOGS_PER_USER}) reached`);
		}

		const spec = sanitizeDialogSpec(rawSpec);
		const now = Date.now();
		const dialogId = crypto.randomUUID();
		const definition: ScriptDialogDefinition = {
			dialogId,
			scriptId: script.id,
			scriptName: script.name,
			title: spec.title,
			mode: spec.mode ?? "modal",
			width: spec.width ?? "md",
			controls: spec.controls,
			createdAt: now,
			updatedAt: now,
		};

		this.dialogs.set(dialogId, definition);
		this.emitToClient("scripts:dialog:open", definition);
		this.emitToClient("scripts:dialogs", this.listDialogs());

		return dialogId;
	}

	private updateScriptDialog(scriptId: string, dialogId: string, rawPatch: unknown): boolean {
		this.requirePermission(scriptId, "ui:dialogs");
		const existing = this.dialogs.get(dialogId);

		if (!existing || existing.scriptId !== scriptId) {
			return false;
		}

		const updatedSpec = sanitizeDialogPatch(rawPatch, existing);
		const updated: ScriptDialogDefinition = {
			...existing,
			title: updatedSpec.title,
			mode: updatedSpec.mode ?? existing.mode,
			width: updatedSpec.width ?? existing.width,
			controls: updatedSpec.controls,
			updatedAt: Date.now(),
		};

		this.dialogs.set(dialogId, updated);
		this.emitToClient("scripts:dialog:update", updated);
		this.emitToClient("scripts:dialogs", this.listDialogs());

		return true;
	}

	private closeScriptDialog(scriptId: string, dialogId: string): boolean {
		this.requirePermission(scriptId, "ui:dialogs");
		const existing = this.dialogs.get(dialogId);

		if (!existing || existing.scriptId !== scriptId) {
			return false;
		}

		this.dialogs.delete(dialogId);
		this.emitToClient("scripts:dialog:close", {dialogId});
		this.emitToClient("scripts:dialogs", this.listDialogs());

		return true;
	}

	private closeDialogsForScript(scriptId: string) {
		let closedAny = false;

		for (const dialog of Array.from(this.dialogs.values())) {
			if (dialog.scriptId === scriptId) {
				this.dialogs.delete(dialog.dialogId);
				this.emitToClient("scripts:dialog:close", {dialogId: dialog.dialogId});
				closedAny = true;
			}
		}

		if (closedAny) {
			this.emitToClient("scripts:dialogs", this.listDialogs());
		}
	}

	private closeAllDialogs() {
		if (this.dialogs.size === 0) {
			return;
		}

		for (const dialogId of Array.from(this.dialogs.keys())) {
			this.dialogs.delete(dialogId);
			this.emitToClient("scripts:dialog:close", {dialogId});
		}

		this.emitToClient("scripts:dialogs", []);
	}

	private sendScriptNotification(scriptId: string, rawSpec: unknown): string {
		const script = this.requirePermission(scriptId, "ui:dialogs");
		this.enforceRateLimit(scriptId, "ui:notify");

		const spec = sanitizeNotificationSpec(rawSpec);
		const payload: ScriptNotificationPayload = {
			id: crypto.randomUUID(),
			scriptId: script.id,
			scriptName: script.name,
			title: spec.title,
			body: spec.body,
			level: spec.level,
			timeoutMs: spec.timeoutMs,
			timestamp: Date.now(),
		};

		this.emitToClient("scripts:notify", payload);
		return payload.id;
	}

	private dispatchDialogEvent(scriptId: string, payload: ScriptEventPayload) {
		const guardResult = this.recursionGuard.run("event", () => {
			const listeners = Array.from(this.eventListeners.values());

			for (const listener of listeners) {
				if (listener.eventType !== "DIALOG" || listener.scriptId !== scriptId) {
					continue;
				}

				const script = this.storage.getScript(listener.scriptId);

				if (!script || !script.enabled) {
					continue;
				}

				if (!matchesEventFilter(listener.filter, payload)) {
					continue;
				}

				const runtime = this.runtimes.get(listener.scriptId);

				if (!runtime || runtime.isDisposed()) {
					continue;
				}

				const outcome = runtime.invokeEventListener(listener.id, payload);
				this.handleExecutionOutcome(
					listener.scriptId,
					outcome,
					`dialog:${payload.kind || "event"}`
				);
			}
		});

		if (!guardResult.executed) {
			this.appendLog("system", "System", "audit", "Recursion depth limit reached for DIALOG");
		}
	}

	private appendLog(
		scriptId: string,
		scriptName: string,
		level: ScriptLogLevel,
		message: string,
		details?: Record<string, unknown>
	) {
		this.logs.push({
			id: crypto.randomUUID(),
			timestamp: Date.now(),
			scriptId,
			scriptName,
			level,
			message,
			details,
		});

		if (this.logs.length > MAX_LOG_ENTRIES) {
			this.logs.splice(0, this.logs.length - MAX_LOG_ENTRIES);
		}
	}

	private executeScriptHttpRequest(scriptId: string, rawOpts: unknown): string {
		const script = this.requirePermission(scriptId, "net:http");
		this.httpClient.checkRateLimit(scriptId);
		const sanitized = sanitizeHttpRequestOptions(rawOpts);
		const requestId = crypto.randomUUID();

		this.appendLog(
			script.id,
			script.name,
			"audit",
			"HTTP " + sanitized.method + " " + sanitized.url.origin + sanitized.url.pathname,
			{requestId, tag: sanitized.tag}
		);

		void this.httpClient.execute(requestId, sanitized).then((response) => {
			if (this.disposed) {
				return;
			}

			if (response.error) {
				this.appendLog(
					script.id,
					script.name,
					"warn",
					"HTTP request " + requestId + " failed: " + response.error,
					{requestId, tag: response.tag}
				);
			}

			const payload: ScriptEventPayload = {
				type: "HTTP_RESPONSE",
				timestamp: Date.now(),
				requestId: response.requestId,
				tag: response.tag,
				ok: response.ok,
				status: response.status,
				headers: response.headers,
				body: response.body,
				error: response.error,
			};

			this.dispatchEventToScript(scriptId, payload);
		});

		return requestId;
	}

	private dispatchEventToScript(scriptId: string, payload: ScriptEventPayload): void {
		this.recursionGuard.run("event", () => {
			const listeners = Array.from(this.eventListeners.values());

			for (const listener of listeners) {
				if (listener.scriptId !== scriptId || listener.eventType !== payload.type) {
					continue;
				}

				const script = this.storage.getScript(listener.scriptId);

				if (!script || !script.enabled) {
					continue;
				}

				if (!matchesEventFilter(listener.filter, payload)) {
					continue;
				}

				const runtime = this.runtimes.get(listener.scriptId);

				if (!runtime) {
					continue;
				}

				if (runtime.isDisposed()) {
					continue;
				}

				const outcome = runtime.invokeEventListener(listener.id, payload);
				this.handleExecutionOutcome(listener.scriptId, outcome, "http:response");
			}
		});
	}
}
