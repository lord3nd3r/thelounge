<template>
	<div
		v-if="isOpen"
		id="context-menu-container"
		:class="{passthrough}"
		@click="containerClick"
		@contextmenu.prevent="containerClick"
		@keydown.exact.up.prevent="navigateMenu(-1)"
		@keydown.exact.down.prevent="navigateMenu(1)"
		@keydown.exact.tab.prevent="navigateMenu(1)"
		@keydown.shift.tab.prevent="navigateMenu(-1)"
		@keydown.escape.prevent="close"
	>
		<div
			ref="contextMenu"
			class="context-menu-root-wrapper"
			:style="{
				top: style.top + 'px',
				left: style.left + 'px',
			}"
			tabindex="-1"
			:aria-activedescendant="activeItem > -1 ? `context-menu-item-${activeItem}` : undefined"
			@mouseleave="activeItem = -1"
			@keydown.enter.prevent="clickActiveItem"
		>
			<ContextMenuList
				:items="items"
				:depth="0"
				:active-item="activeItem"
				@hover="hoverItem"
				@select="clickItem"
			/>
		</div>
	</div>
</template>

<script lang="ts">
import {
	generateUserContextMenu,
	generateChannelContextMenu,
	generateInlineChannelContextMenu,
	generateMessageContextMenu,
	generateUrlContextMenu,
	generateChatContextMenu,
	ContextMenuItem,
} from "../js/helpers/contextMenu";
import eventbus from "../js/eventbus";
import {defineComponent, nextTick, onMounted, onUnmounted, PropType, ref} from "vue";
import {ClientChan, ClientMessage, ClientNetwork, ClientUser} from "../js/types";
import {useStore} from "../js/store";
import {useRouter} from "vue-router";
import ContextMenuList from "./ContextMenuList.vue";

