<template>
	<div class="scripts-dialog-controls">
		<template v-for="(ctrl, idx) in controls" :key="controlKey(ctrl, idx)">
			<h2 v-if="ctrl.type === 'heading' && ctrl.level === 2" class="scripts-dlg-heading">
				{{ ctrl.text }}
			</h2>
			<h4 v-else-if="ctrl.type === 'heading' && ctrl.level === 4" class="scripts-dlg-heading">
				{{ ctrl.text }}
			</h4>
			<h3 v-else-if="ctrl.type === 'heading'" class="scripts-dlg-heading">
				{{ ctrl.text }}
			</h3>

			<p
				v-else-if="ctrl.type === 'paragraph'"
				:class="['scripts-dlg-paragraph', 'scripts-dlg-tone-' + (ctrl.tone || 'default')]"
			>
				{{ ctrl.text }}
			</p>

			<hr v-else-if="ctrl.type === 'divider'" class="scripts-dlg-divider" />

			<label v-else-if="ctrl.type === 'text'" class="scripts-field">
				<span>{{ ctrl.label }}</span>
				<input
					:type="ctrl.inputType || 'text'"
					class="input"
					:placeholder="ctrl.placeholder || ''"
					:required="Boolean(ctrl.required)"
					:value="String(values[ctrl.id] ?? ctrl.value ?? '')"
					@input="onTextChange(ctrl.id, $event)"
				/>
			</label>

			<label v-else-if="ctrl.type === 'textarea'" class="scripts-field">
				<span>{{ ctrl.label }}</span>
				<textarea
					class="input"
					:rows="ctrl.rows || 4"
					:placeholder="ctrl.placeholder || ''"
					:value="String(values[ctrl.id] ?? ctrl.value ?? '')"
					@input="onTextChange(ctrl.id, $event)"
				/>
			</label>

			<label v-else-if="ctrl.type === 'checkbox'" class="scripts-checkbox-row">
				<input
					type="checkbox"
					:checked="Boolean(values[ctrl.id] ?? ctrl.checked)"
					@change="onCheckboxChange(ctrl.id, $event)"
				/>
				<span>{{ ctrl.label }}</span>
			</label>

			<fieldset v-else-if="ctrl.type === 'radio'" class="scripts-dlg-fieldset">
				<legend>{{ ctrl.label }}</legend>
				<label v-for="opt in ctrl.options" :key="opt.value" class="scripts-checkbox-row">
					<input
						type="radio"
						:name="'dlg-radio-' + ctrl.id"
						:value="opt.value"
						:checked="String(values[ctrl.id] ?? ctrl.value ?? '') === opt.value"
						@change="onRadioChange(ctrl.id, opt.value)"
					/>
					<span>{{ opt.label }}</span>
				</label>
			</fieldset>

			<label v-else-if="ctrl.type === 'select'" class="scripts-field">
				<span>{{ ctrl.label }}</span>
				<select
					class="input"
					:value="String(values[ctrl.id] ?? ctrl.value ?? '')"
					@change="onSelectChange(ctrl.id, $event)"
				>
					<option v-for="opt in ctrl.options" :key="opt.value" :value="opt.value">
						{{ opt.label }}
					</option>
				</select>
			</label>

			<div v-else-if="ctrl.type === 'button'" class="scripts-dlg-button-wrap">
				<button
					:type="ctrl.submit ? 'submit' : 'button'"
					:class="[
						'btn',
						ctrl.variant === 'primary'
							? 'scripts-btn-primary'
							: ctrl.variant === 'danger'
							? 'scripts-btn-danger'
							: null,
					]"
					@click="onButtonClick(ctrl)"
				>
					{{ ctrl.label }}
				</button>
			</div>

			<div v-else-if="ctrl.type === 'tabs'" class="scripts-dlg-tabs">
				<div class="scripts-dlg-tab-bar" role="tablist">
					<button
						v-for="tab in ctrl.tabs"
						:key="tab.id"
						type="button"
						role="tab"
						:aria-selected="getActiveTab(ctrl) === tab.id"
						:class="['scripts-tab-btn', {active: getActiveTab(ctrl) === tab.id}]"
						@click="setActiveTab(ctrl.id, tab.id)"
					>
						{{ tab.label }}
					</button>
				</div>
				<template v-for="tab in ctrl.tabs" :key="tab.id">
					<div
						v-if="getActiveTab(ctrl) === tab.id"
						class="scripts-dlg-tab-panel"
						role="tabpanel"
					>
						<DialogControlList
							:controls="tab.controls"
							:values="values"
							@update-value="$emit('update-value', $event)"
							@action="$emit('action', $event)"
						/>
					</div>
				</template>
			</div>

			<div v-else-if="ctrl.type === 'table'" class="scripts-dlg-table-wrap">
				<table class="scripts-table">
					<caption v-if="ctrl.caption">
						{{
							ctrl.caption
						}}
					</caption>
					<thead>
						<tr>
							<th v-for="(col, cIdx) in ctrl.columns" :key="cIdx">{{ col }}</th>
						</tr>
					</thead>
					<tbody>
						<tr v-for="(row, rIdx) in ctrl.rows" :key="rIdx">
							<td v-for="(cell, cellIdx) in row" :key="cellIdx">{{ cell }}</td>
						</tr>
					</tbody>
				</table>
			</div>

			<ol v-else-if="ctrl.type === 'list' && ctrl.ordered" class="scripts-dlg-list">
				<li v-for="(item, lIdx) in ctrl.items" :key="lIdx">{{ item }}</li>
			</ol>
			<ul v-else-if="ctrl.type === 'list'" class="scripts-dlg-list">
				<li v-for="(item, lIdx) in ctrl.items" :key="lIdx">{{ item }}</li>
			</ul>

			<div v-else-if="ctrl.type === 'progress'" class="scripts-dlg-progress">
				<div v-if="ctrl.label" class="scripts-dlg-progress-label">
					<span>{{ ctrl.label }}</span>
					<span>{{ ctrl.value }} / {{ ctrl.max || 100 }}</span>
				</div>
				<progress :value="ctrl.value" :max="ctrl.max || 100" />
			</div>
		</template>
	</div>
