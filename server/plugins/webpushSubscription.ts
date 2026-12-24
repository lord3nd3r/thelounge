import _ from "lodash";

export type ValidPushSubscription = {
	endpoint: string;
	keys: {
		p256dh: string;
		auth: string;
	};
};

export function normalizePushSubscription(value: unknown): ValidPushSubscription | null {
	if (!_.isPlainObject(value)) {
		return null;
	}

	const subscription = value as Record<string, unknown>;

	if (!_.isPlainObject(subscription.keys)) {
		return null;
	}

	const keys = subscription.keys as Record<string, unknown>;
	const endpoint = subscription.endpoint;
	const p256dh = keys.p256dh;
	const auth = keys.auth;

	if (
		typeof endpoint !== "string" ||
		endpoint.length > 2048 ||
		typeof p256dh !== "string" ||
		p256dh.length > 256 ||
		!/^[A-Za-z0-9_-]+={0,2}$/.test(p256dh) ||
		typeof auth !== "string" ||
		auth.length > 256 ||
		!/^[A-Za-z0-9_-]+={0,2}$/.test(auth)
	) {
		return null;
	}

	try {
		const url = new URL(endpoint);

		if (url.protocol !== "https:" || !url.hostname || url.username || url.password) {
			return null;
		}
	} catch {
		return null;
	}

	return {endpoint, keys: {p256dh, auth}};
}
