<template>
	<div class="scripts-panel">
		<div class="scripts-panel-header">
			<div>
				<h3>Persistent Script Variables</h3>
				<p class="scripts-muted">
					Stored server-side per user and accessible to scripts with the
					<code>storage</code> permission via <code>lounge.vars</code>.
				</p>
			</div>
			<button type="button" class="btn" @click="refresh">Refresh</button>
		</div>

		<p v-if="errorMsg" class="scripts-alert scripts-alert-error" role="alert">{{ errorMsg }}</p>

		<div class="scripts-inline-add">
			<input
				v-model="newKey"
				type="text"
				class="input"
				placeholder="Variable key (e.g. greetCount)"
				aria-label="Variable key"
			/>
			<input
				v-model="newValueJson"
				type="text"
				class="input"
				placeholder='JSON value (e.g. 42, "hello", {"a":1})'
				aria-label="Variable JSON value"
			/>
			<button type="button" class="btn scripts-btn-primary" @click="saveVar">
				Save Variable
			</button>
		</div>

		<p v-if="scriptsState.variables.length === 0" class="scripts-empty-state">
			No persistent script variables stored yet.
		</p>

		<table v-else class="scripts-table">
			<thead>
				<tr>
					<th>Key</th>
					<th>Value (JSON)</th>
					<th>Updated</th>
					<th>Actions</th>
				</tr>
			</thead>
			<tbody>
				<tr v-for="item in scriptsState.variables" :key="item.key">
					<td>
						<code>{{ item.key }}</code>
					</td>
					<td>
						<code class="scripts-json-cell">{{ formatValue(item.value) }}</code>
					</td>
					<td class="scripts-muted">{{ formatTime(item.updatedAt) }}</td>
					<td class="scripts-action-row">
						<button
							type="button"
							class="btn btn-small"
							@click="editVar(item.key, item.value)"
						>
							Edit
						</button>
						<button
							type="button"
							class="btn btn-small scripts-btn-danger"
							@click="deleteVar(item.key)"
						>
							Delete
						</button>
					</td>
				</tr>
			</tbody>
		</table>

		<div class="scripts-divider"></div>

		<div class="scripts-panel-header">
			<div>
				<h3>Declarative Context Variables</h3>
				<p v-pre class="scripts-muted">
					JSON key/value templates expanded inside aliases and context menus via
					<code>{{ name }}</code
					>.
				</p>
			</div>
			<button type="button" class="btn" @click="saveContextVars">
				Save Context Variables
			</button>
		</div>
		<p v-if="ctxFeedback" class="scripts-alert scripts-alert-ok" role="status">
			{{ ctxFeedback }}
		</p>
		<p v-if="ctxError" class="scripts-alert scripts-alert-error" role="alert">{{ ctxError }}</p>
		<textarea
			v-model="contextVarsRaw"
			class="input scripts-code-fallback"
			rows="5"
			spellcheck="false"
			aria-label="Context variables JSON"
		/>
	</div>
</template>

<script lang="ts">
import {defineComponent, ref, watch} from "vue";
import {useStore} from "../../js/store";
import {scriptsActions, scriptsState} from "../../js/scriptsStore";

export default defineComponent({
	name: "VariablesTab",
	setup() {
		const store = useStore();
		const newKey = ref("");
		const newValueJson = ref("");
		const errorMsg = ref("");

		const contextVarsRaw = ref(String(store.state.settings.contextVariables || "{}"));
		const ctxFeedback = ref("");
		const ctxError = ref("");

		watch(
			() => store.state.settings.contextVariables,
			(val) => {
				contextVarsRaw.value = String(val || "{}");
			}
		);

		const refresh = () => {
			scriptsActions.fetchVariables();
		};

		const saveVar = () => {
			const key = newKey.value.trim();

			if (!key) {
				errorMsg.value = "Variable key is required.";
				return;
			}

			let parsed: unknown;

			try {
				parsed = JSON.parse(newValueJson.value);
			} catch {
				// Allow plain strings if not valid JSON
				parsed = newValueJson.value;
			}

			errorMsg.value = "";
			scriptsActions.setVariable(key, parsed);
			newKey.value = "";
			newValueJson.value = "";
		};

		const editVar = (key: string, value: unknown) => {
			newKey.value = key;
			newValueJson.value = JSON.stringify(value);
		};

		const deleteVar = (key: string) => {
			scriptsActions.deleteVariable(key);
		};

		const saveContextVars = () => {
			ctxFeedback.value = "";
			ctxError.value = "";

			try {
				const parsed = JSON.parse(contextVarsRaw.value);

				if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
					ctxError.value = "Context variables must be a JSON object.";
					return;
				}

				const formatted = JSON.stringify(parsed, null, 2);
				contextVarsRaw.value = formatted;
				void store.dispatch("settings/update", {
					name: "contextVariables",
					value: formatted,
					sync: true,
				});
				ctxFeedback.value = "Context variables saved and synced.";
			} catch {
				ctxError.value = "Invalid JSON syntax.";
			}
		};

		const formatValue = (val: unknown) => {
			try {
				return JSON.stringify(val);
			} catch {
				return String(val);
			}
		};

		const formatTime = (ts: number) => new Date(ts).toLocaleString();

		return {
			scriptsState,
			newKey,
			newValueJson,
			errorMsg,
			contextVarsRaw,
			ctxFeedback,
			ctxError,
			refresh,
			saveVar,
			editVar,
			deleteVar,
			saveContextVars,
			formatValue,
			formatTime,
		};
	},
});
</script>