</template>

<script lang="ts">
import {defineComponent, PropType, reactive} from "vue";
import {ScriptDialogControl} from "../../../shared/types/scripting";

export default defineComponent({
	name: "DialogControlList",
	props: {
		controls: {
			type: Array as PropType<ScriptDialogControl[]>,
			required: true,
		},
		values: {
			type: Object as PropType<Record<string, string | boolean>>,
			required: true,
		},
	},
	emits: ["update-value", "action"],
	setup(_props, {emit}) {
		const activeTabs = reactive<Record<string, string>>({});

		const controlKey = (ctrl: ScriptDialogControl, idx: number) => {
			return "id" in ctrl && ctrl.id ? `${ctrl.type}-${ctrl.id}` : `${ctrl.type}-${idx}`;
		};

		const onTextChange = (id: string, event: Event) => {
			emit("update-value", {
				id,
				value: (event.target as HTMLInputElement | HTMLTextAreaElement).value,
			});
		};

		const onCheckboxChange = (id: string, event: Event) => {
			emit("update-value", {
				id,
				value: (event.target as HTMLInputElement).checked,
			});
		};

		const onRadioChange = (id: string, value: string) => {
			emit("update-value", {id, value});
		};

		const onSelectChange = (id: string, event: Event) => {
			emit("update-value", {
				id,
				value: (event.target as HTMLSelectElement).value,
			});
		};

		const onButtonClick = (ctrl: Extract<ScriptDialogControl, {type: "button"}>) => {
			if (!ctrl.submit) {
				emit("action", {controlId: ctrl.id, submit: false});
			}
		};

		const getActiveTab = (ctrl: Extract<ScriptDialogControl, {type: "tabs"}>) => {
			return activeTabs[ctrl.id] || ctrl.activeTab || ctrl.tabs[0]?.id || "";
		};

		const setActiveTab = (tabsId: string, tabId: string) => {
			activeTabs[tabsId] = tabId;
		};

		return {
			controlKey,
			onTextChange,
			onCheckboxChange,
			onRadioChange,
			onSelectChange,
			onButtonClick,
			getActiveTab,
			setActiveTab,
		};
	},
});
</script>
