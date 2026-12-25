<template>
	<ul
		:id="depth === 0 ? 'context-menu' : undefined"
		:class="[depth > 0 ? 'context-menu-submenu' : null, {'flip-left': flipLeft}]"
		role="menu"
	>
		<template v-for="(item, id) in items" :key="id">
			<li v-if="item.type === 'divider'" class="context-menu-divider" role="separator" />
			<li
				v-else-if="item.type === 'submenu'"
				:class="[
					'context-menu-item',
					'context-menu-submenu-trigger',
					item.class ? 'context-menu-' + item.class : null,
					{active: openSubmenuIndex === id || (depth === 0 && id === activeItem)},
				]"
				role="menuitem"
				aria-haspopup="menu"
				:aria-expanded="openSubmenuIndex === id"
				@mouseenter="openSubmenu(id, $event)"
				@click.stop="toggleSubmenu(id, $event)"
			>
				<span
					v-if="item.icon"
					:class="['context-menu-custom-icon', item.icon]"
					aria-hidden="true"
				/>
				<span class="context-menu-label">{{ item.label }}</span>
				<span class="context-menu-arrow" aria-hidden="true">&#9656;</span>
				<ContextMenuList
					v-if="openSubmenuIndex === id"
					:items="item.items"
					:depth="depth + 1"
					:flip-left="submenuFlipLeft"
					@select="$emit('select', $event)"
				/>
			</li>
			<li
				v-else
				:id="depth === 0 ? `context-menu-item-${id}` : undefined"
				:class="[
					'context-menu-' + item.type,
					item.class ? 'context-menu-' + item.class : null,
					{active: depth === 0 && id === activeItem},
				]"
				role="menuitem"
				@mouseenter="onHoverLeaf(id)"
				@click.stop="$emit('select', item)"
			>
				<span
					v-if="item.icon"
					:class="['context-menu-custom-icon', item.icon]"
					aria-hidden="true"
				/>
				<span class="context-menu-label">{{ item.label }}</span>
			</li>
		</template>
	</ul>
</template>

<script lang="ts">
import {defineComponent, PropType, ref} from "vue";
import type {ContextMenuItem} from "../js/helpers/contextMenu";

export default defineComponent({
	name: "ContextMenuList",
	props: {
		items: {
			type: Array as PropType<ContextMenuItem[]>,
			required: true,
		},
		depth: {
			type: Number,
			default: 0,
		},
		activeItem: {
			type: Number,
			default: -1,
		},
		flipLeft: {
			type: Boolean,
			default: false,
		},
	},
	emits: ["select", "hover"],
	setup(props, {emit}) {
		const openSubmenuIndex = ref<number>(-1);
		const submenuFlipLeft = ref(false);

		const computeFlip = (event: MouseEvent) => {
			const target = event.currentTarget as HTMLElement | null;

			if (!target || typeof window === "undefined") {
				return;
			}

			const rect = target.getBoundingClientRect();
			submenuFlipLeft.value = rect.right + 200 > window.innerWidth;
		};

		const openSubmenu = (index: number, event: MouseEvent) => {
			computeFlip(event);
			openSubmenuIndex.value = index;
			emit("hover", index);
		};

		const toggleSubmenu = (index: number, event: MouseEvent) => {
			if (openSubmenuIndex.value === index) {
				openSubmenuIndex.value = -1;
			} else {
				openSubmenu(index, event);
			}
		};

		const onHoverLeaf = (index: number) => {
			openSubmenuIndex.value = -1;
			emit("hover", index);
		};

		return {
			openSubmenuIndex,
			submenuFlipLeft,
			openSubmenu,
			toggleSubmenu,
			onHoverLeaf,
		};
	},
});
</script>
