import {
	getQuickJS,
	QuickJSContext,
	QuickJSHandle,
	QuickJSRuntime,
	QuickJSWASMModule,
	shouldInterruptAfterDeadline,
} from "quickjs-emscripten";
import {
	ALL_SCRIPT_EVENT_TYPES,
	ScriptEventFilter,
	ScriptEventPayload,
	ScriptEventType,
	ScriptLogLevel,
	ScriptPermission,
	ScriptValidationResult,
} from "../../../shared/types/scripting";
import {MAX_SCRIPT_CODE_BYTES} from "./storage";

export const DEFAULT_MEMORY_LIMIT_BYTES = 8 * 1024 * 1024;
export const MAX_MEMORY_LIMIT_BYTES = 16 * 1024 * 1024;
export const DEFAULT_MAX_STACK_BYTES = 512 * 1024;
export const DEFAULT_TIMEOUT_MS = 500;
export const MAX_TIMEOUT_MS = 2000;

const MAX_MARSHAL_DEPTH = 8;
const MAX_MARSHAL_KEYS = 200;
const MAX_MARSHAL_STRING_LEN = 16 * 1024;
const MAX_PENDING_JOBS = 100;

const VALID_EVENT_TYPES = new Set<string>(ALL_SCRIPT_EVENT_TYPES);

let quickJSPromise: Promise<QuickJSWASMModule> | null = null;

export function getQuickJSModule(): Promise<QuickJSWASMModule> {
	if (!quickJSPromise) {
		quickJSPromise = getQuickJS();
	}

	return quickJSPromise;
}

export function sanitizeValue(value: unknown, depth = 0): unknown {
	if (value === null || value === undefined) {
		return value === undefined ? null : null;
	}

	const t = typeof value;

	if (t === "boolean") {
		return value;
	}

	if (t === "number") {
		return Number.isFinite(value) ? value : null;
	}

	if (t === "string") {
		return (value as string).length > MAX_MARSHAL_STRING_LEN
			? (value as string).slice(0, MAX_MARSHAL_STRING_LEN)
			: value;
	}

	if (depth >= MAX_MARSHAL_DEPTH) {
		return "[MaxDepth]";
	}

	if (Array.isArray(value)) {
		const limit = Math.min(value.length, MAX_MARSHAL_KEYS);
		const out: unknown[] = [];

		for (let i = 0; i < limit; i++) {
			out.push(sanitizeValue(value[i], depth + 1));
		}

		return out;
	}

	if (t === "object") {
		const out: Record<string, unknown> = {};
		const entries = Object.entries(value as Record<string, unknown>);
		const limit = Math.min(entries.length, MAX_MARSHAL_KEYS);

		for (let i = 0; i < limit; i++) {
			const [k, v] = entries[i];

			if (k === "__proto__" || k === "constructor" || k === "prototype") {
				continue;
			}

			if (typeof v === "function" || typeof v === "symbol") {
				continue;
			}

			out[k] = sanitizeValue(v, depth + 1);
		}

		return out;
	}

	return String(value);
}

