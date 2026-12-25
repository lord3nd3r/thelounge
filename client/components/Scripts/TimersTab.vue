<template>
	<div class="scripts-panel">
		<div class="scripts-panel-header">
			<div>
				<h3>Active Server-Side Timers</h3>
				<p class="scripts-muted">
					Timers continue running on the server even when your browser is closed, as long
					as your session remains active.
				</p>
			</div>
			<button type="button" class="btn" @click="refresh">Refresh</button>
		</div>

		<p v-if="scriptsState.timers.length === 0" class="scripts-empty-state">
			No active timers running.
		</p>

		<table v-else class="scripts-table">
			<thead>
				<tr>
					<th>Script</th>
					<th>Timer Name</th>
					<th>Type</th>
					<th>Interval</th>
					<th>Runs</th>
					<th>Next Run</th>
					<th>Actions</th>
				</tr>
			</thead>
			<tbody>
				<tr v-for="timer in scriptsState.timers" :key="timer.id">
					<td>{{ timer.scriptName }}</td>
					<td>
						<code>{{ timer.name }}</code>
					</td>
					<td>{{ timer.repeat ? "Interval" : "One-shot" }}</td>
					<td>{{ timer.intervalMs }} ms</td>
					<td>{{ timer.runCount }}</td>
					<td class="scripts-muted">{{ formatTime(timer.nextRunAt) }}</td>
					<td>
						<button
							type="button"
							class="btn btn-small scripts-btn-danger"
							@click="clearTimer(timer.id)"
						>
							Clear
						</button>
					</td>
				</tr>
			</tbody>
		</table>
	</div>
</template>

<script lang="ts">
import {defineComponent} from "vue";
import {scriptsActions, scriptsState} from "../../js/scriptsStore";

export default defineComponent({
	name: "TimersTab",
	setup() {
		const refresh = () => {
			scriptsActions.fetchTimers();
		};

		const clearTimer = (timerId: string) => {
			scriptsActions.clearTimer(timerId);
		};

		const formatTime = (ts: number) => new Date(ts).toLocaleTimeString();

		return {
			scriptsState,
			refresh,
			clearTimer,
			formatTime,
		};
	},
});
</script>
