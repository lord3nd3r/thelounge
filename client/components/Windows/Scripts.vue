<template>
	<div id="scripts" class="window" role="tabpanel" aria-label="Scripts">
		<div class="header">
			<SidebarToggle />
			<span class="title">Script Editor &amp; Add-on Manager</span>
			<button
				type="button"
				class="btn btn-small scripts-btn-danger scripts-header-stop"
				@click="emergencyStop"
			>
				Emergency Stop
			</button>
		</div>

		<nav class="scripts-tabs" role="tablist" aria-label="Script Editor sections">
			<button
				v-for="tab in tabs"
				:key="tab.id"
				type="button"
				role="tab"
				:aria-selected="activeTab === tab.id"
				:class="['scripts-tab-btn', {active: activeTab === tab.id}]"
				@click="selectTab(tab.id)"
			>
				{{ tab.label }}
				<span v-if="tab.badge !== undefined" class="scripts-tab-badge">{{
					tab.badge
				}}</span>
			</button>
		</nav>

		<div class="scripts-container">
			<ScriptsTab
				v-if="activeTab === 'scripts'"
				:pending-example="pendingExample"
				@consumed-example="pendingExample = null"
			/>
			<AliasesTab v-else-if="activeTab === 'aliases'" />
			<PopupsTab v-else-if="activeTab === 'popups'" />
			<VariablesTab v-else-if="activeTab === 'variables'" />
			<TimersTab v-else-if="activeTab === 'timers'" />
			<DialogsTab v-else-if="activeTab === 'dialogs'" />
			<QolTab v-else-if="activeTab === 'qol'" />
			<LogsTab v-else-if="activeTab === 'logs'" />
			<ApiDocsTab v-else-if="activeTab === 'docs'" @load-example="onLoadExample" />
		</div>
	</div>
</template>

<script lang="ts">
import {computed, defineComponent, onMounted, ref} from "vue";
import SidebarToggle from "../SidebarToggle.vue";
import ScriptsTab from "../Scripts/ScriptsTab.vue";
import AliasesTab from "../Scripts/AliasesTab.vue";
import PopupsTab from "../Scripts/PopupsTab.vue";
import VariablesTab from "../Scripts/VariablesTab.vue";
import TimersTab from "../Scripts/TimersTab.vue";
import DialogsTab from "../Scripts/DialogsTab.vue";
import QolTab from "../Scripts/QolTab.vue";
import LogsTab from "../Scripts/LogsTab.vue";
import ApiDocsTab from "../Scripts/ApiDocsTab.vue";
import {scriptsActions, scriptsState} from "../../js/scriptsStore";
import {ScriptExample} from "../../js/helpers/scriptsImportExport";

type ScriptsTabId =
	| "scripts"
	| "aliases"
	| "popups"
	| "variables"
	| "timers"
	| "dialogs"
	| "qol"
	| "logs"
	| "docs";

export default defineComponent({
	name: "Scripts",
	components: {
		SidebarToggle,
		ScriptsTab,
		AliasesTab,
		PopupsTab,
		VariablesTab,
		TimersTab,
		DialogsTab,
		QolTab,
		LogsTab,
		ApiDocsTab,
	},
	setup() {
		const activeTab = ref<ScriptsTabId>("scripts");
		const pendingExample = ref<ScriptExample | null>(null);

		const tabs = computed<{id: ScriptsTabId; label: string; badge?: number}[]>(() => [
			{id: "scripts", label: "Scripts", badge: scriptsState.scripts.length},
			{id: "aliases", label: "Aliases"},
			{id: "popups", label: "Popups"},
			{id: "variables", label: "Variables", badge: scriptsState.variables.length},
			{id: "timers", label: "Timers", badge: scriptsState.timers.length},
			{id: "dialogs", label: "Dialogs", badge: scriptsState.dialogs.length},
			{id: "qol", label: "Shortcuts & QoL"},
			{id: "logs", label: "Console & Logs", badge: scriptsState.logs.length},
			{id: "docs", label: "API & Examples"},
		]);

		onMounted(() => {
			scriptsActions.fetchAll();
		});

		const selectTab = (tabId: ScriptsTabId) => {
			activeTab.value = tabId;

			if (tabId === "logs") {
				scriptsActions.fetchLogs();
			} else if (tabId === "timers") {
				scriptsActions.fetchTimers();
			} else if (tabId === "dialogs") {
				scriptsActions.fetchDialogs();
			} else if (tabId === "variables") {
				scriptsActions.fetchVariables();
			} else if (tabId === "scripts") {
				scriptsActions.fetchScripts();
			}
		};

		const onLoadExample = (example: ScriptExample) => {
			pendingExample.value = example;
			activeTab.value = "scripts";
		};

		const emergencyStop = () => {
			scriptsActions.emergencyStop();
		};

		return {
			activeTab,
			pendingExample,
			tabs,
			selectTab,
			onLoadExample,
			emergencyStop,
		};
	},
});
</script>
