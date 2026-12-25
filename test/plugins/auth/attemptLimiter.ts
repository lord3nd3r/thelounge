import AuthenticationAttemptLimiter from "../../../server/plugins/auth/attemptLimiter";

describe("AuthenticationAttemptLimiter", function () {
	it("blocks repeated failures for an IP and username, then resets", function () {
		const limiter = new AuthenticationAttemptLimiter();
		const startedAt = 1_000_000;

		for (let attempt = 0; attempt < 5; attempt++) {
			expect(limiter.tryStart("127.0.0.1", "alice", startedAt + attempt)).toBe(true);
			limiter.finish("127.0.0.1", "alice", false, startedAt + attempt);
		}

		expect(limiter.tryStart("127.0.0.1", "alice", startedAt + 10)).toBe(false);
		expect(limiter.tryStart("127.0.0.2", "alice", startedAt + 10)).toBe(true);
		expect(limiter.tryStart("127.0.0.1", "bob", startedAt + 10)).toBe(true);
		expect(limiter.tryStart("127.0.0.1", "alice", startedAt + 15 * 60 * 1000 + 1)).toBe(true);
	});

	it("limits concurrent attempts and clears the budget after success", function () {
		const limiter = new AuthenticationAttemptLimiter();

		expect(limiter.tryStart("127.0.0.1", "alice", 0)).toBe(true);
		expect(limiter.tryStart("127.0.0.1", "alice", 1)).toBe(true);
		expect(limiter.tryStart("127.0.0.1", "alice", 2)).toBe(true);
		expect(limiter.tryStart("127.0.0.1", "alice", 3)).toBe(false);
		limiter.finish("127.0.0.1", "alice", true, 4);
		expect(limiter.tryStart("127.0.0.1", "alice", 5)).toBe(true);
	});
});
