<template>
	<div class="scripts-panel">
		<div class="scripts-toolbar">
			<div>
				<h3>Toolbar Buttons, Keyboard Shortcuts &amp; Highlight Rules</h3>
				<p class="scripts-muted">
					Synchronized across devices. Regex highlight rules are ReDoS-checked before
					saving, and shortcuts require Ctrl/Alt/Meta (or F1&ndash;F12) so normal typing
					is never hijacked.
				</p>
			</div>
			<div class="scripts-toolbar-actions">
				<button type="button" class="btn btn-small" @click="showRawJson = !showRawJson">
					{{ showRawJson ? "Visual Editor" : "Raw JSON" }}
				</button>
			</div>
		</div>

		<p v-if="statusMsg" class="scripts-banner scripts-banner-ok">{{ statusMsg }}</p>
		<p v-if="errorMsg" class="scripts-banner scripts-banner-error">{{ errorMsg }}</p>

		<div v-if="showRawJson" class="scripts-qol-raw">
			<div class="scripts-field">
				<label for="qol-raw-toolbar">customToolbarButtons (JSON)</label>
				<textarea
					id="qol-raw-toolbar"
					v-model="rawToolbar"
					class="input scripts-code-textarea"
					rows="5"
				/>
			</div>
			<div class="scripts-field">
				<label for="qol-raw-keys">customKeybindings (JSON)</label>
				<textarea
					id="qol-raw-keys"
					v-model="rawKeybindings"
					class="input scripts-code-textarea"
					rows="5"
				/>
			</div>
			<div class="scripts-field">
				<label for="qol-raw-hl">customHighlightRules (JSON)</label>
				<textarea
					id="qol-raw-hl"
					v-model="rawHighlights"
					class="input scripts-code-textarea"
					rows="5"
				/>
			</div>
			<button type="button" class="btn btn-small" @click="saveRawJson">Save Raw JSON</button>
		</div>

		<div v-else class="scripts-qol-sections">
			<!-- 1. Custom Toolbar Buttons -->
			<section class="scripts-qol-card">
				<div class="scripts-qol-card-head">
					<h4>Custom Toolbar Buttons ({{ toolbarButtons.length }} / 12)</h4>
					<button type="button" class="btn btn-small" @click="addToolbarButton">
						+ Add Button
					</button>
				</div>

				<div v-if="toolbarButtons.length === 0" class="scripts-empty">
					No custom toolbar buttons yet. Add one to place quick commands or script
					triggers in the chat header.
				</div>

				<div v-for="(btn, idx) in toolbarButtons" :key="btn.id" class="scripts-qol-row">
					<input
						v-model="btn.label"
						class="input"
						type="text"
						placeholder="Label (e.g. NP)"
						maxlength="40"
					/>
					<input
						v-model="btn.command"
						class="input"
						type="text"
						placeholder="Command (e.g. /np) or leave blank for script"
					/>
					<input
						v-model="btn.scriptAction"
						class="input"
						type="text"
						placeholder="Optional scriptAction"
					/>
					<input v-model="btn.tooltip" class="input" type="text" placeholder="Tooltip" />
					<button
						type="button"
						class="btn btn-small scripts-btn-danger"
						@click="removeToolbarButton(idx)"
					>
						Remove
					</button>
				</div>

				<div class="scripts-qol-actions">
					<button type="button" class="btn btn-small" @click="saveToolbarButtons">
						Save Toolbar Buttons
					</button>
				</div>
			</section>

			<!-- 2. Custom Keyboard Shortcuts -->
			<section class="scripts-qol-card">
				<div class="scripts-qol-card-head">
					<h4>Custom Keyboard Shortcuts ({{ keybindings.length }} / 30)</h4>
					<button type="button" class="btn btn-small" @click="addKeybinding">
						+ Add Shortcut
					</button>
				</div>

				<div v-if="keybindings.length === 0" class="scripts-empty">
					No custom shortcuts yet. Example combo: <code>Alt+Shift+1</code> or
					<code>Ctrl+Shift+H</code>.
				</div>

				<div v-for="(kb, idx) in keybindings" :key="kb.id" class="scripts-qol-row">
					<input
						v-model="kb.combo"
						class="input"
						type="text"
						placeholder="Combo (e.g. Alt+Shift+1)"
					/>
					<input v-model="kb.label" class="input" type="text" placeholder="Description" />
					<input
						v-model="kb.command"
						class="input"
						type="text"
						placeholder="Command (e.g. /away BRB)"
					/>
					<input
						v-model="kb.scriptAction"
						class="input"
						type="text"
						placeholder="Optional scriptAction"
					/>
					<button
						type="button"
						class="btn btn-small scripts-btn-danger"
						@click="removeKeybinding(idx)"
					>
						Remove
					</button>
				</div>

				<div class="scripts-qol-actions">
					<button type="button" class="btn btn-small" @click="saveKeybindings">
						Save Shortcuts
					</button>
				</div>
			</section>

			<!-- 3. Regex Highlight & Notification Rules -->
			<section class="scripts-qol-card">
				<div class="scripts-qol-card-head">
					<h4>
						Regex Highlight &amp; Notification Rules ({{ highlightRules.length }} / 50)
					</h4>
					<button type="button" class="btn btn-small" @click="addHighlightRule">
						+ Add Rule
					</button>
				</div>

				<div v-if="highlightRules.length === 0" class="scripts-empty">
					No custom highlight rules yet. Match keywords or safe regular expressions scoped
					by network, channel, or nick.
				</div>

				<div v-for="(rule, idx) in highlightRules" :key="rule.id" class="scripts-qol-rule">
					<div class="scripts-qol-row">
						<input
							v-model="rule.name"
							class="input"
							type="text"
							placeholder="Rule name"
						/>
						<input
							v-model="rule.pattern"
							class="input"
							type="text"
							placeholder="Pattern or regex (e.g. \b(deploy|outage)\b)"
						/>
						<input
							v-model="rule.channel"
							class="input"
							type="text"
							placeholder="Channel glob (optional)"
						/>
						<input
							v-model="rule.nick"
							class="input"
							type="text"
							placeholder="Nick glob (optional)"
						/>
						<button
							type="button"
							class="btn btn-small scripts-btn-danger"
							@click="removeHighlightRule(idx)"
						>
							Remove
						</button>
					</div>
					<div class="scripts-qol-flags">
						<label><input v-model="rule.enabled" type="checkbox" /> Enabled</label>
						<label><input v-model="rule.isRegex" type="checkbox" /> Regex</label>
						<label
							><input v-model="rule.caseSensitive" type="checkbox" />
							Case-sensitive</label
						>
						<label><input v-model="rule.highlight" type="checkbox" /> Highlight</label>
						<label
							><input v-model="rule.notify" type="checkbox" /> Desktop Notify</label
						>
					</div>
				</div>

				<div class="scripts-qol-actions">
					<button type="button" class="btn btn-small" @click="saveHighlightRules">
						Save Highlight Rules
					</button>
				</div>
			</section>
		</div>
	</div>