function toQuickJSHandle(vm: QuickJSContext, value: unknown, depth = 0): QuickJSHandle {
	if (value === undefined) {
		return vm.undefined;
	}

	if (value === null) {
		return vm.null;
	}

	const t = typeof value;

	if (t === "boolean") {
		return value ? vm.true : vm.false;
	}

	if (t === "number") {
		return vm.newNumber(Number.isFinite(value as number) ? (value as number) : 0);
	}

	if (t === "string") {
		const str =
			(value as string).length > MAX_MARSHAL_STRING_LEN
				? (value as string).slice(0, MAX_MARSHAL_STRING_LEN)
				: (value as string);
		return vm.newString(str);
	}

	if (depth >= MAX_MARSHAL_DEPTH) {
		return vm.newString("[MaxDepth]");
	}

	if (Array.isArray(value)) {
		const arr = vm.newArray();
		const limit = Math.min(value.length, MAX_MARSHAL_KEYS);

		try {
			for (let i = 0; i < limit; i++) {
				const itemHandle = toQuickJSHandle(vm, value[i], depth + 1);

				try {
					vm.setProp(arr, i, itemHandle);
				} finally {
					itemHandle.dispose();
				}
			}

			return arr;
		} catch (err) {
			arr.dispose();
			throw err;
		}
	}

	if (t === "object") {
		const obj = vm.newObject();
		const entries = Object.entries(value as Record<string, unknown>);
		const limit = Math.min(entries.length, MAX_MARSHAL_KEYS);

		try {
			for (let i = 0; i < limit; i++) {
				const [k, v] = entries[i];

				if (k === "__proto__" || k === "constructor" || k === "prototype") {
					continue;
				}

				if (typeof v === "function" || typeof v === "symbol") {
					continue;
				}

				const valHandle = toQuickJSHandle(vm, v, depth + 1);

				try {
					vm.setProp(obj, k, valHandle);
				} finally {
					valHandle.dispose();
				}
			}

			return obj;
		} catch (err) {
			obj.dispose();
			throw err;
		}
	}

	return vm.newString(String(value));
}

function formatQuickJSError(
	vm: QuickJSContext,
	errHandle: QuickJSHandle
): {
	message: string;
	isOom: boolean;
	isTimeout: boolean;
} {
	const dumped = vm.dump(errHandle);

	if (dumped && typeof dumped === "object") {
		const name = typeof dumped.name === "string" ? dumped.name : "Error";
		const msg = typeof dumped.message === "string" ? dumped.message : String(dumped);
		const combined = `${name}: ${msg}`;
		return {
			message: combined,
			isOom: /out of memory/i.test(combined),
			isTimeout: /interrupted/i.test(combined),
		};
	}

	const text = String(dumped);
	return {
		message: text,
		isOom: /out of memory/i.test(text),
		isTimeout: /interrupted/i.test(text),
	};
}

export async function validateScriptCode(code: string): Promise<ScriptValidationResult> {
	const errors: ScriptValidationResult["errors"] = [];
	const warnings: string[] = [];

	if (typeof code !== "string") {
		return {
			valid: false,
			errors: [{message: "Script code must be a string"}],
			warnings,
		};
	}

	if (Buffer.byteLength(code, "utf8") > MAX_SCRIPT_CODE_BYTES) {
		return {
			valid: false,
			errors: [
				{
					message: `Script exceeds maximum size of ${MAX_SCRIPT_CODE_BYTES} bytes`,
				},
			],
			warnings,
		};
	}

	if (code.trim().length === 0) {
		warnings.push("Script is empty");
		return {valid: true, errors, warnings};
	}

	if (/\b(require|process|child_process)\b/.test(code)) {
		warnings.push(
			"Node.js globals (require, process, child_process) are not available in the sandbox"
		);
	}

	const QuickJS = await getQuickJSModule();
	const runtime = QuickJS.newRuntime();
	runtime.setMemoryLimit(4 * 1024 * 1024);
	runtime.setMaxStackSize(DEFAULT_MAX_STACK_BYTES);
	runtime.setInterruptHandler(shouldInterruptAfterDeadline(Date.now() + 250));

	const vm = runtime.newContext();

	try {
		const codeHandle = vm.newString(code);
		const fnCtor = vm.getProp(vm.global, "Function");

		try {
			const res = vm.callFunction(fnCtor, vm.undefined, codeHandle);

			if (res.error) {
				const dumped = vm.dump(res.error);
				res.error.dispose();
				errors.push({
					message:
						dumped && typeof dumped === "object" && typeof dumped.message === "string"
							? dumped.message
							: String(dumped),
					line:
						dumped &&
						typeof dumped === "object" &&
						typeof dumped.lineNumber === "number"
							? dumped.lineNumber
							: undefined,
				});
			} else {
				res.value.dispose();
			}
		} finally {
			codeHandle.dispose();
			fnCtor.dispose();
		}
	} finally {
		runtime.removeInterruptHandler();
		vm.dispose();
		runtime.dispose();
	}

	return {
		valid: errors.length === 0,
		errors,
		warnings,
	};
}

