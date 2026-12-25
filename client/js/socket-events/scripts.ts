import socket from "../socket";
import {
	setScriptsList,
	setScriptsLogs,
	setScriptsSaved,
	setScriptsTimers,
	setScriptsValidation,
	setScriptsVars,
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
