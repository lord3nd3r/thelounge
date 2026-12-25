<template>
	<div class="scripts-panel">
		<div class="scripts-panel-header">
			<div>
				<h3>Context Menu Popups</h3>
				<p v-pre class="scripts-muted">
					Configure right-click entries across all 8 UI scopes. Labels and commands
					support
					<code>{{ nick }}</code
					>, <code>{{ channel }}</code
					>, <code>{{ network }}</code
					>, <code>{{ me }}</code
					>, <code>{{ url }}</code
					>, <code>{{ text }}</code
					>, and context variables. Use <strong>Raw JSON</strong> for multi-level nested
					submenus.
				</p>
			</div>
			<div class="scripts-action-row">
				<button type="button" class="btn" @click="loadOperPreset">
					Load Oper / OperServ Preset
				</button>
				<button type="button" class="btn" @click="rawMode = !rawMode">
					{{ rawMode ? "Visual Editor" : "Raw JSON" }}
				</button>
				<button type="button" class="btn scripts-btn-primary" @click="saveMenus">
					Save Popups
				</button>
			</div>
		</div>

		<p v-if="feedback" class="scripts-alert scripts-alert-ok" role="status">{{ feedback }}</p>
		<p v-if="errorMsg" class="scripts-alert scripts-alert-error" role="alert">{{ errorMsg }}</p>

		<div v-if="rawMode" class="scripts-raw-box">
			<textarea
				v-model="rawJson"
				class="input scripts-code-fallback"
				rows="16"
				spellcheck="false"
				aria-label="Custom context menus JSON"
			/>
		</div>

		<div v-else>
			<div class="scripts-popup-builder">
				<div class="scripts-inline-add">
					<select v-model="draft.scope" class="input" aria-label="Menu scope">
						<option v-for="scope in scopes" :key="scope" :value="scope">
							{{ scope }}
						</option>
					</select>
					<select v-model="draft.type" class="input" aria-label="Menu entry type">
						<option value="item">Item</option>
						<option value="separator">Separator</option>
					</select>
					<input
						v-if="draft.type !== 'separator'"
						v-model="draft.label"
						type="text"
						class="input"
						placeholder="Label (e.g. Slap {{ nick }})"
						aria-label="Menu label"
					/>
					<input
						v-if="draft.type !== 'separator'"
						v-model="draft.icon"
						type="text"
						class="input"
						placeholder="Icon class (optional)"
						aria-label="Menu icon"
					/>
				</div>

				<div v-if="draft.type !== 'separator'" class="scripts-inline-add">
					<textarea
						v-model="draft.commandsText"
						class="input"
						rows="2"
						placeholder="IRC command(s), one per line (e.g. ctcp {{ nick }} VERSION)"
						aria-label="Menu commands"
					/>
				</div>

				<div v-if="draft.type !== 'separator'" class="scripts-inline-add">
					<select v-model="draft.scriptId" class="input" aria-label="Target script">
						<option value="">Any script listening on MENU</option>
						<option v-for="s in scriptsState.scripts" :key="s.id" :value="s.id">
							Script: {{ s.name }}
						</option>
					</select>
					<input
						v-model="draft.scriptAction"
						type="text"
						class="input"
						placeholder="Script MENU action name (optional)"
						aria-label="Script action"
					/>
				</div>

				<div class="scripts-inline-add">
					<input
						v-model="draft.whenNetwork"
						type="text"
						class="input"
						placeholder="When network (e.g. Libera*)"
						aria-label="When network"
					/>
					<input
						v-model="draft.whenChannel"
						type="text"
						class="input"
						placeholder="When channel (e.g. #ops*)"
						aria-label="When channel"
					/>
					<label class="scripts-checkbox-row">
						<input v-model="draft.notSelf" type="checkbox" />
						<span>Not self</span>
					</label>
					<label class="scripts-checkbox-row">
						<input v-model="draft.requireOp" type="checkbox" />
						<span>Require Op</span>
					</label>
					<label class="scripts-checkbox-row">
						<input v-model="draft.isOper" type="checkbox" />
						<span>Oper only</span>
					</label>
					<button type="button" class="btn" @click="addRow">+ Add Entry</button>
				</div>
			</div>

			<p v-if="entries.length === 0" class="scripts-empty-state">
				No custom context menu entries configured yet.
			</p>

			<table v-else class="scripts-table">
				<thead>
					<tr>
						<th>Scope</th>
						<th>Type / Label</th>
						<th>Commands / Script</th>
						<th>Conditions</th>
						<th>Actions</th>
					</tr>
				</thead>
				<tbody>
					<tr v-for="(entry, idx) in entries" :key="idx">
						<td>
							<code>{{ entry.scope }}</code>
						</td>
						<td>
							<span v-if="entry.type === 'separator'" class="scripts-muted"
								>--- separator ---</span
							>
							<span v-else>
								<strong>{{ entry.label }}</strong>
								<span v-if="entry.type === 'submenu'" class="scripts-perm-pill">
									submenu ({{ entry.items?.length || 0 }})
								</span>
							</span>
						</td>
						<td>
							<code v-if="entry.commands && entry.commands.length">
								{{ entry.commands.join(" ; ") }}
							</code>
							<code v-else-if="entry.command">{{ entry.command }}</code>
							<span v-if="entry.scriptAction" class="scripts-perm-pill">
								MENU:{{ entry.scriptAction }}
							</span>
						</td>
						<td class="scripts-muted">{{ formatWhen(entry) }}</td>
						<td>
							<button
								type="button"
								class="btn btn-small scripts-btn-danger"
								@click="removeRow(idx)"
							>
								Remove
							</button>
						</td>
					</tr>
				</tbody>
			</table>
		</div>
	</div>
