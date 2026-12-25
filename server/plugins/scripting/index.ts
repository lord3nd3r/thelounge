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
