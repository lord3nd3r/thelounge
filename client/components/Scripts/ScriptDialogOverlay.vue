<template>
	<div class="scripts-dialogs-layer">
		<div
			v-for="panel in panels"
			:key="panel.dialogId"
			:class="['scripts-custom-panel', 'scripts-dlg-width-' + panel.width]"
			role="dialog"
			:aria-label="panel.title"
		>
			<header class="scripts-dlg-header">
				<div class="scripts-dlg-title-group">
					<strong>{{ panel.title }}</strong>
					<span class="scripts-muted">{{ panel.scriptName }}</span>
				</div>
				<button
					type="button"
					class="btn btn-small"
					aria-label="Close panel"
					@click="closeDialog(panel.dialogId)"
				>
					&times;
				</button>
			</header>
			<form class="scripts-dlg-body" @submit.prevent="onSubmit(panel)">
				<DialogControlList
					:controls="panel.controls"
					:values="getValues(panel)"
					@update-value="onUpdateValue(panel.dialogId, $event)"
					@action="onAction(panel, $event)"
				/>
			</form>
		</div>

		<div
			v-if="activeModal"
			class="scripts-modal-backdrop"
			@click.self="closeDialog(activeModal.dialogId)"
		>
			<div
				:class="['scripts-modal-dialog', 'scripts-dlg-width-' + activeModal.width]"
				role="dialog"
				aria-modal="true"
				:aria-label="activeModal.title"
			>
				<header class="scripts-dlg-header">
					<div class="scripts-dlg-title-group">
						<strong>{{ activeModal.title }}</strong>
						<span class="scripts-muted">{{ activeModal.scriptName }}</span>
					</div>
					<button
						type="button"
						class="btn btn-small"
						aria-label="Close dialog"
						@click="closeDialog(activeModal.dialogId)"
					>
						&times;
					</button>
				</header>
				<form class="scripts-dlg-body" @submit.prevent="onSubmit(activeModal)">
					<DialogControlList
						:controls="activeModal.controls"
						:values="getValues(activeModal)"
						@update-value="onUpdateValue(activeModal.dialogId, $event)"
						@action="onAction(activeModal, $event)"
					/>
				</form>
			</div>
		</div>
	</div>
</template>

<script lang="ts">
import {computed, defineComponent, onMounted, onUnmounted, reactive, watch} from "vue";
import {ScriptDialogControl, ScriptDialogDefinition} from "../../../shared/types/scripting";
import eventbus from "../../js/eventbus";
import {scriptsActions, scriptsState} from "../../js/scriptsStore";
import DialogControlList from "./DialogControlList.vue";

function collectInitialValues(
	controls: ScriptDialogControl[],
	target: Record<string, string | boolean>
) {
	for (const ctrl of controls) {
		if (
			ctrl.type === "text" ||
			ctrl.type === "textarea" ||
			ctrl.type === "radio" ||
			ctrl.type === "select"
		) {
			if (!(ctrl.id in target)) {
				target[ctrl.id] = ctrl.value ?? "";
			}
		} else if (ctrl.type === "checkbox") {
			if (!(ctrl.id in target)) {
				target[ctrl.id] = Boolean(ctrl.checked);
			}
		} else if (ctrl.type === "tabs") {
			for (const tab of ctrl.tabs) {
				collectInitialValues(tab.controls, target);
			}
		}
	}
}

export default defineComponent({
	name: "ScriptDialogOverlay",
	components: {
		DialogControlList,
	},
	setup() {
		const formValues = reactive<Record<string, Record<string, string | boolean>>>({});

		const modals = computed(() => scriptsState.dialogs.filter((d) => d.mode === "modal"));

		const panels = computed(() => scriptsState.dialogs.filter((d) => d.mode === "panel"));

		const activeModal = computed(() => {
			if (modals.value.length === 0) {
				return null;
			}

			if (scriptsState.focusedDialogId) {
				const focused = modals.value.find(
					(d) => d.dialogId === scriptsState.focusedDialogId
				);

				if (focused) {
					return focused;
				}
			}

			return modals.value[modals.value.length - 1];
		});

		const ensureValues = (dialog: ScriptDialogDefinition) => {
			if (!formValues[dialog.dialogId]) {
				formValues[dialog.dialogId] = {};
			}

			collectInitialValues(dialog.controls, formValues[dialog.dialogId]);
			return formValues[dialog.dialogId];
		};

		watch(
			() => scriptsState.dialogs,
			(dialogs) => {
				const activeIds = new Set(dialogs.map((d) => d.dialogId));

				for (const id of Object.keys(formValues)) {
					if (!activeIds.has(id)) {
						delete formValues[id];
					}
				}

				for (const dialog of dialogs) {
					ensureValues(dialog);
				}
			},
			{deep: true, immediate: true}
		);

		const getValues = (dialog: ScriptDialogDefinition) => ensureValues(dialog);

		const onUpdateValue = (
			dialogId: string,
			payload: {id: string; value: string | boolean}
		) => {
			if (!formValues[dialogId]) {
				formValues[dialogId] = {};
			}

			formValues[dialogId][payload.id] = payload.value;
		};

		const onSubmit = (dialog: ScriptDialogDefinition) => {
			scriptsActions.interactDialog({
				dialogId: dialog.dialogId,
				kind: "submit",
				values: {...ensureValues(dialog)},
			});
		};

		const onAction = (
			dialog: ScriptDialogDefinition,
			payload: {controlId: string; submit: boolean}
		) => {
			scriptsActions.interactDialog({
				dialogId: dialog.dialogId,
				kind: payload.submit ? "submit" : "action",
				controlId: payload.controlId,
				values: {...ensureValues(dialog)},
			});
		};

		const closeDialog = (dialogId: string) => {
			scriptsActions.closeDialog(dialogId);
		};

		const onEscape = () => {
			if (activeModal.value) {
				closeDialog(activeModal.value.dialogId);
			}
		};

		onMounted(() => {
			eventbus.on("escapekey", onEscape);
		});

		onUnmounted(() => {
			eventbus.off("escapekey", onEscape);
		});

		return {
			panels,
			activeModal,
			getValues,
			onUpdateValue,
			onSubmit,
			onAction,
			closeDialog,
		};
	},
});
</script>
