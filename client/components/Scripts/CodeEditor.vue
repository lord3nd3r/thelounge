<template>
	<div class="scripts-code-editor">
		<div v-if="!useFallback" ref="editorHost" class="scripts-cm-host"></div>
		<textarea
			v-else
			class="input scripts-code-fallback"
			:value="modelValue"
			:readonly="readonly"
			rows="14"
			spellcheck="false"
			aria-label="Script JavaScript editor"
			@input="onFallbackInput"
		/>
	</div>
</template>

<script lang="ts">
import {defineComponent, onBeforeUnmount, onMounted, ref, watch} from "vue";
import {EditorState} from "@codemirror/state";
import {EditorView} from "@codemirror/view";
import {basicSetup} from "codemirror";
import {javascript} from "@codemirror/lang-javascript";
import {oneDark} from "@codemirror/theme-one-dark";

export default defineComponent({
	name: "CodeEditor",
	props: {
		modelValue: {
			type: String,
			required: true,
		},
		readonly: {
			type: Boolean,
			default: false,
		},
	},
	emits: ["update:modelValue"],
	setup(props, {emit}) {
		const editorHost = ref<HTMLElement | null>(null);
		const useFallback = ref(false);
		let view: EditorView | null = null;
		let applyingExternal = false;

		onMounted(() => {
			if (!editorHost.value || typeof window === "undefined") {
				useFallback.value = true;
				return;
			}

			// JSDOM lacks layout/Range.getClientRects support that CodeMirror relies on
			if (typeof document.createRange !== "function" || /jsdom/i.test(navigator.userAgent)) {
				useFallback.value = true;
				return;
			}

			try {
				const updateListener = EditorView.updateListener.of((update) => {
					if (update.docChanged && !applyingExternal) {
						emit("update:modelValue", update.state.doc.toString());
					}
				});

				const state = EditorState.create({
					doc: props.modelValue,
					extensions: [
						basicSetup,
						javascript(),
						oneDark,
						EditorState.readOnly.of(props.readonly),
						updateListener,
					],
				});

				view = new EditorView({
					state,
					parent: editorHost.value,
				});
			} catch {
				useFallback.value = true;
			}
		});

		watch(
			() => props.modelValue,
			(nextVal) => {
				if (!view) {
					return;
				}

				const current = view.state.doc.toString();

				if (current === nextVal) {
					return;
				}

				applyingExternal = true;

				try {
					view.dispatch({
						changes: {from: 0, to: current.length, insert: nextVal},
					});
				} finally {
					applyingExternal = false;
				}
			}
		);

		onBeforeUnmount(() => {
			if (view) {
				view.destroy();
				view = null;
			}
		});

		const onFallbackInput = (event: Event) => {
			emit("update:modelValue", (event.target as HTMLTextAreaElement).value);
		};

		return {
			editorHost,
			useFallback,
			onFallbackInput,
		};
	},
});
</script>