export type SandboxExecutionOutcome = {
	ok: boolean;
	error?: string;
	isOom?: boolean;
	isTimeout?: boolean;
};

export type SandboxHostBridge = {
	scriptId: string;
	scriptName: string;
	permissions: ScriptPermission[];
	onLog: (level: ScriptLogLevel, message: string, details?: Record<string, unknown>) => void;
	ircSay: (network: string, target: string, message: string) => void;
	ircAction: (network: string, target: string, message: string) => void;
	ircNotice: (network: string, target: string, message: string) => void;
	ircCommand: (network: string, target: string, commandLine: string) => void;
	ircRaw: (network: string, rawLine: string) => void;
	ircGetNetworks: () => unknown;
	varsGet: (key: string) => unknown;
	varsSet: (key: string, value: unknown) => void;
	varsDelete: (key: string) => boolean;
	varsKeys: () => string[];
	timerCreate: (
		name: string,
		delayMs: number,
		repeat: boolean,
		onFire: (timerId: string, timerName: string) => SandboxExecutionOutcome
	) => string;
	timerClear: (idOrName: string) => boolean;
	timerList: () => unknown;
	busEmit: (topic: string, payload: unknown) => void;
	uiOpenDialog: (spec: unknown) => string;
	uiUpdateDialog: (dialogId: string, patch: unknown) => boolean;
	uiCloseDialog: (dialogId: string) => boolean;
	uiNotify: (spec: unknown) => string;
	httpRequest: (opts: unknown) => string;
	onRegisterEvent: (
		listenerId: string,
		eventType: ScriptEventType,
		filter?: ScriptEventFilter
	) => void;
	onUnregisterEvent: (listenerId: string) => void;
	onRegisterBus: (subId: string, topic: string) => void;
	onUnregisterBus: (subId: string) => void;
};

export type SandboxLimits = {
	memoryLimitBytes?: number;
	maxStackSizeBytes?: number;
	timeoutMs?: number;
};

export class ScriptSandboxInstance {
	private runtime: QuickJSRuntime | null = null;
	private vm: QuickJSContext | null = null;
	private disposed = false;

	private readonly memoryLimitBytes: number;
	private readonly maxStackSizeBytes: number;
	private readonly timeoutMs: number;
	private readonly bridge: SandboxHostBridge;

	private readonly eventCallbacks = new Map<string, QuickJSHandle>();
	private readonly timerCallbacks = new Map<string, QuickJSHandle>();
	private readonly busCallbacks = new Map<string, QuickJSHandle>();
	private nextCallbackSeq = 1;

	constructor(bridge: SandboxHostBridge, limits: SandboxLimits = {}) {
		this.bridge = bridge;
		this.memoryLimitBytes = Math.min(
			MAX_MEMORY_LIMIT_BYTES,
			Math.max(1024 * 1024, limits.memoryLimitBytes ?? DEFAULT_MEMORY_LIMIT_BYTES)
		);
		this.maxStackSizeBytes = Math.max(
			64 * 1024,
			limits.maxStackSizeBytes ?? DEFAULT_MAX_STACK_BYTES
		);
		this.timeoutMs = Math.min(
			MAX_TIMEOUT_MS,
			Math.max(50, limits.timeoutMs ?? DEFAULT_TIMEOUT_MS)
		);
	}

	isDisposed(): boolean {
		return this.disposed;
	}

