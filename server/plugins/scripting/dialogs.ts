import {
	ScriptDialogControl,
	ScriptDialogOption,
	ScriptDialogSpec,
	ScriptDialogTabItem,
	ScriptNotificationLevel,
	ScriptNotificationSpec,
} from "../../../shared/types/scripting";

export const MAX_OPEN_DIALOGS_PER_USER = 5;
export const MAX_CONTROLS_PER_DIALOG = 60;
export const MAX_TABLE_ROWS = 200;
export const MAX_TABLE_COLUMNS = 10;
export const MAX_LIST_ITEMS = 100;
export const MAX_TABS = 8;
export const MAX_OPTIONS = 50;
export const MAX_TEXT_LENGTH = 2000;
export const MAX_LABEL_LENGTH = 200;
export const MAX_ID_LENGTH = 64;

const SAFE_ID_REGEX = /^[a-zA-Z0-9._-]{1,64}$/;

function cleanString(value: unknown, maxLen: number): string {
	if (typeof value !== "string") {
		return "";
	}

	return value.slice(0, maxLen);
}

function cleanId(value: unknown, required: boolean): string {
	if (typeof value !== "string") {
		if (required) {
			throw new Error("Control id is required and must be a string");
		}

		return "";
	}

	const trimmed = value.trim();

	if (!SAFE_ID_REGEX.test(trimmed)) {
		throw new Error(
			`Invalid control id "${trimmed.slice(
				0,
				32
			)}": must match [a-zA-Z0-9._-] (1-${MAX_ID_LENGTH} chars)`
		);
	}

	return trimmed;
}

function sanitizeOptions(raw: unknown): ScriptDialogOption[] {
	if (!Array.isArray(raw)) {
		throw new Error("Control options must be an array");
	}

	if (raw.length > MAX_OPTIONS) {
		throw new Error(`Control options exceed maximum (${MAX_OPTIONS})`);
	}

	const out: ScriptDialogOption[] = [];

	for (const item of raw) {
		if (!item || typeof item !== "object") {
			continue;
		}

		const rec = item as Record<string, unknown>;
		const label = cleanString(rec.label, MAX_LABEL_LENGTH).trim();
		const value = cleanString(rec.value, MAX_LABEL_LENGTH);

		if (label) {
			out.push({label, value});
		}
	}

	return out;
}

