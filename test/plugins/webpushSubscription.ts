import {normalizePushSubscription} from "../../server/plugins/webpushSubscription";

describe("Web Push subscription validation", function () {
	const subscription = {
		endpoint: "https://push.example/subscription",
		keys: {
			p256dh: "BElongPublicKey_123",
			auth: "authSecret_123",
		},
	};

	it("accepts a bounded HTTPS subscription", function () {
		expect(normalizePushSubscription(subscription)).toEqual(subscription);
	});

	it("rejects insecure, oversized, and malformed subscription values", function () {
		expect(
			normalizePushSubscription({
				...subscription,
				endpoint: "http://push.example/subscription",
			})
		).toBeNull();
		expect(
			normalizePushSubscription({
				...subscription,
				endpoint: `https://push.example/${"a".repeat(2049)}`,
			})
		).toBeNull();
		expect(
			normalizePushSubscription({
				...subscription,
				keys: {...subscription.keys, p256dh: "!"},
			})
		).toBeNull();
	});
});
