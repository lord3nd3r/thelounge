<template>
	<div
		v-if="scriptsState.notifications.length > 0"
		class="scripts-toast-stack"
		aria-live="polite"
		aria-label="Script notifications"
	>
		<div
			v-for="note in scriptsState.notifications"
			:key="note.id"
			:class="['scripts-toast', 'scripts-toast-' + note.level]"
			role="status"
		>
			<div class="scripts-toast-header">
				<strong>{{ note.title }}</strong>
				<span class="scripts-muted">{{ note.scriptName }}</span>
				<button
					type="button"
					class="scripts-toast-close"
					aria-label="Dismiss notification"
					@click="dismiss(note.id)"
				>
					&times;
				</button>
			</div>
			<p v-if="note.body" class="scripts-toast-body">{{ note.body }}</p>
		</div>
	</div>
</template>

<script lang="ts">
import {defineComponent} from "vue";
import {dismissScriptNotification, scriptsState} from "../../js/scriptsStore";

export default defineComponent({
	name: "ScriptNotifications",
	setup() {
		const dismiss = (id: string) => {
			dismissScriptNotification(id);
		};

		return {
			scriptsState,
			dismiss,
		};
	},
});
</script>