function sanitizeControlList(
	rawControls: unknown,
	counter: {count: number},
	depth: number
): ScriptDialogControl[] {
	if (!Array.isArray(rawControls)) {
		throw new Error("Dialog controls must be an array");
	}

	const out: ScriptDialogControl[] = [];

	for (const raw of rawControls) {
		if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
			throw new Error("Each dialog control must be an object");
		}

		counter.count++;

		if (counter.count > MAX_CONTROLS_PER_DIALOG) {
			throw new Error(`Dialog exceeds maximum allowed controls (${MAX_CONTROLS_PER_DIALOG})`);
		}

		const rec = raw as Record<string, unknown>;
		const type = rec.type;

		switch (type) {
			case "heading": {
				const text = cleanString(rec.text, MAX_LABEL_LENGTH).trim();

				if (!text) {
					throw new Error("Heading control requires non-empty text");
				}

				const level = rec.level === 2 || rec.level === 3 || rec.level === 4 ? rec.level : 3;
				out.push({type: "heading", text, level});
				break;
			}

			case "paragraph": {
				const text = cleanString(rec.text, MAX_TEXT_LENGTH);
				const tone =
					rec.tone === "muted" ||
					rec.tone === "info" ||
					rec.tone === "warn" ||
					rec.tone === "error"
						? rec.tone
						: "default";
				out.push({type: "paragraph", text, tone});
				break;
			}

			case "divider": {
				out.push({type: "divider"});
				break;
			}

			case "text": {
				const id = cleanId(rec.id, true);
				const label = cleanString(rec.label, MAX_LABEL_LENGTH);
				const inputType =
					rec.inputType === "number" || rec.inputType === "password"
						? rec.inputType
						: "text";
				out.push({
					type: "text",
					id,
					label,
					placeholder: cleanString(rec.placeholder, MAX_LABEL_LENGTH) || undefined,
					value: cleanString(rec.value, MAX_TEXT_LENGTH),
					required: Boolean(rec.required),
					inputType,
				});
				break;
			}

			case "textarea": {
				const id = cleanId(rec.id, true);
				const label = cleanString(rec.label, MAX_LABEL_LENGTH);
				const rows =
					typeof rec.rows === "number" && Number.isFinite(rec.rows)
						? Math.min(20, Math.max(2, Math.floor(rec.rows)))
						: 4;
				out.push({
					type: "textarea",
					id,
					label,
					placeholder: cleanString(rec.placeholder, MAX_LABEL_LENGTH) || undefined,
					value: cleanString(rec.value, MAX_TEXT_LENGTH),
					rows,
				});
				break;
			}

			case "checkbox": {
				const id = cleanId(rec.id, true);
				const label = cleanString(rec.label, MAX_LABEL_LENGTH);
				out.push({
					type: "checkbox",
					id,
					label,
					checked: Boolean(rec.checked),
				});
				break;
			}

			case "radio": {
				const id = cleanId(rec.id, true);
				const label = cleanString(rec.label, MAX_LABEL_LENGTH);
				const options = sanitizeOptions(rec.options);
				out.push({
					type: "radio",
					id,
					label,
					options,
					value: cleanString(rec.value, MAX_LABEL_LENGTH),
				});
				break;
			}

			case "select": {
				const id = cleanId(rec.id, true);
				const label = cleanString(rec.label, MAX_LABEL_LENGTH);
				const options = sanitizeOptions(rec.options);
				out.push({
					type: "select",
					id,
					label,
					options,
					value: cleanString(rec.value, MAX_LABEL_LENGTH),
				});
				break;
			}

			case "button": {
				const id = cleanId(rec.id, true);
				const label = cleanString(rec.label, MAX_LABEL_LENGTH).trim();

				if (!label) {
					throw new Error("Button control requires non-empty label");
				}

				const variant =
					rec.variant === "primary" || rec.variant === "danger" ? rec.variant : "default";
				out.push({
					type: "button",
					id,
					label,
					variant,
					submit: Boolean(rec.submit),
				});
				break;
			}

			case "tabs": {
				if (depth >= 2) {
					throw new Error("Nested tabs beyond depth 2 are not allowed");
				}

				const id = cleanId(rec.id, true);

				if (!Array.isArray(rec.tabs) || rec.tabs.length === 0) {
					throw new Error("Tabs control requires a non-empty tabs array");
				}

				if (rec.tabs.length > MAX_TABS) {
					throw new Error(`Tabs control exceeds maximum (${MAX_TABS})`);
				}

				const tabs: ScriptDialogTabItem[] = [];

				for (const rawTab of rec.tabs) {
					if (!rawTab || typeof rawTab !== "object") {
						throw new Error("Each tab must be an object");
					}

					const tabRec = rawTab as Record<string, unknown>;
					const tabId = cleanId(tabRec.id, true);
					const tabLabel = cleanString(tabRec.label, MAX_LABEL_LENGTH).trim();

					if (!tabLabel) {
						throw new Error("Tab requires a non-empty label");
					}

					const tabControls = sanitizeControlList(tabRec.controls, counter, depth + 1);
					tabs.push({id: tabId, label: tabLabel, controls: tabControls});
				}

				const activeTab = cleanString(rec.activeTab, MAX_ID_LENGTH) || tabs[0].id;
				out.push({type: "tabs", id, tabs, activeTab});
				break;
			}

			case "table": {
				if (!Array.isArray(rec.columns) || rec.columns.length === 0) {
					throw new Error("Table control requires non-empty columns");
				}

				if (rec.columns.length > MAX_TABLE_COLUMNS) {
					throw new Error(`Table exceeds maximum columns (${MAX_TABLE_COLUMNS})`);
				}

				if (!Array.isArray(rec.rows)) {
					throw new Error("Table control requires rows array");
				}

				if (rec.rows.length > MAX_TABLE_ROWS) {
					throw new Error(`Table exceeds maximum rows (${MAX_TABLE_ROWS})`);
				}

				const columns = rec.columns.map((c) => cleanString(c, MAX_LABEL_LENGTH));
				const rows: string[][] = [];

				for (const row of rec.rows) {
					if (!Array.isArray(row)) {
						continue;
					}

					rows.push(
						row
							.slice(0, columns.length)
							.map((cell) => cleanString(String(cell ?? ""), MAX_LABEL_LENGTH))
					);
				}

				out.push({
					type: "table",
					id: rec.id ? cleanId(rec.id, false) : undefined,
					columns,
					rows,
					caption: cleanString(rec.caption, MAX_LABEL_LENGTH) || undefined,
				});
				break;
			}

			case "list": {
				if (!Array.isArray(rec.items)) {
					throw new Error("List control requires items array");
				}

				if (rec.items.length > MAX_LIST_ITEMS) {
					throw new Error(`List exceeds maximum items (${MAX_LIST_ITEMS})`);
				}

				const items = rec.items.map((item) =>
					cleanString(String(item ?? ""), MAX_LABEL_LENGTH)
				);
				out.push({
					type: "list",
					id: rec.id ? cleanId(rec.id, false) : undefined,
					items,
					ordered: Boolean(rec.ordered),
				});
				break;
			}

			case "progress": {
				const rawMax =
					typeof rec.max === "number" && Number.isFinite(rec.max) && rec.max > 0
						? rec.max
						: 100;
				const rawVal =
					typeof rec.value === "number" && Number.isFinite(rec.value) ? rec.value : 0;
				out.push({
					type: "progress",
					id: rec.id ? cleanId(rec.id, false) : undefined,
					label: cleanString(rec.label, MAX_LABEL_LENGTH) || undefined,
					value: Math.min(rawMax, Math.max(0, rawVal)),
					max: rawMax,
				});
				break;
			}

			default:
				throw new Error(`Unsupported dialog control type: ${String(type)}`);
		}
	}

	return out;
}

