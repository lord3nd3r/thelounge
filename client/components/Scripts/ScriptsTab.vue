<template>
	<div class="scripts-tab-layout">
		<section class="scripts-sidebar-pane" aria-label="Installed scripts">
			<div class="scripts-pane-toolbar">
				<input
					v-model="searchQuery"
					type="search"
					class="input scripts-search-input"
					placeholder="Filter scripts..."
					aria-label="Filter scripts"
				/>
				<button type="button" class="btn" @click="startNewScript">+ New</button>
			</div>

			<div class="scripts-io-bar">
				<label class="btn scripts-import-btn">
					Import .js / .json / .mrc
					<input
						ref="importInput"
						type="file"
						accept=".js,.json,.mrc,.ini,application/json,text/javascript,text/plain"
						class="scripts-hidden-file"
						@change="onImportFileSelected"
					/>
				</label>
				<button
					type="button"
					class="btn"
					:disabled="scriptsState.scripts.length === 0"
					@click="exportBackup"
				>
					Export Backup
				</button>
				<button type="button" class="btn" @click="showMircPaste = !showMircPaste">
					{{ showMircPaste ? "Close mIRC Paste" : "Paste .mrc" }}
				</button>
			</div>

			<div v-if="showMircPaste" class="scripts-import-preview">
				<h4>Paste mIRC Script (.mrc)</h4>
				<textarea
					v-model="mircPasteText"
					class="input scripts-code-textarea"
					rows="6"
					placeholder="Paste mIRC aliases, menu popups, or on *:TEXT:... remotes here"
				/>
				<div class="scripts-action-row">
					<button type="button" class="btn" @click="previewPastedMirc">
						Translate &amp; Preview
					</button>
				</div>
			</div>

			<div
				v-if="importPreview"
				class="scripts-import-preview"
				role="region"
				aria-label="Import preview"
			>
				<h4>Import Preview</h4>
				<p
					v-for="(err, idx) in importPreview.errors"
					:key="'ie-' + idx"
					class="scripts-alert scripts-alert-error"
				>
					{{ err }}
				</p>
				<p
					v-for="(warn, idx) in importPreview.warnings"
					:key="'iw-' + idx"
					class="scripts-alert scripts-alert-warn"
				>
					{{ warn }}
				</p>
				<ul v-if="importPreview.scripts.length > 0" class="scripts-import-list">
					<li v-for="(item, idx) in importPreview.scripts" :key="'is-' + idx">
						<strong>{{ item.name }}</strong>
						<span v-if="item.requestedPermissions.length > 0" class="scripts-muted">
							(requests: {{ item.requestedPermissions.join(", ") }})
						</span>
						<span v-else class="scripts-muted">(no permissions)</span>
					</li>
				</ul>
				<p v-if="importedAliasCount > 0 || importedPopupCount > 0" class="scripts-muted">
					Extracted from mIRC: {{ importedAliasCount }} alias(es),
					{{ importedPopupCount }} popup(s).
				</p>
				<label
					v-if="importedAliasCount > 0 || importedPopupCount > 0"
					class="scripts-checkbox-row"
				>
					<input v-model="mergeMircExtras" type="checkbox" />
					<span>Merge extracted aliases &amp; popups into my synchronized settings</span>
				</label>
				<p v-if="importPreview.variables.length > 0" class="scripts-muted">
					+ {{ importPreview.variables.length }} variable(s)
				</p>
				<label v-if="hasRequestedPermissions" class="scripts-checkbox-row">
					<input v-model="grantImportedPermissions" type="checkbox" />
					<span
						>Keep requested permissions (otherwise imported with least privilege)</span
					>
				</label>
				<div class="scripts-action-row">
					<button
						type="button"
						class="btn"
						:disabled="importPreview.errors.length > 0"
						@click="confirmImport"
					>
						Confirm Import (Disabled)
					</button>
					<button type="button" class="btn" @click="cancelImport">Cancel</button>
				</div>
			</div>

			<div v-if="filteredScripts.length === 0" class="scripts-empty-state">
				No scripts yet. Click <strong>+ New</strong> or load a starter from
				<strong>API &amp; Examples</strong>.
			</div>

			<ul v-else class="scripts-list">
				<li
					v-for="script in filteredScripts"
					:key="script.id"
					:class="['scripts-list-item', {active: selectedId === script.id}]"
					@click="selectScript(script)"
				>
					<div class="scripts-item-header">
						<span class="scripts-item-name">{{ script.name }}</span>
						<span
							:class="[
								'scripts-badge',
								script.autoDisabled
									? 'scripts-badge-error'
									: script.enabled
									? 'scripts-badge-active'
									: 'scripts-badge-muted',
							]"
						>
							{{
								script.autoDisabled
									? "Auto-Disabled"
									: script.enabled
									? "Active"
									: "Disabled"
							}}
						</span>
					</div>
					<p v-if="script.description" class="scripts-item-desc">
						{{ script.description }}
					</p>
					<div class="scripts-item-meta">
						<span
							v-for="perm in script.permissions"
							:key="perm"
							class="scripts-perm-pill"
						>
							{{ perm }}
						</span>
						<span v-if="script.permissions.length === 0" class="scripts-muted">
							No permissions
						</span>
					</div>
					<p v-if="script.lastError" class="scripts-item-error">
						Error ({{ script.consecutiveErrors }}): {{ script.lastError }}
					</p>
					<div class="scripts-item-actions" @click.stop>
						<button type="button" class="btn btn-small" @click="toggleScript(script)">
							{{ script.enabled ? "Disable" : "Enable" }}
						</button>
						<button
							type="button"
							class="btn btn-small"
							@click="exportSingleScript(script)"
						>
							Export
						</button>
						<button
							type="button"
							class="btn btn-small scripts-btn-danger"
							@click="deleteScript(script)"
						>
							Delete
						</button>
					</div>
				</li>
			</ul>
		</section>

		<section class="scripts-editor-pane" aria-label="Script editor">
			<div class="scripts-editor-header">
				<h3>{{ draft.id ? "Edit Script" : "New Script" }}</h3>
				<div class="scripts-action-row">
					<button
						type="button"
						class="btn"
						:disabled="scriptsState.loading.validating"
						@click="validateDraft"
					>
						{{ scriptsState.loading.validating ? "Validating..." : "Validate" }}
					</button>
					<button
						type="button"
						class="btn scripts-btn-primary"
						:disabled="scriptsState.loading.saving || !draft.name.trim()"
						@click="saveDraft"
					>
						{{ scriptsState.loading.saving ? "Saving..." : "Save & Reload" }}
					</button>
				</div>
			</div>

			<div
				v-if="scriptsState.statusMessage"
				class="scripts-alert scripts-alert-ok"
				role="status"
			>
				{{ scriptsState.statusMessage }}
			</div>
			<div
				v-if="scriptsState.errorMessage"
				class="scripts-alert scripts-alert-error"
				role="alert"
			>
				{{ scriptsState.errorMessage }}
			</div>

			<div v-if="scriptsState.validation" class="scripts-validation-box">
				<p v-if="scriptsState.validation.valid" class="scripts-alert scripts-alert-ok">
					Syntax check passed.
				</p>
				<ul
					v-if="scriptsState.validation.errors.length > 0"
					class="scripts-validation-list"
				>
					<li
						v-for="(err, idx) in scriptsState.validation.errors"
						:key="'ve-' + idx"
						class="scripts-alert scripts-alert-error"
					>
						<span v-if="err.line">Line {{ err.line }}: </span>{{ err.message }}
					</li>
				</ul>
				<ul
					v-if="scriptsState.validation.warnings.length > 0"
					class="scripts-validation-list"
				>
					<li
						v-for="(warn, idx) in scriptsState.validation.warnings"
						:key="'vw-' + idx"
						class="scripts-alert scripts-alert-warn"
					>
						{{ warn }}
					</li>
				</ul>
			</div>

			<div class="scripts-form-grid">
				<label class="scripts-field">
					<span>Script Name</span>
					<input
						v-model="draft.name"
						type="text"
						class="input"
						maxlength="80"
						placeholder="e.g. Auto-Greeter"
					/>
				</label>
				<label class="scripts-field">
					<span>Description</span>
					<input
						v-model="draft.description"
						type="text"
						class="input"
						maxlength="300"
						placeholder="What this script does"
					/>
				</label>
			</div>

			<label class="scripts-checkbox-row scripts-enable-toggle">
				<input v-model="draft.enabled" type="checkbox" />
				<span>Enable script on save (runs server-side in isolated QuickJS sandbox)</span>
			</label>

			<div class="scripts-editor-field">
				<span class="scripts-field-label">JavaScript Source</span>
				<CodeEditor v-model="draft.code" />
			</div>

			<fieldset class="scripts-permissions-box">
				<legend>Permissions (Least Privilege — explicit opt-in)</legend>
				<div class="scripts-permissions-grid">
					<label
						v-for="perm in permissionMeta"
						:key="perm.id"
						class="scripts-permission-card"
					>
						<input
							type="checkbox"
							:checked="draft.permissions.includes(perm.id)"
							@change="toggleDraftPermission(perm.id)"
						/>
						<div class="scripts-permission-body">
							<div class="scripts-permission-title">
								<strong>{{ perm.label }}</strong>
								<code class="scripts-perm-code">{{ perm.id }}</code>
								<span :class="['scripts-risk', 'scripts-risk-' + perm.risk]">
									{{ perm.risk }}
								</span>
							</div>
							<p class="scripts-muted">{{ perm.description }}</p>
						</div>
					</label>
				</div>
			</fieldset>
		</section>
	</div>