</template>

<script lang="ts">
import {defineComponent, ref, watch} from "vue";
import {useStore} from "../../js/store";
import {
	CustomHighlightRule,
	CustomKeybinding,
	CustomToolbarButton,
	isSafeClientRegex,
	normalizeKeyCombo,
	parseCustomHighlightRules,
	parseCustomKeybindings,
	parseCustomToolbarButtons,
} from "../../js/helpers/customQol";

export default defineComponent({
	name: "QolTab",
	setup() {
		const store = useStore();
		const showRawJson = ref(false);
		const statusMsg = ref("");
		const errorMsg = ref("");

		const toolbarButtons = ref<CustomToolbarButton[]>([]);
		const keybindings = ref<CustomKeybinding[]>([]);
		const highlightRules = ref<CustomHighlightRule[]>([]);

		const rawToolbar = ref("");
		const rawKeybindings = ref("");
		const rawHighlights = ref("");

		const syncFromStore = () => {
			rawToolbar.value = store.state.settings.customToolbarButtons || "";
			rawKeybindings.value = store.state.settings.customKeybindings || "";
			rawHighlights.value = store.state.settings.customHighlightRules || "";

			toolbarButtons.value = parseCustomToolbarButtons(rawToolbar.value);
			keybindings.value = parseCustomKeybindings(rawKeybindings.value);
			highlightRules.value = parseCustomHighlightRules(rawHighlights.value);
		};

		syncFromStore();

		watch(
			() => [
				store.state.settings.customToolbarButtons,
				store.state.settings.customKeybindings,
				store.state.settings.customHighlightRules,
			],
			syncFromStore
		);

		const updateSetting = (name: string, value: string) => {
			void store.dispatch("settings/update", {
				name,
				value,
				sync: true,
			});
		};

		const addToolbarButton = () => {
			if (toolbarButtons.value.length >= 12) {
				errorMsg.value = "Maximum of 12 toolbar buttons reached.";
				return;
			}

			toolbarButtons.value.push({
				id: "tb-" + String(Date.now()),
				label: "",
				command: "",
				scriptAction: "",
				tooltip: "",
			});
		};

		const removeToolbarButton = (idx: number) => {
			toolbarButtons.value.splice(idx, 1);
		};

		const saveToolbarButtons = () => {
			errorMsg.value = "";
			const cleaned = toolbarButtons.value.filter(
				(b) => b.label.trim() && (b.command?.trim() || b.scriptAction?.trim())
			);
			const json = cleaned.length > 0 ? JSON.stringify(cleaned, null, 2) : "";
			updateSetting("customToolbarButtons", json);
			statusMsg.value = "Saved " + String(cleaned.length) + " custom toolbar button(s).";
		};

		const addKeybinding = () => {
			if (keybindings.value.length >= 30) {
				errorMsg.value = "Maximum of 30 keyboard shortcuts reached.";
				return;
			}

			keybindings.value.push({
				id: "kb-" + String(Date.now()),
				combo: "Alt+Shift+1",
				label: "",
				command: "",
				scriptAction: "",
			});
		};

		const removeKeybinding = (idx: number) => {
			keybindings.value.splice(idx, 1);
		};

		const saveKeybindings = () => {
			errorMsg.value = "";
			const normalized: CustomKeybinding[] = [];

			for (const kb of keybindings.value) {
				if (!kb.combo.trim() && !kb.command?.trim() && !kb.scriptAction?.trim()) {
					continue;
				}

				const combo = normalizeKeyCombo(kb.combo);

				if (!combo) {
					errorMsg.value =
						'Invalid shortcut "' +
						kb.combo +
						'" — must include Ctrl, Alt, or Meta (or F1–F12).';
					return;
				}

				normalized.push({...kb, combo});
			}

			const json = normalized.length > 0 ? JSON.stringify(normalized, null, 2) : "";
			updateSetting("customKeybindings", json);
			statusMsg.value = "Saved " + String(normalized.length) + " keyboard shortcut(s).";
		};

		const addHighlightRule = () => {
			if (highlightRules.value.length >= 50) {
				errorMsg.value = "Maximum of 50 highlight rules reached.";
				return;
			}

			highlightRules.value.push({
				id: "hl-" + String(Date.now()),
				name: "",
				pattern: "",
				isRegex: false,
				caseSensitive: false,
				highlight: true,
				notify: false,
				enabled: true,
			});
		};

		const removeHighlightRule = (idx: number) => {
			highlightRules.value.splice(idx, 1);
		};

		const saveHighlightRules = () => {
			errorMsg.value = "";
			const cleaned: CustomHighlightRule[] = [];

			for (const rule of highlightRules.value) {
				if (!rule.pattern.trim()) {
					continue;
				}

				if (rule.isRegex && !isSafeClientRegex(rule.pattern.trim())) {
					errorMsg.value =
						'Unsafe or invalid regex in rule "' +
						(rule.name || rule.pattern) +
						'" (nested quantifiers or syntax error).';
					return;
				}

				cleaned.push({
					...rule,
					name: rule.name.trim() || rule.pattern.trim().slice(0, 40),
					pattern: rule.pattern.trim(),
				});
			}

			const json = cleaned.length > 0 ? JSON.stringify(cleaned, null, 2) : "";
			updateSetting("customHighlightRules", json);
			statusMsg.value = "Saved " + String(cleaned.length) + " highlight rule(s).";
		};

		const saveRawJson = () => {
			errorMsg.value = "";

			try {
				if (rawToolbar.value.trim()) {
					JSON.parse(rawToolbar.value);
				}

				if (rawKeybindings.value.trim()) {
					JSON.parse(rawKeybindings.value);
				}

				if (rawHighlights.value.trim()) {
					JSON.parse(rawHighlights.value);
				}
			} catch (err) {
				errorMsg.value =
					"Invalid JSON: " + (err instanceof Error ? err.message : String(err));
				return;
			}

			updateSetting("customToolbarButtons", rawToolbar.value.trim());
			updateSetting("customKeybindings", rawKeybindings.value.trim());
			updateSetting("customHighlightRules", rawHighlights.value.trim());
			statusMsg.value = "Saved raw QoL JSON settings.";
		};

		return {
			showRawJson,
			statusMsg,
			errorMsg,
			toolbarButtons,
			keybindings,
			highlightRules,
			rawToolbar,
			rawKeybindings,
			rawHighlights,
			addToolbarButton,
			removeToolbarButton,
			saveToolbarButtons,
			addKeybinding,
			removeKeybinding,
			saveKeybindings,
			addHighlightRule,
			removeHighlightRule,
			saveHighlightRules,
			saveRawJson,
		};
	},
});
</script>
