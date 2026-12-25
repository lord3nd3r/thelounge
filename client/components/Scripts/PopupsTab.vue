<template>
	<div class="scripts-panel">
		<div class="scripts-panel-header">
			<div>
				<h3>Context Menu Popups</h3>
				<p v-pre class="scripts-muted">
					Add custom right-click entries for users and channels. Commands support
					<code>{{ nick }}</code
					>, <code>{{ channel }}</code
					>, <code>{{ network }}</code
					>, and declarative context variables.
				</p>
			</div>
			<div class="scripts-action-row">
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
				rows="12"
				spellcheck="false"
				aria-label="Custom context menus JSON"
			/>
		</div>

		<div v-else>
			<div class="scripts-inline-add">
				<select v-model="newScope" class="input" aria-label="Menu scope">
					<option value="user">User</option>
					<option value="channel">Channel</option>
				</select>
				<input
					v-model="newLabel"
					type="text"
					class="input"
					placeholder="Menu label (e.g. CTCP Version)"
					aria-label="Menu label"
				/>
				<input
					v-model="newCommand"
					type="text"
					class="input"
					placeholder="Command (e.g. ctcp {{ nick }} VERSION)"
					aria-label="Menu command"
				/>
				<button type="button" class="btn" @click="addRow">+ Add Entry</button>
			</div>

			<p v-if="rows.length === 0" class="scripts-empty-state">
				No custom context menu entries configured yet.
			</p>

			<table v-else class="scripts-table">
				<thead>
					<tr>
						<th>Scope</th>
						<th>Label</th>
						<th>Command</th>
						<th>Actions</th>
					</tr>
				</thead>
				<tbody>
					<tr v-for="(row, idx) in rows" :key="idx">
						<td>
							<select v-model="row.scope" class="input" aria-label="Entry scope">
								<option value="user">User</option>
								<option value="channel">Channel</option>
							</select>
						</td>
						<td>
							<input
								v-model="row.label"
								type="text"
								class="input"
								aria-label="Entry label"
							/>
						</td>
						<td>
							<input
								v-model="row.command"
								type="text"
								class="input"
								aria-label="Entry command"
							/>
						</td>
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
import {defineComponent, ref, watch} from "vue";
import {useStore} from "../../js/store";
import {
	ContextMenuRow,
	parseContextMenusSetting,
	serializeContextMenusSetting,
} from "../../js/helpers/scriptsImportExport";

export default defineComponent({
	name: "PopupsTab",
	setup() {
		const store = useStore();
		const rawMode = ref(false);
		const rows = ref<ContextMenuRow[]>(
			parseContextMenusSetting(store.state.settings.customContextMenus)
		);
		const rawJson = ref<string>(String(store.state.settings.customContextMenus || "[]"));
		const newScope = ref<"user" | "channel">("user");
		const newLabel = ref("");
		const newCommand = ref("");
		const feedback = ref("");
		const errorMsg = ref("");

		watch(
			() => store.state.settings.customContextMenus,
			(val) => {
				rows.value = parseContextMenusSetting(val);
				rawJson.value = String(val || "[]");
			}
		);

		const addRow = () => {
			if (!newLabel.value.trim() || !newCommand.value.trim()) {
				errorMsg.value = "Provide both a menu label and command.";
				return;
			}

			errorMsg.value = "";
			rows.value.push({
				scope: newScope.value,
				label: newLabel.value.trim(),
				command: newCommand.value.trim(),
			});
			newLabel.value = "";
			newCommand.value = "";
		};

		const removeRow = (index: number) => {
			rows.value.splice(index, 1);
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
				serialized = serializeContextMenusSetting(rows.value);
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
			rawMode,
			rows,
			rawJson,
			newScope,
			newLabel,
			newCommand,
			feedback,
			errorMsg,
			addRow,
			removeRow,
			saveMenus,
		};
	},
});
</script>
