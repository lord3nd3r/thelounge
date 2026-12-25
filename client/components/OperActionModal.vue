<template>
	<div v-if="request" id="oper-action-overlay" ref="overlay" class="opened" @click.self="close">
		<form
			id="oper-action-dialog"
			role="dialog"
			aria-modal="true"
			:aria-label="request.title"
			@submit.prevent="submit"
		>
			<div class="oper-dialog-body">
				<div class="oper-dialog-title">{{ request.title }}</div>
				<p class="oper-dialog-target">{{ request.targetLabel }}</p>

				<div v-for="field in request.fields" :key="field.name" class="oper-dialog-field">
					<label :for="`oper-field-${field.name}`">{{ field.label }}</label>

					<select
						v-if="field.options && field.options.length > 0"
						:id="`oper-field-${field.name}`"
						v-model="values[field.name]"
						class="input"
					>
						<option v-for="opt in field.options" :key="opt" :value="opt">
							{{ opt }}
						</option>
					</select>

					<input
						v-else
						:id="`oper-field-${field.name}`"
						v-model="values[field.name]"
						type="text"
						class="input"
						:placeholder="field.placeholder || ''"
						:required="Boolean(field.required)"
						autocomplete="off"
					/>

					<div v-if="field.presets && field.presets.length > 0" class="oper-preset-row">
						<button
							v-for="preset in field.presets"
							:key="preset"
							type="button"
							class="btn btn-small oper-preset-chip"
							:class="{active: values[field.name] === preset}"
							@click="values[field.name] = preset"
						>
							{{ preset === "0" ? "Permanent (0)" : preset }}
						</button>
					</div>
				</div>

				<div class="oper-command-preview">
					<div class="oper-command-preview-label">Command preview</div>
					<code>{{ previewCommand }}</code>
				</div>
			</div>

			<div class="oper-dialog-buttons">
				<button type="button" class="btn btn-cancel" @click="close">Cancel</button>
				<button
					type="submit"
					class="btn"
					:class="request.danger === false ? 'btn-primary' : 'btn-danger'"
					:disabled="!canSubmit"
				>
					{{ request.confirmLabel || "Send" }}
				</button>
			</div>
		</form>
	</div>
</template>

<style>
#oper-action-overlay {
	position: fixed;
	inset: 0;
	background: rgb(0 0 0 / 65%);
	z-index: 30;
	display: flex;
	align-items: center;
	justify-content: center;
	padding: 12px;
}

#oper-action-dialog {
	/* Follow the active theme: use its variables when defined, otherwise the live computed
	   colors of the chat window (copied into --lounge-oper-* when the prompt opens). */
	background: var(--lounge-oper-bg, var(--window-bg-color, var(--body-bg-color, #fff)));
	color: var(--lounge-oper-color, var(--body-color, #222));
	border: 1px solid var(--lounge-oper-border, rgb(128 128 128 / 25%));
	border-radius: 6px;
	width: 100%;
	max-width: 520px;
	box-shadow: 0 10px 30px rgb(0 0 0 / 45%);
	overflow: hidden;
}

#oper-action-dialog .oper-dialog-body {
	padding: 16px;
}

#oper-action-dialog .oper-dialog-title {
	font-size: 18px;
	font-weight: 700;
	margin-bottom: 4px;
}

#oper-action-dialog .oper-dialog-target {
	margin: 0 0 12px;
	opacity: 0.8;
	font-size: 13px;
}

#oper-action-dialog .oper-dialog-field {
	margin-bottom: 12px;
}

#oper-action-dialog .oper-dialog-field label {
	display: block;
	font-size: 13px;
	font-weight: 600;
	margin-bottom: 4px;
}

#oper-action-dialog .oper-dialog-field .input {
	width: 100%;
	margin: 0;
}

#oper-action-dialog .oper-preset-row {
	display: flex;
	flex-wrap: wrap;
	gap: 6px;
	margin-top: 6px;
}

#oper-action-dialog .oper-preset-chip {
	margin: 0;
	padding: 2px 8px;
	font-size: 12px;
}

#oper-action-dialog .oper-preset-chip.active {
	border-color: var(--link-color);
}

#oper-action-dialog .oper-command-preview {
	margin-top: 12px;
	padding: 8px 10px;
	border-radius: 4px;
	background: rgb(128 128 128 / 15%);
}