</template>

<script lang="ts">
import {defineComponent, reactive, ref, watch} from "vue";
import {useStore} from "../../js/store";
import {scriptsState} from "../../js/scriptsStore";
import {
	ALL_CONTEXT_MENU_SCOPES,
	CustomContextMenuEntry,
	CustomContextMenuScope,
} from "../../js/helpers/contextMenu";

function parseEntries(raw: unknown): CustomContextMenuEntry[] {
	if (typeof raw !== "string" || !raw.trim()) {
		return [];
	}

	try {
		const parsed = JSON.parse(raw);
		return Array.isArray(parsed) ? (parsed as CustomContextMenuEntry[]) : [];
	} catch {
		return [];
	}
}

export default defineComponent({
	name: "PopupsTab",
	setup() {
		const store = useStore();
		const rawMode = ref(false);
		const entries = ref<CustomContextMenuEntry[]>(
			parseEntries(store.state.settings.customContextMenus)
		);
		const rawJson = ref<string>(String(store.state.settings.customContextMenus || "[]"));
		const feedback = ref("");
		const errorMsg = ref("");

		const draft = reactive({
			scope: "user" as CustomContextMenuScope,
			type: "item" as "item" | "separator",
			label: "",
			icon: "",
			commandsText: "",
			scriptId: "",
			scriptAction: "",
			whenNetwork: "",
			whenChannel: "",
			notSelf: false,
			requireOp: false,
			isOper: false,
		});

		watch(
			() => store.state.settings.customContextMenus,
			(val) => {
				entries.value = parseEntries(val);
				rawJson.value = String(val || "[]");
			}
		);

		const addRow = () => {
			errorMsg.value = "";
			const when: CustomContextMenuEntry["when"] = {};

			if (draft.whenNetwork.trim()) {
				when.network = draft.whenNetwork.trim();
			}

			if (draft.whenChannel.trim()) {
				when.channel = draft.whenChannel.trim();
			}

			if (draft.notSelf) {
				when.notSelf = true;
			}

			if (draft.requireOp) {
				when.requireOp = true;
			}

			if (draft.isOper) {
				when.isOper = true;
			}

			const hasWhen = Object.keys(when).length > 0;

			if (draft.type === "separator") {
				entries.value.push({
					scope: draft.scope,
					type: "separator",
					...(hasWhen ? {when} : {}),
				});
				return;
			}

			const commands = draft.commandsText
				.split(/\r?\n/)
				.map((l) => l.trim())
				.filter(Boolean);
			const scriptAction = draft.scriptAction.trim();

			if (!draft.label.trim() || (commands.length === 0 && !scriptAction)) {
				errorMsg.value =
					"Provide a label and at least one command or a script MENU action.";
				return;
			}

			const newEntry: CustomContextMenuEntry = {
				scope: draft.scope,
				label: draft.label.trim(),
				...(draft.icon.trim() ? {icon: draft.icon.trim()} : {}),
				...(commands.length === 1
					? {command: commands[0]}
					: commands.length > 1
					? {commands}
					: {}),
				...(scriptAction ? {scriptAction} : {}),
				...(scriptAction && draft.scriptId ? {scriptId: draft.scriptId} : {}),
				...(hasWhen ? {when} : {}),
			};

			entries.value.push(newEntry);
			draft.label = "";
			draft.icon = "";
			draft.commandsText = "";
			draft.scriptAction = "";
			draft.scriptId = "";
		};

		const loadOperPreset = () => {
			const preset: CustomContextMenuEntry[] = [
				{
					scope: "user",
					label: "OperServ INFO (preset)",
					command: "/msg OperServ INFO {{nick}}",
					when: {isOper: true},
				},
				{
					scope: "user",
					label: "OperServ SESSION VIEW (preset)",
					command: "/msg OperServ SESSION VIEW {{nick}}",
					when: {isOper: true},
				},
				{
					scope: "user",
					label: "Oper WHOIS (preset)",
					command: "/whois {{nick}} {{nick}}",
					when: {isOper: true},
				},
				{
					scope: "channel",
					label: "OperServ AKILL LIST (preset)",
					command: "/msg OperServ AKILL LIST",
					when: {isOper: true},
				},
				{
					scope: "network",
					label: "OperServ STATS (preset)",
					command: "/msg OperServ STATS",
					when: {isOper: true},
				},
			];

			let added = 0;

			for (const item of preset) {
				const exists = entries.value.some(
					(e) => e.scope === item.scope && e.label === item.label
				);

				if (!exists) {
					entries.value.push(item);
					added++;
				}
			}

			rawJson.value = JSON.stringify(entries.value, null, 2);
			errorMsg.value = "";
			feedback.value =
				added > 0
					? `Added ${added} Oper / OperServ preset entries. Click Save Popups to apply.`
					: "Oper / OperServ preset entries are already loaded.";
		};

		const removeRow = (index: number) => {
			entries.value.splice(index, 1);
		};

		const formatWhen = (entry: CustomContextMenuEntry) => {
			if (!entry.when) {
				return "Always";
			}

			const parts: string[] = [];

			if (entry.when.network) {
				parts.push(`net:${entry.when.network}`);
			}

			if (entry.when.channel) {
				parts.push(`chan:${entry.when.channel}`);
			}

			if (entry.when.notSelf) {
				parts.push("notSelf");
			}

			if (entry.when.requireOp) {
				parts.push("requireOp");
			}

			if (entry.when.isOper || entry.when.requireOper) {
				parts.push("isOper");
			}

			return parts.length > 0 ? parts.join(", ") : "Always";
		};

		const saveMenus = () => {
			feedback.value = "";
			errorMsg.value = "";
			let serialized: string;

			if (rawMode.value) {
				try {
					const parsed = JSON.parse(rawJson.value);

					if (!Array.isArray(parsed)) {
						errorMsg.value = "Context menus JSON must be an array.";
						return;
					}

					serialized = JSON.stringify(parsed, null, 2);
				} catch {
					errorMsg.value = "Invalid JSON syntax.";
					return;
				}
			} else {
				serialized = JSON.stringify(entries.value, null, 2);
				rawJson.value = serialized;
			}

			void store.dispatch("settings/update", {
				name: "customContextMenus",
				value: serialized,
				sync: true,
			});
			feedback.value = "Context menu popups saved and synced.";
		};

		return {
			scopes: ALL_CONTEXT_MENU_SCOPES,
			scriptsState,
			rawMode,
			entries,
			rawJson,
			draft,
			feedback,
			errorMsg,
			loadOperPreset,
			addRow,
			removeRow,
			formatWhen,
			saveMenus,
		};
	},
});
</script>