	async load(code: string): Promise<SandboxExecutionOutcome> {
		if (this.disposed) {
			return {ok: false, error: "Sandbox instance is disposed"};
		}

		const QuickJS = await getQuickJSModule();

		if (this.disposed) {
			return {ok: false, error: "Sandbox instance was disposed during initialization"};
		}

		this.runtime = QuickJS.newRuntime();
		this.runtime.setMemoryLimit(this.memoryLimitBytes);
		this.runtime.setMaxStackSize(this.maxStackSizeBytes);
		this.vm = this.runtime.newContext();

		this.installLoungeApi(this.vm);

		return this.runWithDeadline(() => {
			if (!this.vm) {
				return {ok: false, error: "Sandbox context unavailable"};
			}

			const result = this.vm.evalCode(code, `script:${this.bridge.scriptId}.js`);

			if (result.error) {
				const formatted = formatQuickJSError(this.vm, result.error);
				result.error.dispose();
				return {
					ok: false,
					error: formatted.message,
					isOom: formatted.isOom,
					isTimeout: formatted.isTimeout,
				};
			}

			result.value.dispose();
			return {ok: true};
		});
	}

	invokeEventListener(listenerId: string, payload: ScriptEventPayload): SandboxExecutionOutcome {
		if (this.disposed || !this.vm || !this.runtime) {
			return {ok: false, error: "Sandbox is not running"};
		}

		const callback = this.eventCallbacks.get(listenerId);

		if (!callback) {
			return {ok: true};
		}

		return this.runWithDeadline(() => {
			if (!this.vm) {
				return {ok: false, error: "Sandbox context unavailable"};
			}

			const argHandle = toQuickJSHandle(this.vm, payload);

			try {
				const res = this.vm.callFunction(callback, this.vm.undefined, argHandle);

				if (res.error) {
					const formatted = formatQuickJSError(this.vm, res.error);
					res.error.dispose();
					return {
						ok: false,
						error: formatted.message,
						isOom: formatted.isOom,
						isTimeout: formatted.isTimeout,
					};
				}

				res.value.dispose();
				return {ok: true};
			} finally {
				argHandle.dispose();
			}
		});
	}

	invokeTimerCallback(
		callbackId: string,
		timerId: string,
		timerName: string,
		oneShot: boolean
	): SandboxExecutionOutcome {
		if (this.disposed || !this.vm || !this.runtime) {
			return {ok: false, error: "Sandbox is not running"};
		}

		const callback = this.timerCallbacks.get(callbackId);

		if (!callback) {
			return {ok: true};
		}

		const outcome = this.runWithDeadline(() => {
			if (!this.vm) {
				return {ok: false, error: "Sandbox context unavailable"};
			}

			const payloadHandle = toQuickJSHandle(this.vm, {
				timerId,
				timerName,
				timestamp: Date.now(),
			});

			try {
				const res = this.vm.callFunction(callback, this.vm.undefined, payloadHandle);

				if (res.error) {
					const formatted = formatQuickJSError(this.vm, res.error);
					res.error.dispose();
					return {
						ok: false,
						error: formatted.message,
						isOom: formatted.isOom,
						isTimeout: formatted.isTimeout,
					};
				}

				res.value.dispose();
				return {ok: true};
			} finally {
				payloadHandle.dispose();
			}
		});

		if (oneShot) {
			const existing = this.timerCallbacks.get(callbackId);

			if (existing) {
				existing.dispose();
				this.timerCallbacks.delete(callbackId);
			}
		}

		return outcome;
	}