</template>

<script lang="ts">
import {computed, defineComponent, PropType, reactive, ref, watch} from "vue";
import {ScriptPermission, ScriptRecord} from "../../../shared/types/scripting";
import {scriptsActions, scriptsState} from "../../js/scriptsStore";
import {useStore} from "../../js/store";
import {
	buildBackupBundleJson,
	buildScriptExportJson,
	buildScriptSaveFromImport,
	ImportParseResult,
	parseImportedScripts,
	SCRIPT_PERMISSION_META,
	ScriptExample,
} from "../../js/helpers/scriptsImportExport";
import CodeEditor from "./CodeEditor.vue";

function triggerDownload(filename: string, contents: string) {
	const blob = new Blob([contents], {type: "application/json;charset=utf-8"});
	const url = URL.createObjectURL(blob);
	const link = document.createElement("a");
	link.href = url;
	link.download = filename;
	document.body.appendChild(link);
	link.click();
	document.body.removeChild(link);
	URL.revokeObjectURL(url);
}

export default defineComponent({
	name: "ScriptsTab",
	components: {
		CodeEditor,
	},
	props: {
		pendingExample: {
			type: Object as PropType<ScriptExample | null>,
			default: null,
		},
	},
	emits: ["consumed-example"],
	setup(props, {emit}) {
		const searchQuery = ref("");
		const selectedId = ref<string | null>(null);
		const importInput = ref<HTMLInputElement | null>(null);
		const importPreview = ref<ImportParseResult | null>(null);
		const store = useStore();
		const grantImportedPermissions = ref(false);
		const showMircPaste = ref(false);
		const mircPasteText = ref("");
		const mergeMircExtras = ref(true);
		const importedAliasCount = computed(() =>
			importPreview.value?.translatedAliases
				? Object.keys(importPreview.value.translatedAliases).length
				: 0
		);
		const importedPopupCount = computed(() =>
			importPreview.value?.translatedPopups ? importPreview.value.translatedPopups.length : 0
		);

		const previewPastedMirc = () => {
			grantImportedPermissions.value = false;
			importPreview.value = parseImportedScripts("pasted-script.mrc", mircPasteText.value);
		};

		const draft = reactive<{
			id?: string;
			name: string;
			description: string;
			code: string;
			enabled: boolean;
			permissions: ScriptPermission[];
		}>({
			id: undefined,
			name: "",
			description: "",
			code: '// Example: listen to channel messages\nlounge.on("TEXT", {channel: "#general"}, (ev) => {\n\tlounge.log.info(ev.nick + ": " + ev.text);\n});\n',
			enabled: false,
			permissions: [],
		});

		const filteredScripts = computed(() => {
			const q = searchQuery.value.trim().toLowerCase();

			if (!q) {
				return scriptsState.scripts;
			}

			return scriptsState.scripts.filter(
				(s) =>
					s.name.toLowerCase().includes(q) ||
					s.description.toLowerCase().includes(q) ||
					s.permissions.some((p) => p.toLowerCase().includes(q))
			);
		});

		const hasRequestedPermissions = computed(() => {
			return Boolean(
				importPreview.value?.scripts.some((s) => s.requestedPermissions.length > 0)
			);
		});

		const selectScript = (script: ScriptRecord) => {
			selectedId.value = script.id;
			draft.id = script.id;
			draft.name = script.name;
			draft.description = script.description;
			draft.code = script.code;
			draft.enabled = script.enabled;
			draft.permissions = [...script.permissions];
			scriptsState.validation = null;
			scriptsState.statusMessage = "";
			scriptsState.errorMessage = "";
		};

		const startNewScript = () => {
			selectedId.value = null;
			draft.id = undefined;
			draft.name = "";
			draft.description = "";
			draft.code =
				'// New script\nlounge.on("TEXT", (ev) => {\n\tlounge.log.info("Message from " + ev.nick);\n});\n';
			draft.enabled = false;
			draft.permissions = [];
			scriptsState.validation = null;
			scriptsState.statusMessage = "";
			scriptsState.errorMessage = "";
		};

		watch(
			() => props.pendingExample,
			(example) => {
				if (!example) {
					return;
				}

				selectedId.value = null;
				draft.id = undefined;
				draft.name = example.name;
				draft.description = example.description;
				draft.code = example.code;
				draft.enabled = false;
				draft.permissions = [...example.permissions];
				scriptsState.validation = null;
				scriptsState.statusMessage = `Loaded example "${example.name}" — review permissions and save.`;
				scriptsState.errorMessage = "";
				emit("consumed-example");
			},
			{immediate: true}
		);

		watch(
			() => scriptsState.lastSaveResult,
			(res) => {
				if (res?.script && !draft.id) {
					selectedId.value = res.script.id;
					draft.id = res.script.id;
				}
			}
		);

		const toggleDraftPermission = (perm: ScriptPermission) => {
			const idx = draft.permissions.indexOf(perm);

			if (idx >= 0) {
				draft.permissions.splice(idx, 1);
			} else {
				draft.permissions.push(perm);
			}
		};

		const validateDraft = () => {
			scriptsActions.validateScript(draft.code);
		};

		const saveDraft = () => {
			scriptsActions.saveScript({
				id: draft.id,
				name: draft.name,
				description: draft.description,
				code: draft.code,
				enabled: draft.enabled,
				permissions: [...draft.permissions],
			});
		};

		const toggleScript = (script: ScriptRecord) => {
			scriptsActions.toggleScript(script.id, !script.enabled);

			if (draft.id === script.id) {
				draft.enabled = !script.enabled;
			}
		};

		const deleteScript = (script: ScriptRecord) => {
			scriptsActions.deleteScript(script.id);

			if (selectedId.value === script.id) {
				startNewScript();
			}
		};

		const exportSingleScript = (script: ScriptRecord) => {
			const safeName = script.name.toLowerCase().replace(/[^a-z0-9._-]+/g, "-") || "script";
			triggerDownload(`${safeName}.thelounge-script.json`, buildScriptExportJson(script));
		};

		const exportBackup = () => {
			triggerDownload(
				"thelounge-scripts-backup.json",
				buildBackupBundleJson(scriptsState.scripts, scriptsState.variables)
			);
		};

		const onImportFileSelected = (event: Event) => {
			const input = event.target as HTMLInputElement;
			const file = input.files?.[0];

			if (!file) {
				return;
			}

			const reader = new FileReader();

			reader.onload = () => {
				const text = typeof reader.result === "string" ? reader.result : "";
				grantImportedPermissions.value = false;
				importPreview.value = parseImportedScripts(file.name, text);
			};

			reader.readAsText(file);
			input.value = "";
		};

		const confirmImport = () => {
			if (!importPreview.value || importPreview.value.errors.length > 0) {
				return;
			}

			for (const item of importPreview.value.scripts) {
				scriptsActions.saveScript(
					buildScriptSaveFromImport(item, grantImportedPermissions.value)
				);
			}

			for (const variable of importPreview.value.variables) {
				scriptsActions.setVariable(variable.key, variable.value);
			}

			if (mergeMircExtras.value && importPreview.value.translatedAliases) {
				let existingAliases: Record<string, unknown> = {};

				try {
					existingAliases = JSON.parse(
						store.state.settings.customAliases || "{}"
					) as Record<string, unknown>;
				} catch {
					existingAliases = {};
				}

				const mergedAliases = {
					...existingAliases,
					...importPreview.value.translatedAliases,
				};
				void store.dispatch("settings/update", {
					name: "customAliases",
					value: JSON.stringify(mergedAliases, null, 2),
					sync: true,
				});
			}

			if (mergeMircExtras.value && importPreview.value.translatedPopups) {
				let existingPopups: unknown[] = [];

				try {
					const parsed = JSON.parse(store.state.settings.customContextMenus || "[]");
					existingPopups = Array.isArray(parsed) ? parsed : [];
				} catch {
					existingPopups = [];
				}

				const mergedPopups = [...existingPopups, ...importPreview.value.translatedPopups];
				void store.dispatch("settings/update", {
					name: "customContextMenus",
					value: JSON.stringify(mergedPopups, null, 2),
					sync: true,
				});
			}

			importPreview.value = null;
			grantImportedPermissions.value = false;
			showMircPaste.value = false;
			mircPasteText.value = "";
		};

		const cancelImport = () => {
			importPreview.value = null;
			grantImportedPermissions.value = false;
		};

		return {
			scriptsState,
			permissionMeta: SCRIPT_PERMISSION_META,
			searchQuery,
			selectedId,
			draft,
			filteredScripts,
			importInput,
			importPreview,
			grantImportedPermissions,
			hasRequestedPermissions,
			selectScript,
			startNewScript,
			toggleDraftPermission,
			validateDraft,
			saveDraft,
			toggleScript,
			deleteScript,
			exportSingleScript,
			exportBackup,
			onImportFileSelected,
			confirmImport,
			showMircPaste,
			mircPasteText,
			mergeMircExtras,
			importedAliasCount,
			importedPopupCount,
			previewPastedMirc,
			cancelImport,
		};
	},
});
</script>
