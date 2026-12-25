<template>
	<div class="scripts-panel">
		<div class="scripts-panel-header">
			<div>
				<h3>Console &amp; Audit Logs</h3>
				<p class="scripts-muted">
					Inspect script output, errors, timeouts, permission denials, rate limits, and
					audit events.
				</p>
			</div>
			<div class="scripts-action-row">
				<button type="button" class="btn" @click="refresh">Refresh</button>
				<button type="button" class="btn" @click="clearLogs">Clear Logs</button>
				<button type="button" class="btn scripts-btn-danger" @click="triggerEmergencyStop">
					Emergency Stop All Scripts
				</button>
			</div>
		</div>

		<div class="scripts-filter-bar">
			<select v-model="levelFilter" class="input" aria-label="Filter by log level">
				<option value="all">All levels</option>
				<option value="debug">Debug</option>
				<option value="info">Info</option>
				<option value="warn">Warn</option>
				<option value="error">Error</option>
				<option value="audit">Audit</option>
			</select>
			<select v-model="scriptFilter" class="input" aria-label="Filter by script">
				<option value="all">All scripts</option>
				<option value="system">System</option>
				<option v-for="s in scriptsState.scripts" :key="s.id" :value="s.id">
					{{ s.name }}
				</option>
			</select>
		</div>

		<p v-if="filteredLogs.length === 0" class="scripts-empty-state">
			No log entries match the current filter.
		</p>

		<ul v-else class="scripts-log-list">
			<li
				v-for="entry in filteredLogs"
				:key="entry.id"
				:class="['scripts-log-entry', 'scripts-log-' + entry.level]"
			>
				<span class="scripts-log-time">{{ formatTime(entry.timestamp) }}</span>
				<span class="scripts-log-level">{{ entry.level.toUpperCase() }}</span>
				<span class="scripts-log-script">[{{ entry.scriptName }}]</span>
				<span class="scripts-log-msg">{{ entry.message }}</span>
			</li>
		</ul>
	</div>
</template>

<script lang="ts">
import {computed, defineComponent, ref} from "vue";
import {scriptsActions, scriptsState} from "../../js/scriptsStore";

export default defineComponent({
	name: "LogsTab",
	setup() {
		const levelFilter = ref("all");
		const scriptFilter = ref("all");

		const filteredLogs = computed(() => {
			return scriptsState.logs
				.filter((entry) => {
					if (levelFilter.value !== "all" && entry.level !== levelFilter.value) {
						return false;
					}

					if (scriptFilter.value !== "all" && entry.scriptId !== scriptFilter.value) {
						return false;
					}

					return true;
				})
				.slice()
				.reverse();
		});

		const refresh = () => {
			scriptsActions.fetchLogs();
		};

		const clearLogs = () => {
			scriptsActions.clearLogs(scriptFilter.value === "all" ? undefined : scriptFilter.value);
		};

		const triggerEmergencyStop = () => {
			scriptsActions.emergencyStop();
		};

		const formatTime = (ts: number) => new Date(ts).toLocaleTimeString();

		return {
			scriptsState,
			levelFilter,
			scriptFilter,
			filteredLogs,
			refresh,
			clearLogs,
			triggerEmergencyStop,
			formatTime,
		};
	},
});
</script>