	invokeBusListener(
		subId: string,
		topic: string,
		payload: unknown,
		fromScriptId: string
	): SandboxExecutionOutcome {
		if (this.disposed || !this.vm || !this.runtime) {
			return {ok: false, error: "Sandbox is not running"};
		}

		const callback = this.busCallbacks.get(subId);

		if (!callback) {
			return {ok: true};
		}

		return this.runWithDeadline(() => {
			if (!this.vm) {
				return {ok: false, error: "Sandbox context unavailable"};
			}

			const payloadHandle = toQuickJSHandle(this.vm, sanitizeValue(payload));
			const metaHandle = toQuickJSHandle(this.vm, {
				topic,
				fromScriptId,
				timestamp: Date.now(),
			});

			try {
				const res = this.vm.callFunction(
					callback,
					this.vm.undefined,
					payloadHandle,
					metaHandle
				);

				if (res.error) {
					const formatted = formatQuickJSError(this.vm, res.error);
					res.error.dispose();
					return {
						ok: false,
						error: formatted.message,
						isOom: formatted.isOom,
						isTimeout: formatted.isTimeout,
					};
				}

				res.value.dispose();
				return {ok: true};
			} finally {
				payloadHandle.dispose();
				metaHandle.dispose();
			}
		});
	}

	dispose() {
		if (this.disposed) {
			return;
		}

		this.disposed = true;

		for (const handle of this.eventCallbacks.values()) {
			handle.dispose();
		}

		this.eventCallbacks.clear();

		for (const handle of this.timerCallbacks.values()) {
			handle.dispose();
		}

		this.timerCallbacks.clear();

		for (const handle of this.busCallbacks.values()) {
			handle.dispose();
		}

		this.busCallbacks.clear();

		if (this.vm) {
			this.vm.dispose();
			this.vm = null;
		}

		if (this.runtime) {
			this.runtime.removeInterruptHandler();
			this.runtime.dispose();
			this.runtime = null;
		}
	}

	private runWithDeadline(fn: () => SandboxExecutionOutcome): SandboxExecutionOutcome {
		if (!this.runtime || !this.vm) {
			return {ok: false, error: "Sandbox not initialized"};
		}

		const deadline = Date.now() + this.timeoutMs;
		this.runtime.setInterruptHandler(shouldInterruptAfterDeadline(deadline));

		try {
			const outcome = fn();

			if (!outcome.ok || this.disposed || !this.runtime || !this.vm) {
				return outcome;
			}

			const jobsResult = this.runtime.executePendingJobs(MAX_PENDING_JOBS);

			if (jobsResult.error) {
				const formatted = formatQuickJSError(this.vm, jobsResult.error);
				jobsResult.error.dispose();
				return {
					ok: false,
					error: formatted.message,
					isOom: formatted.isOom,
					isTimeout: formatted.isTimeout,
				};
			}

			return outcome;
		} catch (err: any) {
			const msg = String(err?.message || err);
			return {
				ok: false,
				error: msg,
				isOom: /out of memory/i.test(msg),
				isTimeout: /interrupted/i.test(msg),
			};
		} finally {
			if (this.runtime) {
				this.runtime.removeInterruptHandler();
			}
		}
	}