export default defineComponent({
	name: "ContextMenu",
	components: {
		ContextMenuList,
	},
	props: {
		message: {
			required: false,
			type: Object as PropType<ClientMessage>,
		},
	},
	setup() {
		const store = useStore();
		const router = useRouter();

		const isOpen = ref(false);
		const passthrough = ref(false);

		const contextMenu = ref<HTMLElement | null>();
		const previousActiveElement = ref<HTMLElement | null>();
		const items = ref<ContextMenuItem[]>([]);
		const activeItem = ref(-1);
		const style = ref({
			top: 0,
			left: 0,
		});

		const close = () => {
			if (!isOpen.value) {
				return;
			}

			isOpen.value = false;
			items.value = [];

			if (previousActiveElement.value) {
				previousActiveElement.value.focus();
				previousActiveElement.value = null;
			}
		};

		const enablePointerEvents = () => {
			passthrough.value = false;
			document.body.removeEventListener("pointerup", enablePointerEvents);
		};

		const containerClick = (event: MouseEvent) => {
			if (event.currentTarget === event.target) {
				close();
			}
		};

		const positionContextMenu = (event: MouseEvent) => {
			const element = event.target as HTMLElement;

			if (!contextMenu.value) {
				return;
			}

			const menuEl = contextMenu.value.querySelector("#context-menu") as HTMLElement | null;
			const menuWidth = menuEl?.offsetWidth || contextMenu.value.offsetWidth;
			const menuHeight = menuEl?.offsetHeight || contextMenu.value.offsetHeight;

			if (element && element.classList.contains("menu")) {
				return {
					left: Math.max(
						4,
						element.getBoundingClientRect().left - (menuWidth - element.offsetWidth)
					),
					top: Math.max(4, element.getBoundingClientRect().top + element.offsetHeight),
				};
			}

			const offset = {left: event.pageX, top: event.pageY};

			if (window.innerWidth - offset.left < menuWidth) {
				offset.left = Math.max(4, window.innerWidth - menuWidth - 4);
			}

			if (window.innerHeight - offset.top < menuHeight) {
				offset.top = Math.max(4, window.innerHeight - menuHeight - 4);
			}

			return offset;
		};

		// Third-party themes style `#context-menu` / `.context-menu-item` directly (often
		// without CSS variables), while nested `.context-menu-submenu` lists are new and
		// unknown to them. Copy the live computed colors of the themed root menu into custom
		// properties on the root so every nested submenu (Oper, X-Lines, Force, OperServ,
		// custom Popups) matches the active theme.
		const syncThemeColors = () => {
			const menuEl = contextMenu.value?.querySelector("#context-menu") as
				| HTMLElement
				| null
				| undefined;

			if (!menuEl) {
				return;
			}

			const menuStyle = window.getComputedStyle(menuEl);

			const isTransparent = (value: string) => {
				if (!value || value === "transparent") {
					return true;
				}

				const match = /^(?:rgba?|hsla?)\((.*)\)$/.exec(value);

				if (!match) {
					return false;
				}

				// Only a fully transparent color has a zero alpha component (4th value).
				const parts = match[1].split(/[\s,/]+/).filter(Boolean);
				return parts.length >= 4 && parseFloat(parts[3]) === 0;
			};

			let background = menuStyle.backgroundColor;

			if (isTransparent(background)) {
				// Fall back to the nearest painted ancestor, then the chat window.
				let parent: HTMLElement | null = menuEl.parentElement;

				while (parent && isTransparent(background)) {
					background = window.getComputedStyle(parent).backgroundColor;
					parent = parent.parentElement;
				}
			}

			if (!isTransparent(background)) {
				menuEl.style.setProperty("--lounge-ctx-bg", background);
			}

			const itemEl = menuEl.querySelector(
				":scope > .context-menu-item"
			) as HTMLElement | null;
			const color = itemEl ? window.getComputedStyle(itemEl).color : menuStyle.color;

			if (color) {
				menuEl.style.setProperty("--lounge-ctx-color", color);
			}

			if (menuStyle.borderTopStyle !== "none" && !isTransparent(menuStyle.borderTopColor)) {
				menuEl.style.setProperty("--lounge-ctx-border", menuStyle.borderTopColor);
			}

			if (menuStyle.boxShadow && menuStyle.boxShadow !== "none") {
				menuEl.style.setProperty("--lounge-ctx-shadow", menuStyle.boxShadow);
			}

			const dividerEl = menuEl.querySelector(
				":scope > .context-menu-divider"
			) as HTMLElement | null;

			if (dividerEl) {
				const divider = window.getComputedStyle(dividerEl).backgroundColor;

				if (!isTransparent(divider)) {
					menuEl.style.setProperty("--lounge-ctx-divider", divider);
				}
			}
		};

		const hoverItem = (id: number) => {
			activeItem.value = id;
		};

		const clickItem = (item: ContextMenuItem) => {
			if (item.type === "submenu" || item.type === "divider") {
				return;
			}

			close();

			if ("action" in item && item.action) {
				item.action();
			} else if ("link" in item && item.link) {
				router.push(item.link).catch(() => {
					// eslint-disable-next-line no-console
					console.error("Failed to navigate to", item.link);
				});
			}
		};

		const clickActiveItem = () => {
			if (items.value[activeItem.value]) {
				clickItem(items.value[activeItem.value]);
			}
		};

		const open = (event: MouseEvent, newItems: ContextMenuItem[]) => {
			if (!newItems || newItems.length === 0) {
				return;
			}

			event.preventDefault();

			previousActiveElement.value = document.activeElement as HTMLElement;
			items.value = newItems;
			activeItem.value = 0;
			isOpen.value = true;

			nextTick(() => {
				syncThemeColors();

				const pos = positionContextMenu(event);

				if (!pos) {
					return;
				}

				style.value.left = pos.left;
				style.value.top = pos.top;
				contextMenu.value?.focus();
			}).catch((e) => {
				// eslint-disable-next-line no-console
				console.error(e);
			});
		};

		const openChannelContextMenu = (data: {
			event: MouseEvent;
			channel: ClientChan;
			network: ClientNetwork;
		}) => {
			if (data.event.type === "contextmenu") {
				passthrough.value = true;
				document.body.addEventListener("pointerup", enablePointerEvents, {
					passive: true,
				});
			}

			const newItems = generateChannelContextMenu(store, data.channel, data.network);
			open(data.event, newItems);
		};

		const openInlineChannelContextMenu = (data: {channel: string; event: MouseEvent}) => {
			const {network} = store.state.activeChannel;
			const newItems = generateInlineChannelContextMenu(store, data.channel, network);

			open(data.event, newItems);
		};

		const openUserContextMenu = (data: {
			user: Pick<ClientUser, "nick" | "modes">;
			event: MouseEvent;
			fromNicklist?: boolean;
		}) => {
			const {network, channel} = store.state.activeChannel;

			const newItems = generateUserContextMenu(
				store,
				channel,
				network,
				channel.users.find((u) => u.nick === data.user.nick) || {
					nick: data.user.nick,
					modes: [],
				},
				{fromNicklist: Boolean(data.fromNicklist)}
			);
			open(data.event, newItems);
		};

		const openMessageContextMenu = (data: {
			event: MouseEvent;
			channel: ClientChan;
			network: ClientNetwork;
			message: ClientMessage;
			url?: string;
		}) => {
			const newItems = generateMessageContextMenu(
				store,
				data.channel,
				data.network,
				data.message,
				{url: data.url}
			);
			open(data.event, newItems);
		};

		const openUrlContextMenu = (data: {
			event: MouseEvent;
			channel: ClientChan;
			network: ClientNetwork;
			url: string;
			message?: ClientMessage;
		}) => {
			const newItems = generateUrlContextMenu(
				store,
				data.channel,
				data.network,
				data.url,
				data.message
			);
			open(data.event, newItems);
		};

		const openChatContextMenu = (data: {
			event: MouseEvent;
			channel: ClientChan;
			network: ClientNetwork;
		}) => {
			const newItems = generateChatContextMenu(store, data.channel, data.network);
			open(data.event, newItems);
		};

		const navigateMenu = (direction: number) => {
			let currentIndex = activeItem.value;
			currentIndex += direction;

			const nextItem = items.value[currentIndex];

			if (nextItem && "type" in nextItem && nextItem.type === "divider") {
				currentIndex += direction;
			}

			if (currentIndex < 0) {
				currentIndex += items.value.length;
			}

			if (currentIndex > items.value.length - 1) {
				currentIndex -= items.value.length;
			}

			activeItem.value = currentIndex;
		};

		onMounted(() => {
			eventbus.on("escapekey", close);
			eventbus.on("contextmenu:cancel", close);
			eventbus.on("contextmenu:user", openUserContextMenu);
			eventbus.on("contextmenu:channel", openChannelContextMenu);
			eventbus.on("contextmenu:inline-channel", openInlineChannelContextMenu);
			eventbus.on("contextmenu:message", openMessageContextMenu);
			eventbus.on("contextmenu:url", openUrlContextMenu);
			eventbus.on("contextmenu:chat", openChatContextMenu);
		});

		onUnmounted(() => {
			eventbus.off("escapekey", close);
			eventbus.off("contextmenu:cancel", close);
			eventbus.off("contextmenu:user", openUserContextMenu);
			eventbus.off("contextmenu:channel", openChannelContextMenu);
			eventbus.off("contextmenu:inline-channel", openInlineChannelContextMenu);
			eventbus.off("contextmenu:message", openMessageContextMenu);
			eventbus.off("contextmenu:url", openUrlContextMenu);
			eventbus.off("contextmenu:chat", openChatContextMenu);

			close();
		});

		return {
			isOpen,
			items,
			activeItem,
			style,
			contextMenu,
			passthrough,
			close,
			containerClick,
			navigateMenu,
			hoverItem,
			clickItem,
			clickActiveItem,
		};
	},
});
</script>
