import crypto from "crypto";
import fs from "fs";
import path from "path";
import Config from "../../config";
import log from "../../log";
import {ScriptRecord, ScriptVariableEntry} from "../../../shared/types/scripting";
import {normalizePermissions} from "./permissions";

export const MAX_SCRIPTS_PER_USER = 50;
export const MAX_SCRIPT_CODE_BYTES = 128 * 1024;
export const MAX_SCRIPT_NAME_LENGTH = 80;
export const MAX_SCRIPT_DESCRIPTION_LENGTH = 300;

export const MAX_VARIABLES_PER_USER = 200;
export const MAX_VARIABLE_KEY_LENGTH = 128;
export const MAX_VARIABLE_VALUE_BYTES = 16 * 1024;
export const MAX_TOTAL_VARIABLES_BYTES = 256 * 1024;

export type ScriptStorageOptions = {
	baseDir?: string;
	persistToDisk?: boolean;
};

type PersistedScriptsFile = {
	version: 1;
	scripts: ScriptRecord[];
};

type PersistedVariablesFile = {
	version: 1;
	variables: Record<string, {value: unknown; updatedAt: number}>;
};

const FORBIDDEN_VARIABLE_KEYS = new Set(["__proto__", "constructor", "prototype"]);
const SAFE_USER_KEY_REGEX = /^[a-zA-Z0-9._-]{1,64}$/;

export function resolveSafeUserDirectory(baseDir: string, userName: string): string {
	const resolvedBase = path.resolve(baseDir);
	let folderName: string;

	if (
		SAFE_USER_KEY_REGEX.test(userName) &&
		userName !== "." &&
		userName !== ".." &&
		!userName.includes("..")
	) {
		folderName = userName;
	} else {
		const hash = crypto.createHash("sha256").update(userName).digest("hex").slice(0, 32);
		folderName = `user-${hash}`;
	}

	const resolvedTarget = path.resolve(resolvedBase, folderName);

	if (resolvedTarget !== resolvedBase && !resolvedTarget.startsWith(resolvedBase + path.sep)) {
		throw new Error("Resolved user scripting storage path escapes base directory");
	}

	return resolvedTarget;
}

function atomicWriteJson(filePath: string, payload: unknown) {
	const dir = path.dirname(filePath);
	fs.mkdirSync(dir, {recursive: true, mode: 0o700});

	const tempPath = `${filePath}.tmp.${process.pid}.${crypto.randomBytes(6).toString("hex")}`;
	const serialized = JSON.stringify(payload, null, 2);

	fs.writeFileSync(tempPath, serialized, {encoding: "utf8", mode: 0o600});
	fs.renameSync(tempPath, filePath);
}

function readJsonFile<T>(filePath: string): T | null {
	if (!fs.existsSync(filePath)) {
		return null;
	}

	try {
		const raw = fs.readFileSync(filePath, "utf8");
		return JSON.parse(raw) as T;
	} catch (err: any) {
		log.error(
			`Failed to read scripting storage file ${filePath}: ${String(err?.message || err)}`
		);
		return null;
	}
}

export class ScriptStorage {
	private readonly userName: string;
	private readonly persistToDisk: boolean;
	private readonly userDir: string | null;

	private scripts = new Map<string, ScriptRecord>();
	private variables = new Map<string, ScriptVariableEntry>();

	constructor(userName: string | undefined, options: ScriptStorageOptions = {}) {
		this.userName = userName || "";
		const canPersist =
			options.persistToDisk !== undefined
				? options.persistToDisk
				: !Config.values.public && Boolean(userName);

		this.persistToDisk = canPersist && Boolean(this.userName);

		if (this.persistToDisk) {
			const baseDir = options.baseDir || path.join(Config.getHomePath(), "scripts");
			this.userDir = resolveSafeUserDirectory(baseDir, this.userName);
		} else {
			this.userDir = null;
		}
	}

	getUserDirectory(): string | null {
		return this.userDir;
	}

	load() {
		this.scripts.clear();
		this.variables.clear();

		if (!this.persistToDisk || !this.userDir) {
			return;
		}

		const scriptsFile = readJsonFile<PersistedScriptsFile>(
			path.join(this.userDir, "scripts.json")
		);

		if (scriptsFile && Array.isArray(scriptsFile.scripts)) {
			for (const entry of scriptsFile.scripts) {
				if (
					!entry ||
					typeof entry.id !== "string" ||
					typeof entry.name !== "string" ||
					typeof entry.code !== "string"
				) {
					continue;
				}

				const record: ScriptRecord = {
					id: entry.id,
					name: entry.name.slice(0, MAX_SCRIPT_NAME_LENGTH),
					description:
						typeof entry.description === "string"
							? entry.description.slice(0, MAX_SCRIPT_DESCRIPTION_LENGTH)
							: "",
					code: entry.code,
					enabled: Boolean(entry.enabled),
					permissions: normalizePermissions(entry.permissions),
					createdAt: typeof entry.createdAt === "number" ? entry.createdAt : Date.now(),
					updatedAt: typeof entry.updatedAt === "number" ? entry.updatedAt : Date.now(),
					lastError: typeof entry.lastError === "string" ? entry.lastError : undefined,
					consecutiveErrors:
						typeof entry.consecutiveErrors === "number" ? entry.consecutiveErrors : 0,
					autoDisabled: Boolean(entry.autoDisabled),
				};

				this.scripts.set(record.id, record);
			}
		}

		const varsFile = readJsonFile<PersistedVariablesFile>(
			path.join(this.userDir, "variables.json")
		);

		if (varsFile && varsFile.variables && typeof varsFile.variables === "object") {
			for (const [key, item] of Object.entries(varsFile.variables)) {
				if (
					typeof key !== "string" ||
					key.length === 0 ||
					key.length > MAX_VARIABLE_KEY_LENGTH ||
					!item ||
					typeof item !== "object"
				) {
					continue;
				}

				this.variables.set(key, {
					key,
					value: item.value,
					updatedAt: typeof item.updatedAt === "number" ? item.updatedAt : Date.now(),
				});
			}
		}
	}

