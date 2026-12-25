<template>
	<div class="scripts-panel">
		<div class="scripts-panel-header">
			<div>
				<h3>Open Script Dialogs &amp; Panels</h3>
				<p class="scripts-muted">
					Inspect and manage declarative dialogs opened by scripts with the
					<code>ui:dialogs</code> permission.
				</p>
			</div>
			<button type="button" class="btn" @click="refresh">Refresh</button>
		</div>

		<p v-if="scriptsState.dialogs.length === 0" class="scripts-empty-state">
			No custom script dialogs or panels are currently open.
		</p>

		<table v-else class="scripts-table">
			<thead>
				<tr>
					<th>Title</th>
					<th>Script</th>
					<th>Mode</th>
					<th>Controls</th>
					<th>Actions</th>
				</tr>
			</thead>
			<tbody>
				<tr v-for="dialog in scriptsState.dialogs" :key="dialog.dialogId">
					<td>
						<strong>{{ dialog.title }}</strong>
					</td>
					<td>{{ dialog.scriptName }}</td>
					<td>
						<code>{{ dialog.mode }}</code>
					</td>
					<td>{{ dialog.controls.length }}</td>
					<td class="scripts-action-row">
						<button
							type="button"
							class="btn btn-small"
							@click="focusDialog(dialog.dialogId)"
						>
							Focus
						</button>
						<button
							type="button"
							class="btn btn-small scripts-btn-danger"
							@click="closeDialog(dialog.dialogId)"
						>
							Close
						</button>
					</td>
				</tr>
			</tbody>
		</table>

		<div class="scripts-divider"></div>

		<div class="scripts-panel-header">
			<div>
				<h3>Interactive Declarative Schema Preview</h3>
				<p class="scripts-muted">
					Preview declarative dialog JSON safely without executing scripts or raw HTML.
				</p>
			</div>
			<button type="button" class="btn" @click="renderPreview">Update Preview</button>
		</div>

		<p v-if="previewError" class="scripts-alert scripts-alert-error" role="alert">
			{{ previewError }}
		</p>

		<div class="scripts-form-grid">
			<textarea
				v-model="previewJson"
				class="input scripts-code-fallback"
				rows="12"
				spellcheck="false"
				aria-label="Declarative dialog schema JSON"
			/>
			<div class="scripts-dlg-preview-box">
				<h4>{{ previewTitle }}</h4>
				<DialogControlList
					:controls="previewControls"
					:values="previewValues"
					@update-value="onPreviewValue"
					@action="onPreviewAction"
				/>
				<p v-if="previewLastAction" class="scripts-muted">
					Last preview action: <code>{{ previewLastAction }}</code>
				</p>
			</div>
		</div>
	</div>
</template>

<script lang="ts">
import {defineComponent, reactive, ref} from "vue";
import {ScriptDialogControl} from "../../../shared/types/scripting";
import {scriptsActions, scriptsState} from "../../js/scriptsStore";
import DialogControlList from "./DialogControlList.vue";

const DEFAULT_PREVIEW_SPEC = JSON.stringify(
	{
		title: "Channel Moderation Helper",
		controls: [
			{type: "heading", text: "Quick Action", level: 3},
			{type: "text", id: "nick", label: "Target Nick", placeholder: "nickname"},
			{
				type: "select",
				id: "action",
				label: "Action",
				value: "kick",
				options: [
					{label: "Kick", value: "kick"},
					{label: "Quiet (+q)", value: "quiet"},
					{label: "Ban (+b)", value: "ban"},
				],
			},
			{type: "checkbox", id: "notify", label: "Send notice to user", checked: true},
			{type: "progress", label: "Rate Limit Headroom", value: 80, max: 100},
			{type: "button", id: "apply", label: "Apply Action", variant: "primary"},
		],
	},
	null,
	2
);

export default defineComponent({
	name: "DialogsTab",
	components: {
		DialogControlList,
	},
	setup() {
		const previewJson = ref(DEFAULT_PREVIEW_SPEC);
		const previewTitle = ref("Channel Moderation Helper");
		const previewControls = ref<ScriptDialogControl[]>(
			(JSON.parse(DEFAULT_PREVIEW_SPEC) as {controls: ScriptDialogControl[]}).controls
		);
		const previewValues = reactive<Record<string, string | boolean>>({
			nick: "",
			action: "kick",
			notify: true,
		});
		const previewError = ref("");
		const previewLastAction = ref("");

		const refresh = () => {
			scriptsActions.fetchDialogs();
		};

		const focusDialog = (dialogId: string) => {
			scriptsActions.focusDialog(dialogId);
		};

		const closeDialog = (dialogId: string) => {
			scriptsActions.closeDialog(dialogId);
		};

		const renderPreview = () => {
			previewError.value = "";

			try {
				const parsed = JSON.parse(previewJson.value) as {
					title?: string;
					controls?: ScriptDialogControl[];
				};

				if (!parsed || !Array.isArray(parsed.controls)) {
					previewError.value = "Schema must be an object with a controls array.";
					return;
				}

				previewTitle.value = typeof parsed.title === "string" ? parsed.title : "Preview";
				previewControls.value = parsed.controls;
			} catch {
				previewError.value = "Invalid JSON syntax.";
			}
		};

		const onPreviewValue = (payload: {id: string; value: string | boolean}) => {
			previewValues[payload.id] = payload.value;
		};

		const onPreviewAction = (payload: {controlId: string}) => {
			previewLastAction.value = `${payload.controlId} -> ${JSON.stringify(previewValues)}`;
		};

		return {
			scriptsState,
			previewJson,
			previewTitle,
			previewControls,
			previewValues,
			previewError,
			previewLastAction,
			refresh,
			focusDialog,
			closeDialog,
			renderPreview,
			onPreviewValue,
			onPreviewAction,
		};
	},
});
</script>