export function sanitizeDialogSpec(raw: unknown): ScriptDialogSpec {
	if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
		throw new Error("Dialog specification must be an object");
	}

	const rec = raw as Record<string, unknown>;
	const title = cleanString(rec.title, MAX_LABEL_LENGTH).trim();

	if (!title) {
		throw new Error("Dialog title is required");
	}

	const mode = rec.mode === "panel" ? "panel" : "modal";
	const width = rec.width === "sm" || rec.width === "lg" ? rec.width : "md";
	const counter = {count: 0};
	const controls = sanitizeControlList(rec.controls, counter, 0);

	return {
		title,
		mode,
		width,
		controls,
	};
}

export function sanitizeDialogPatch(raw: unknown, existing: ScriptDialogSpec): ScriptDialogSpec {
	if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
		throw new Error("Dialog update patch must be an object");
	}

	const rec = raw as Record<string, unknown>;
	const merged = {
		title: rec.title !== undefined ? rec.title : existing.title,
		mode: rec.mode !== undefined ? rec.mode : existing.mode,
		width: rec.width !== undefined ? rec.width : existing.width,
		controls: rec.controls !== undefined ? rec.controls : existing.controls,
	};

	return sanitizeDialogSpec(merged);
}

export function sanitizeDialogValues(raw: unknown): Record<string, string | boolean> {
	if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
		return {};
	}

	const out: Record<string, string | boolean> = {};
	const entries = Object.entries(raw as Record<string, unknown>).slice(
		0,
		MAX_CONTROLS_PER_DIALOG
	);

	for (const [key, val] of entries) {
		if (!SAFE_ID_REGEX.test(key)) {
			continue;
		}

		if (typeof val === "boolean") {
			out[key] = val;
		} else if (typeof val === "string") {
			out[key] = val.slice(0, MAX_TEXT_LENGTH);
		} else if (typeof val === "number" && Number.isFinite(val)) {
			out[key] = String(val);
		}
	}

	return out;
}

export function sanitizeNotificationSpec(raw: unknown): Required<ScriptNotificationSpec> {
	if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
		throw new Error("Notification specification must be an object");
	}

	const rec = raw as Record<string, unknown>;
	const title = cleanString(rec.title, MAX_LABEL_LENGTH).trim();
	const body = cleanString(rec.body, MAX_TEXT_LENGTH).trim();

	if (!title && !body) {
		throw new Error("Notification requires a title or body");
	}

	const level: ScriptNotificationLevel =
		rec.level === "success" || rec.level === "warn" || rec.level === "error"
			? rec.level
			: "info";

	const rawTimeout =
		typeof rec.timeoutMs === "number" && Number.isFinite(rec.timeoutMs)
			? Math.floor(rec.timeoutMs)
			: 5000;
	const timeoutMs = Math.min(30_000, Math.max(1500, rawTimeout));

	return {
		title: title || "Script Notification",
		body,
		level,
		timeoutMs,
	};
}
