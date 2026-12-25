import {reactive} from "vue";
import socket from "./socket";
import {
	ScriptLogEntry,
	ScriptLogLevel,
	ScriptRecord,
	ScriptSaveInput,
	ScriptTimerSummary,
	ScriptValidationResult,
	ScriptVariableEntry,
} from "../../shared/types/scripting";

export type ScriptsSaveResponse = {
	script?: ScriptRecord;
	validation: ScriptValidationResult;
	error?: string;
};

export const scriptsState = reactive({
	scripts: [] as ScriptRecord[],
	logs: [] as ScriptLogEntry[],
	variables: [] as ScriptVariableEntry[],
	timers: [] as ScriptTimerSummary[],
	validation: null as ScriptValidationResult | null,
	lastSaveResult: null as ScriptsSaveResponse | null,
	loading: {
		scripts: false,
		logs: false,
		vars: false,
		timers: false,
		saving: false,
		validating: false,
	},
	statusMessage: "",
	errorMessage: "",
});

export function setScriptsList(list: ScriptRecord[]) {
	scriptsState.scripts = Array.isArray(list) ? list : [];
	scriptsState.loading.scripts = false;
}

export function setScriptsSaved(result: ScriptsSaveResponse) {
	scriptsState.lastSaveResult = result;
	scriptsState.validation = result.validation;
	scriptsState.loading.saving = false;

	if (result.error) {
		scriptsState.errorMessage = result.error;
		scriptsState.statusMessage = "";
	} else if (!result.validation.valid) {
		scriptsState.errorMessage =
			result.validation.errors[0]?.message || "Script validation failed.";
		scriptsState.statusMessage = "";
	} else if (result.script) {
		scriptsState.errorMessage = "";
		scriptsState.statusMessage = `Saved "${result.script.name}"`;
	}
}

export function setScriptsValidation(result: ScriptValidationResult) {
	scriptsState.validation = result;
	scriptsState.loading.validating = false;
}

export function setScriptsLogs(logs: ScriptLogEntry[]) {
	scriptsState.logs = Array.isArray(logs) ? logs : [];
	scriptsState.loading.logs = false;
}

export function setScriptsVars(vars: ScriptVariableEntry[]) {
	scriptsState.variables = Array.isArray(vars) ? vars : [];
	scriptsState.loading.vars = false;
}

export function setScriptsTimers(timers: ScriptTimerSummary[]) {
	scriptsState.timers = Array.isArray(timers) ? timers : [];
	scriptsState.loading.timers = false;
}

export const scriptsActions = {
	fetchScripts() {
		scriptsState.loading.scripts = true;
		socket.emit("scripts:list");
	},

	fetchLogs(options: {scriptId?: string; level?: ScriptLogLevel; limit?: number} = {}) {
		scriptsState.loading.logs = true;
		socket.emit("scripts:logs:get", options);
	},

	clearLogs(scriptId?: string) {
		socket.emit("scripts:logs:clear", {scriptId});
	},

	fetchVariables() {
		scriptsState.loading.vars = true;
		socket.emit("scripts:vars:get");
	},

	setVariable(key: string, value: unknown) {
		socket.emit("scripts:vars:set", {key, value});
	},

	deleteVariable(key: string) {
		socket.emit("scripts:vars:delete", {key});
	},

	fetchTimers(scriptId?: string) {
		scriptsState.loading.timers = true;
		socket.emit("scripts:timers:list", {scriptId});
	},

	clearTimer(timerId: string) {
		socket.emit("scripts:timers:clear", {timerId});
	},

	fetchAll() {
		this.fetchScripts();
		this.fetchLogs();
		this.fetchVariables();
		this.fetchTimers();
	},

	saveScript(input: ScriptSaveInput) {
		scriptsState.loading.saving = true;
		scriptsState.errorMessage = "";
		scriptsState.statusMessage = "";
		socket.emit("scripts:save", input);
	},

	deleteScript(id: string) {
		socket.emit("scripts:delete", {id});
	},

	toggleScript(id: string, enabled: boolean) {
		socket.emit("scripts:toggle", {id, enabled});
	},

	validateScript(code: string) {
		scriptsState.loading.validating = true;
		socket.emit("scripts:validate", {code});
	},

	emergencyStop() {
		scriptsState.statusMessage = "Emergency stop triggered — all scripts disabled.";
		scriptsState.errorMessage = "";
		socket.emit("scripts:emergency-stop");
	},
};
