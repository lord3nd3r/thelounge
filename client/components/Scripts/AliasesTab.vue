<template>
	<div class="scripts-panel">
		<div class="scripts-panel-header">
			<div>
				<h3>Custom Aliases</h3>
				<p v-pre class="scripts-muted">
					Define slash command shortcuts (e.g. <code>/np</code>, <code>/slap</code>,
					<code>/j</code>) with optional network/channel scoping and multiple commands
					(one per line). Aliases automatically appear in <code>/</code> command
					autocomplete.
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
				rows="14"
				spellcheck="false"
				aria-label="Custom aliases JSON"
			/>
		</div>

		<div v-else>
			<div class="scripts-popup-builder">
				<div class="scripts-inline-add">
					<input
						v-model="newName"
						type="text"
						class="input"
						placeholder="Alias name (e.g. slap)"
						aria-label="New alias name"
					/>
					<input
						v-model="newNetwork"
						type="text"
						class="input"
						placeholder="Network scope (optional, e.g. Libera*)"
						aria-label="Alias network scope"
					/>
					<input
						v-model="newChannel"
						type="text"
						class="input"
						placeholder="Channel scope (optional, e.g. #ops*)"
						aria-label="Alias channel scope"
					/>
				</div>
				<div class="scripts-inline-add">
					<textarea
						v-model="newCommands"
						class="input"
						rows="2"
						placeholder="Command(s), one per line (e.g. me slaps $1)"
						aria-label="New alias command"
					/>
					<button type="button" class="btn" @click="addRow">+ Add Alias</button>
				</div>
			</div>

			<p v-if="rows.length === 0" class="scripts-empty-state">
				No custom aliases configured yet.
			</p>

			<table v-else class="scripts-table">
				<thead>
					<tr>
						<th>Alias</th>
						<th>Command(s)</th>
						<th>Scope</th>
						<th>Actions</th>
					</tr>
				</thead>
				<tbody>
					<tr v-for="(row, idx) in rows" :key="idx">
						<td>
							<code>/{{ row.name }}</code>
						</td>
						<td>
							<code>{{ row.commands.join(" ; ") }}</code>
						</td>
						<td class="scripts-muted">
							{{
								[
									row.network ? "net:" + row.network : "",
									row.channel ? "chan:" + row.channel : "",
								]
									.filter(Boolean)
									.join(", ") || "Global"
							}}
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

type RichAliasRow = {
	name: string;
	commands: string[];
	network?: string;
	channel?: string;
};

function parseAliasRows(raw: unknown): RichAliasRow[] {
	if (typeof raw !== "string" || !raw.trim()) {
		return [];
	}

	try {
		const parsed = JSON.parse(raw);

		if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
			return [];
		}

		const out: RichAliasRow[] = [];

		for (const [name, def] of Object.entries(parsed as Record<string, unknown>)) {
			if (typeof def === "string") {
				out.push({name, commands: [def]});
			} else if (def && typeof def === "object" && !Array.isArray(def)) {
				const rec = def as Record<string, any>;
				const cmds = Array.isArray(rec.commands)
					? rec.commands.filter((c: unknown): c is string => typeof c === "string")
					: typeof rec.command === "string"
					? [rec.command]
					: [];

				if (cmds.length > 0) {
					out.push({
						name,
						commands: cmds,
						network: rec.when?.network ?? rec.network,
						channel: rec.when?.channel ?? rec.channel,
					});
				}
			}
		}

		return out;
	} catch {
		return [];
	}
}

function serializeAliasRows(rows: RichAliasRow[]): string {
	const out: Record<string, unknown> = {};

	for (const row of rows) {
		const cleanName = row.name.trim().replace(/^\/+/, "").toLowerCase();

		if (!cleanName || row.commands.length === 0) {
			continue;
		}

		if (row.commands.length === 1 && !row.network && !row.channel) {
			out[cleanName] = row.commands[0];
		} else {
			out[cleanName] = {
				commands: row.commands,
				...(row.network ? {network: row.network} : {}),
				...(row.channel ? {channel: row.channel} : {}),
			};
		}
	}

	return JSON.stringify(out, null, 2);
}

export default defineComponent({
	name: "AliasesTab",
	setup() {
		const store = useStore();
		const rawMode = ref(false);
		const rows = ref<RichAliasRow[]>(parseAliasRows(store.state.settings.customAliases));
		const rawJson = ref<string>(String(store.state.settings.customAliases || "{}"));
		const newName = ref("");
		const newCommands = ref("");
		const newNetwork = ref("");
		const newChannel = ref("");
		const feedback = ref("");
		const errorMsg = ref("");

		watch(
			() => store.state.settings.customAliases,
			(val) => {
				rows.value = parseAliasRows(val);
				rawJson.value = String(val || "{}");
			}
		);

		const addRow = () => {
			const cleanName = newName.value.trim().replace(/^\/+/, "").toLowerCase();
			const commands = newCommands.value
				.split(/\r?\n/)
				.map((l) => l.trim())
				.filter(Boolean);

			if (!cleanName || commands.length === 0) {
				errorMsg.value = "Provide both an alias name and at least one command.";
				return;
			}

			errorMsg.value = "";
			rows.value.push({
				name: cleanName,
				commands,
				network: newNetwork.value.trim() || undefined,
				channel: newChannel.value.trim() || undefined,
			});
			newName.value = "";
			newCommands.value = "";
			newNetwork.value = "";
			newChannel.value = "";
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
				serialized = serializeAliasRows(rows.value);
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
			newCommands,
			newNetwork,
			newChannel,
			feedback,
			errorMsg,
			addRow,
			removeRow,
			saveAliases,
		};
	},
});
</script>
