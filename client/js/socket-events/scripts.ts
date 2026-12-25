import socket from "../socket";
import {
	pushScriptNotification,
	removeScriptDialog,
	setScriptsDialogs,
	setScriptsList,
	setScriptsLogs,
	setScriptsSaved,
	setScriptsTimers,
	setScriptsValidation,
	setScriptsVars,
	upsertScriptDialog,
} from "../scriptsStore";

socket.on("scripts:list", (data) => {
	setScriptsList(data);
});

socket.on("scripts:saved", (data) => {
	setScriptsSaved(data);
});

socket.on("scripts:validation", (data) => {
	setScriptsValidation(data);
});

socket.on("scripts:logs", (data) => {
	setScriptsLogs(data);
});

socket.on("scripts:vars", (data) => {
	setScriptsVars(data);
});

socket.on("scripts:timers", (data) => {
	setScriptsTimers(data);
});

socket.on("scripts:dialogs", (data) => {
	setScriptsDialogs(data);
});

socket.on("scripts:dialog:open", (data) => {
	upsertScriptDialog(data);
});

socket.on("scripts:dialog:update", (data) => {
	upsertScriptDialog(data);
});

socket.on("scripts:dialog:close", (data) => {
	if (data && typeof data.dialogId === "string") {
		removeScriptDialog(data.dialogId);
	}
});

socket.on("scripts:notify", (data) => {
	pushScriptNotification(data);
});