#oper-action-dialog .oper-command-preview-label {
	font-size: 11px;
	text-transform: uppercase;
	letter-spacing: 0.04em;
	opacity: 0.7;
	margin-bottom: 4px;
}

#oper-action-dialog .oper-command-preview code {
	display: block;
	word-break: break-all;
	font-size: 12px;
}

#oper-action-dialog .oper-dialog-buttons {
	display: flex;
	justify-content: flex-end;
	gap: 10px;
	padding: 12px 16px;
	background: rgb(128 128 128 / 12%);
}

#oper-action-dialog .oper-dialog-buttons .btn {
	margin: 0;
}

#oper-action-dialog .oper-dialog-buttons .btn-cancel {
	border-color: transparent;
}
</style>

<script lang="ts">
import {computed, defineComponent, nextTick, onMounted, onUnmounted, reactive, ref} from "vue";
import eventbus from "../js/eventbus";
import socket from "../js/socket";
import {OperPromptRequest, sanitizeOperArg} from "../js/helpers/operActions";

export default defineComponent({
	name: "OperActionModal",
	setup() {
		const request = ref<OperPromptRequest | null>(null);
		const overlay = ref<HTMLElement | null>(null);

		// Themes that do not define --window-bg-color / --body-color still style the chat
		// window itself, so mirror its computed colors for the prompt card.
		const syncThemeColors = () => {
			const el = overlay.value;

			if (!el) {
				return;
			}

			const source =
				(document.querySelector("#viewport .window") as HTMLElement | null) ||
				document.body;
			const style = window.getComputedStyle(source);
			const bodyStyle = window.getComputedStyle(document.body);

			const transparent = (value: string) => {
				if (!value || value === "transparent") {
					return true;
				}

				const match = /^(?:rgba?|hsla?)\((.*)\)$/.exec(value);

				if (!match) {
					return false;
				}

				const parts = match[1].split(/[\s,/]+/).filter(Boolean);
				return parts.length >= 4 && parseFloat(parts[3]) === 0;
			};

			const background = transparent(style.backgroundColor)
				? bodyStyle.backgroundColor
				: style.backgroundColor;

			if (!transparent(background)) {
				el.style.setProperty("--lounge-oper-bg", background);
			}

			if (style.color) {
				el.style.setProperty("--lounge-oper-color", style.color);
			}
		};

		const values = reactive<Record<string, string>>({});

		const open = (incoming: OperPromptRequest) => {
			for (const key of Object.keys(values)) {
				delete values[key];
			}

			for (const field of incoming.fields) {
				values[field.name] = field.defaultValue ?? field.options?.[0] ?? "";
			}

			request.value = incoming;

			void nextTick(() => {
				syncThemeColors();
				const firstField = incoming.fields[0];

				if (firstField) {
					const el = document.getElementById(`oper-field-${firstField.name}`);

					if (el instanceof HTMLElement) {
						el.focus();
					}
				}
			});
		};

		const close = () => {
			request.value = null;
		};

		const previewCommand = computed(() => {
			if (!request.value) {
				return "";
			}

			const sanitized: Record<string, string> = {};

			for (const field of request.value.fields) {
				sanitized[field.name] = sanitizeOperArg(values[field.name]);
			}

			return sanitizeOperArg(request.value.buildCommand(sanitized));
		});

		const canSubmit = computed(() => {
			if (!request.value || !previewCommand.value) {
				return false;
			}

			for (const field of request.value.fields) {
				if (field.required && !sanitizeOperArg(values[field.name])) {
					return false;
				}
			}

			return true;
		});

		const submit = () => {
			if (!request.value || !canSubmit.value) {
				return;
			}

			const command = previewCommand.value;
			const target = request.value.channelId;
			close();

			socket.emit("input", {
				target,
				text: command.startsWith("/") ? command : `/${command}`,
			});
		};

		onMounted(() => {
			eventbus.on("oper:prompt", open);
			eventbus.on("escapekey", close);
		});

		onUnmounted(() => {
			eventbus.off("oper:prompt", open);
			eventbus.off("escapekey", close);
		});

		return {
			request,
			overlay,
			values,
			previewCommand,
			canSubmit,
			close,
			submit,
		};
	},
});
</script>