	listScripts(): ScriptRecord[] {
		return Array.from(this.scripts.values()).map((script) => ({
			...script,
			permissions: [...script.permissions],
		}));
	}

	getScript(id: string): ScriptRecord | undefined {
		const found = this.scripts.get(id);

		if (!found) {
			return undefined;
		}

		return {
			...found,
			permissions: [...found.permissions],
		};
	}

	saveScript(record: ScriptRecord): ScriptRecord {
		if (!this.scripts.has(record.id) && this.scripts.size >= MAX_SCRIPTS_PER_USER) {
			throw new Error(`Maximum number of scripts (${MAX_SCRIPTS_PER_USER}) reached`);
		}

		if (Buffer.byteLength(record.code, "utf8") > MAX_SCRIPT_CODE_BYTES) {
			throw new Error(`Script size exceeds maximum allowed (${MAX_SCRIPT_CODE_BYTES} bytes)`);
		}

		const copy: ScriptRecord = {
			...record,
			permissions: normalizePermissions(record.permissions),
		};

		this.scripts.set(copy.id, copy);
		this.persistScripts();

		return {
			...copy,
			permissions: [...copy.permissions],
		};
	}

	deleteScript(id: string): boolean {
		const deleted = this.scripts.delete(id);

		if (deleted) {
			this.persistScripts();
		}

		return deleted;
	}

	listVariables(): ScriptVariableEntry[] {
		return Array.from(this.variables.values()).map((entry) => ({...entry}));
	}

	getVariableKeys(): string[] {
		return Array.from(this.variables.keys());
	}

	getVariable(key: string): unknown {
		return this.variables.get(key)?.value;
	}

	setVariable(key: string, value: unknown): ScriptVariableEntry {
		if (typeof key !== "string" || key.length === 0 || key.length > MAX_VARIABLE_KEY_LENGTH) {
			throw new Error(
				`Variable key must be a non-empty string up to ${MAX_VARIABLE_KEY_LENGTH} characters`
			);
		}

		if (FORBIDDEN_VARIABLE_KEYS.has(key)) {
			throw new Error("Forbidden variable key: " + key);
		}

		if (!this.variables.has(key) && this.variables.size >= MAX_VARIABLES_PER_USER) {
			throw new Error(`Maximum number of variables (${MAX_VARIABLES_PER_USER}) reached`);
		}

		let normalizedValue: unknown;
		let serialized: string;

		try {
			serialized = JSON.stringify(value === undefined ? null : value);
			normalizedValue = JSON.parse(serialized);
		} catch {
			throw new Error("Variable value must be JSON-serializable");
		}

		if (Buffer.byteLength(serialized, "utf8") > MAX_VARIABLE_VALUE_BYTES) {
			throw new Error(
				`Variable value exceeds maximum size (${MAX_VARIABLE_VALUE_BYTES} bytes)`
			);
		}

		let totalBytes = Buffer.byteLength(key, "utf8") + Buffer.byteLength(serialized, "utf8");

		for (const [existingKey, existingEntry] of this.variables.entries()) {
			if (existingKey === key) {
				continue;
			}

			totalBytes +=
				Buffer.byteLength(existingKey, "utf8") +
				Buffer.byteLength(JSON.stringify(existingEntry.value), "utf8");
		}

		if (totalBytes > MAX_TOTAL_VARIABLES_BYTES) {
			throw new Error(
				`Total variable storage exceeds user quota (${MAX_TOTAL_VARIABLES_BYTES} bytes)`
			);
		}

		const entry: ScriptVariableEntry = {
			key,
			value: normalizedValue,
			updatedAt: Date.now(),
		};

		this.variables.set(key, entry);
		this.persistVariables();

		return {...entry};
	}

	deleteVariable(key: string): boolean {
		const deleted = this.variables.delete(key);

		if (deleted) {
			this.persistVariables();
		}

		return deleted;
	}

	private persistScripts() {
		if (!this.persistToDisk || !this.userDir) {
			return;
		}

		const payload: PersistedScriptsFile = {
			version: 1,
			scripts: Array.from(this.scripts.values()),
		};

		atomicWriteJson(path.join(this.userDir, "scripts.json"), payload);
	}

	private persistVariables() {
		if (!this.persistToDisk || !this.userDir) {
			return;
		}

		const variablesObj: Record<string, {value: unknown; updatedAt: number}> =
			Object.create(null);

		for (const [key, entry] of this.variables.entries()) {
			variablesObj[key] = {
				value: entry.value,
				updatedAt: entry.updatedAt,
			};
		}

		const payload: PersistedVariablesFile = {
			version: 1,
			variables: variablesObj,
		};

		atomicWriteJson(path.join(this.userDir, "variables.json"), payload);
	}
}