	private installLoungeApi(vm: QuickJSContext) {
		const loungeObj = vm.newObject();

		const setFn = (
			target: QuickJSHandle,
			name: string,
			impl: (...args: QuickJSHandle[]) => QuickJSHandle | void
		) => {
			const fnHandle = vm.newFunction(name, impl);

			try {
				vm.setProp(target, name, fnHandle);
			} finally {
				fnHandle.dispose();
			}
		};

		// lounge.meta
		const metaHandle = toQuickJSHandle(vm, {
			scriptId: this.bridge.scriptId,
			scriptName: this.bridge.scriptName,
			permissions: [...this.bridge.permissions],
		});

		try {
			vm.setProp(loungeObj, "meta", metaHandle);
		} finally {
			metaHandle.dispose();
		}

		// lounge.on / lounge.off
		setFn(loungeObj, "on", (eventTypeHandle, secondHandle, thirdHandle) => {
			const rawType = eventTypeHandle ? String(vm.dump(eventTypeHandle)).toUpperCase() : "";

			if (!VALID_EVENT_TYPES.has(rawType)) {
				throw new Error(`Unknown event type: ${rawType}`);
			}

			let filter: ScriptEventFilter | undefined;
			let callbackHandle: QuickJSHandle | undefined;

			if (thirdHandle && vm.typeof(thirdHandle) === "function") {
				const rawFilter = secondHandle ? vm.dump(secondHandle) : undefined;

				if (rawFilter && typeof rawFilter === "object" && !Array.isArray(rawFilter)) {
					filter = sanitizeValue(rawFilter) as ScriptEventFilter;
				}

				callbackHandle = thirdHandle;
			} else if (secondHandle && vm.typeof(secondHandle) === "function") {
				callbackHandle = secondHandle;
			} else {
				throw new Error("lounge.on requires a callback function");
			}

			const listenerId = `ev-${this.nextCallbackSeq++}`;
			this.bridge.onRegisterEvent(listenerId, rawType as ScriptEventType, filter);
			this.eventCallbacks.set(listenerId, callbackHandle.dup());

			return vm.newString(listenerId);
		});

		setFn(loungeObj, "off", (listenerIdHandle) => {
			const listenerId = listenerIdHandle ? String(vm.dump(listenerIdHandle)) : "";
			const existing = this.eventCallbacks.get(listenerId);

			if (existing) {
				existing.dispose();
				this.eventCallbacks.delete(listenerId);
			}

			this.bridge.onUnregisterEvent(listenerId);
			return vm.true;
		});

		// lounge.irc
		const ircObj = vm.newObject();

		setFn(ircObj, "say", (netH, targetH, msgH) => {
			this.bridge.ircSay(
				netH ? String(vm.dump(netH)) : "",
				targetH ? String(vm.dump(targetH)) : "",
				msgH ? String(vm.dump(msgH)) : ""
			);
			return vm.undefined;
		});

		setFn(ircObj, "action", (netH, targetH, msgH) => {
			this.bridge.ircAction(
				netH ? String(vm.dump(netH)) : "",
				targetH ? String(vm.dump(targetH)) : "",
				msgH ? String(vm.dump(msgH)) : ""
			);
			return vm.undefined;
		});

		setFn(ircObj, "notice", (netH, targetH, msgH) => {
			this.bridge.ircNotice(
				netH ? String(vm.dump(netH)) : "",
				targetH ? String(vm.dump(targetH)) : "",
				msgH ? String(vm.dump(msgH)) : ""
			);
			return vm.undefined;
		});

		setFn(ircObj, "command", (netH, targetH, cmdH) => {
			this.bridge.ircCommand(
				netH ? String(vm.dump(netH)) : "",
				targetH ? String(vm.dump(targetH)) : "",
				cmdH ? String(vm.dump(cmdH)) : ""
			);
			return vm.undefined;
		});

		setFn(ircObj, "raw", (netH, rawH) => {
			this.bridge.ircRaw(
				netH ? String(vm.dump(netH)) : "",
				rawH ? String(vm.dump(rawH)) : ""
			);
			return vm.undefined;
		});

		setFn(ircObj, "getNetworks", () => {
			return toQuickJSHandle(vm, this.bridge.ircGetNetworks());
		});

		try {
			vm.setProp(loungeObj, "irc", ircObj);
		} finally {
			ircObj.dispose();
		}

		// lounge.vars
		const varsObj = vm.newObject();

		setFn(varsObj, "get", (keyH) => {
			const key = keyH ? String(vm.dump(keyH)) : "";
			const val = this.bridge.varsGet(key);
			return toQuickJSHandle(vm, val);
		});

		setFn(varsObj, "set", (keyH, valH) => {
			const key = keyH ? String(vm.dump(keyH)) : "";
			const val = valH ? sanitizeValue(vm.dump(valH)) : null;
			this.bridge.varsSet(key, val);
			return vm.undefined;
		});

		setFn(varsObj, "delete", (keyH) => {
			const key = keyH ? String(vm.dump(keyH)) : "";
			return this.bridge.varsDelete(key) ? vm.true : vm.false;
		});

		setFn(varsObj, "keys", () => {
			return toQuickJSHandle(vm, this.bridge.varsKeys());
		});

		try {
			vm.setProp(loungeObj, "vars", varsObj);
		} finally {
			varsObj.dispose();
		}

		// lounge.timers
		const timersObj = vm.newObject();

		const registerTimer = (
			repeat: boolean,
			firstH?: QuickJSHandle,
			secondH?: QuickJSHandle,
			thirdH?: QuickJSHandle
		) => {
			let name: string;
			let delayMs: number;
			let callbackHandle: QuickJSHandle | undefined;

			if (thirdH && vm.typeof(thirdH) === "function") {
				name = firstH ? String(vm.dump(firstH)) : "";
				delayMs = secondH ? Number(vm.dump(secondH)) : 0;
				callbackHandle = thirdH;
			} else if (secondH && vm.typeof(secondH) === "function") {
				name = `timer-${this.nextCallbackSeq}`;
				delayMs = firstH ? Number(vm.dump(firstH)) : 0;
				callbackHandle = secondH;
			} else {
				throw new Error("Timer requires a callback function");
			}

			const callbackId = `tm-${this.nextCallbackSeq++}`;
			this.timerCallbacks.set(callbackId, callbackHandle.dup());

			try {
				const timerId = this.bridge.timerCreate(name, delayMs, repeat, (tId, tName) => {
					return this.invokeTimerCallback(callbackId, tId, tName, !repeat);
				});
				return vm.newString(timerId);
			} catch (err) {
				const stored = this.timerCallbacks.get(callbackId);

				if (stored) {
					stored.dispose();
					this.timerCallbacks.delete(callbackId);
				}

				throw err;
			}
		};

		setFn(timersObj, "setTimeout", (a, b, c) => registerTimer(false, a, b, c));
		setFn(timersObj, "setInterval", (a, b, c) => registerTimer(true, a, b, c));
		setFn(timersObj, "clear", (idOrNameH) => {
			const idOrName = idOrNameH ? String(vm.dump(idOrNameH)) : "";
			return this.bridge.timerClear(idOrName) ? vm.true : vm.false;
		});
		setFn(timersObj, "list", () => {
			return toQuickJSHandle(vm, this.bridge.timerList());
		});

		try {
			vm.setProp(loungeObj, "timers", timersObj);
		} finally {
			timersObj.dispose();
		}

		// lounge.bus
		const busObj = vm.newObject();

		setFn(busObj, "on", (topicH, cbH) => {
			const topic = topicH ? String(vm.dump(topicH)) : "";

			if (!topic) {
				throw new Error("lounge.bus.on requires a non-empty topic");
			}

			if (!cbH || vm.typeof(cbH) !== "function") {
				throw new Error("lounge.bus.on requires a callback function");
			}

			const subId = `bus-${this.nextCallbackSeq++}`;
			this.bridge.onRegisterBus(subId, topic);
			this.busCallbacks.set(subId, cbH.dup());
			return vm.newString(subId);
		});

		setFn(busObj, "off", (subIdH) => {
			const subId = subIdH ? String(vm.dump(subIdH)) : "";
			const existing = this.busCallbacks.get(subId);

			if (existing) {
				existing.dispose();
				this.busCallbacks.delete(subId);
			}

			this.bridge.onUnregisterBus(subId);
			return vm.true;
		});

		setFn(busObj, "emit", (topicH, payloadH) => {
			const topic = topicH ? String(vm.dump(topicH)) : "";
			const payload = payloadH ? sanitizeValue(vm.dump(payloadH)) : null;
			this.bridge.busEmit(topic, payload);
			return vm.undefined;
		});

		try {
			vm.setProp(loungeObj, "bus", busObj);
		} finally {
			busObj.dispose();
		}

		// lounge.log
		const logObj = vm.newObject();
		const logLevels: ("debug" | "info" | "warn" | "error")[] = [
			"debug",
			"info",
			"warn",
			"error",
		];

		for (const level of logLevels) {
			setFn(logObj, level, (...args) => {
				const parts = args.map((arg) => {
					const dumped = vm.dump(arg);
					return typeof dumped === "string"
						? dumped
						: JSON.stringify(sanitizeValue(dumped));
				});
				this.bridge.onLog(level, parts.join(" ").slice(0, 2000));
				return vm.undefined;
			});
		}

		try {
			vm.setProp(loungeObj, "log", logObj);
		} finally {
			logObj.dispose();
		}

		// lounge.ui
		const uiObj = vm.newObject();

		setFn(uiObj, "openDialog", (specH) => {
			const spec = specH ? sanitizeValue(vm.dump(specH)) : null;
			const dialogId = this.bridge.uiOpenDialog(spec);
			return vm.newString(dialogId);
		});

		setFn(uiObj, "updateDialog", (idH, patchH) => {
			const dialogId = idH ? String(vm.dump(idH)) : "";
			const patch = patchH ? sanitizeValue(vm.dump(patchH)) : null;
			return this.bridge.uiUpdateDialog(dialogId, patch) ? vm.true : vm.false;
		});

		setFn(uiObj, "closeDialog", (idH) => {
			const dialogId = idH ? String(vm.dump(idH)) : "";
			return this.bridge.uiCloseDialog(dialogId) ? vm.true : vm.false;
		});

		setFn(uiObj, "notify", (specH) => {
			const spec = specH ? sanitizeValue(vm.dump(specH)) : null;
			const notifId = this.bridge.uiNotify(spec);
			return vm.newString(notifId);
		});

		try {
			vm.setProp(loungeObj, "ui", uiObj);
		} finally {
			uiObj.dispose();
		}

		// lounge.http (SSRF-protected async HTTPS client; results delivered via HTTP_RESPONSE event)
		const httpObj = vm.newObject();

		setFn(httpObj, "request", (optsH) => {
			const opts = optsH ? sanitizeValue(vm.dump(optsH)) : null;
			const reqId = this.bridge.httpRequest(opts);
			return vm.newString(reqId);
		});

		setFn(httpObj, "get", (urlH, optsH) => {
			const url = urlH ? String(vm.dump(urlH)) : "";
			const extra = optsH ? sanitizeValue(vm.dump(optsH)) : {};
			const opts =
				extra && typeof extra === "object"
					? {...(extra as Record<string, unknown>), url, method: "GET"}
					: {url, method: "GET"};
			const reqId = this.bridge.httpRequest(opts);
			return vm.newString(reqId);
		});

		setFn(httpObj, "post", (urlH, bodyH, optsH) => {
			const url = urlH ? String(vm.dump(urlH)) : "";
			const body = bodyH !== undefined ? sanitizeValue(vm.dump(bodyH)) : undefined;
			const extra = optsH ? sanitizeValue(vm.dump(optsH)) : {};
			const opts =
				extra && typeof extra === "object"
					? {...(extra as Record<string, unknown>), url, method: "POST", body}
					: {url, method: "POST", body};
			const reqId = this.bridge.httpRequest(opts);
			return vm.newString(reqId);
		});

		try {
			vm.setProp(loungeObj, "http", httpObj);
		} finally {
			httpObj.dispose();
		}

		// Attach frozen lounge global
		try {
			vm.setProp(vm.global, "lounge", loungeObj);
		} finally {
			loungeObj.dispose();
		}

		const freezeRes = vm.evalCode(
			"(function(){ Object.freeze(lounge.meta); Object.freeze(lounge.irc); Object.freeze(lounge.vars); Object.freeze(lounge.timers); Object.freeze(lounge.bus); Object.freeze(lounge.log); Object.freeze(lounge.ui); Object.freeze(lounge); })();"
		);

		if (freezeRes.error) {
			freezeRes.error.dispose();
		} else {
			freezeRes.value.dispose();
		}
	}
}
