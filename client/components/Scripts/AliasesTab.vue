<template>
	<div class="scripts-panel">
		<div class="scripts-panel-header">
			<div>
				<h3>Custom Aliases</h3>
				<p v-pre class="scripts-muted">
					Define slash command shortcuts (e.g. <code>/np</code>, <code>/slap</code>,
					<code>/j</code>). Use <code>$*</code>, <code>$1</code>, <code>$2</code> for
					arguments and <code>{{ nick }}</code
					>, <code>{{ channel }}</code
					>, <code>{{ network }}</code> for context.
				</p>
			</div>
			<div class="scripts-action-row">
				<button type="button" class="btn" @click="rawMode = !rawMode">
					{{ rawMode ? "Visual Editor" : "Raw JSON" }}
				</button>
				<button type="button" class="btn scripts-btn-primary" @click="saveAliases">
					Save Aliases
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
				aria-label="Custom aliases JSON"
			/>
		</div>

		<div v-else>
			<div class="scripts-inline-add">
				<input
					v-model="newName"
					type="text"
					class="input"
					placeholder="Alias name (e.g. slap)"
					aria-label="New alias name"
				/>
				<input
					v-model="newCommand"
					type="text"
					class="input"
					placeholder="Command template (e.g. me slaps $1 with a trout)"
					aria-label="New alias command"
				/>
				<button type="button" class="btn" @click="addRow">+ Add Alias</button>
			</div>

			<p v-if="rows.length === 0" class="scripts-empty-state">
				No custom aliases configured yet.
			</p>

			<table v-else class="scripts-table">
				<thead>
					<tr>
						<th>Alias</th>
						<th>Command Template</th>
						<th>Actions</th>
					</tr>
				</thead>
				<tbody>
					<tr v-for="(row, idx) in rows" :key="idx">
						<td>
							<input
								v-model="row.name"
								type="text"
								class="input"
								aria-label="Alias name"
							/>
						</td>
						<td>
							<input
								v-model="row.command"
								type="text"
								class="input"
								aria-label="Alias command"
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
	AliasRow,
	parseAliasesSetting,
	serializeAliasesSetting,
} from "../../js/helpers/scriptsImportExport";

export default defineComponent({
	name: "AliasesTab",
	setup() {
		const store = useStore();
		const rawMode = ref(false);
		const rows = ref<AliasRow[]>(parseAliasesSetting(store.state.settings.customAliases));
		const rawJson = ref<string>(String(store.state.settings.customAliases || "{}"));
		const newName = ref("");
		const newCommand = ref("");
		const feedback = ref("");
		const errorMsg = ref("");

		watch(
			() => store.state.settings.customAliases,
			(val) => {
				rows.value = parseAliasesSetting(val);
				rawJson.value = String(val || "{}");
			}
		);

		const addRow = () => {
			const cleanName = newName.value.trim().replace(/^\/+/, "");
			const cleanCmd = newCommand.value.trim();

			if (!cleanName || !cleanCmd) {
				errorMsg.value = "Provide both an alias name and command template.";
				return;
			}

			errorMsg.value = "";
			rows.value.push({name: cleanName, command: cleanCmd});
			newName.value = "";
			newCommand.value = "";
		};

		const removeRow = (index: number) => {
			rows.value.splice(index, 1);
		};

		const saveAliases = () => {
			feedback.value = "";
			errorMsg.value = "";
			let serialized: string;

			if (rawMode.value) {
				try {
					const parsed = JSON.parse(rawJson.value);

					if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
						errorMsg.value = "Aliases JSON must be a plain JSON object.";
						return;
					}

					serialized = JSON.stringify(parsed, null, 2);
				} catch {
					errorMsg.value = "Invalid JSON syntax.";
					return;
				}
			} else {
				serialized = serializeAliasesSetting(rows.value);
				rawJson.value = serialized;
			}

			void store.dispatch("settings/update", {
				name: "customAliases",
				value: serialized,
				sync: true,
			});
			feedback.value = "Custom aliases saved and synced.";
		};

		return {
			rawMode,
			rows,
			rawJson,
			newName,
			newCommand,
			feedback,
			errorMsg,
			addRow,
			removeRow,
			saveAliases,
		};
	},
});
</script>
