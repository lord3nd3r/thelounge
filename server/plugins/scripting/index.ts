export {ScriptManager} from "./scriptManager";
export type {ScriptClientHost, ScriptManagerOptions} from "./scriptManager";
export {
	attachScriptingIrcEvents,
	dispatchScriptingInputEvent,
	matchesEventFilter,
} from "./eventBridge";
export {ScriptSandboxInstance, validateScriptCode} from "./sandbox";
export {ScriptStorage, resolveSafeUserDirectory} from "./storage";
export {ScriptRateLimiter, RecursionGuard} from "./rateLimiter";
export {
	DEFAULT_SCRIPT_PERMISSIONS,
	PERMISSION_DESCRIPTIONS,
	hasPermission,
	isValidScriptPermission,
	normalizePermissions,
} from "./permissions";
export {
	sanitizeDialogSpec,
	sanitizeDialogPatch,
	sanitizeDialogValues,
	sanitizeNotificationSpec,
	MAX_OPEN_DIALOGS_PER_USER,
	MAX_CONTROLS_PER_DIALOG,
} from "./dialogs";
export * from "./httpClient";
