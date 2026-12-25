export type RateLimiterOptions = {
	scriptBurst?: number;
	scriptRefillPerSec?: number;
	userBurst?: number;
	userRefillPerSec?: number;
	now?: () => number;
};

type BucketState = {
	tokens: number;
	lastRefillAt: number;
};

export type RateLimitCheckResult = {
	allowed: boolean;
	retryAfterMs: number;
	scope?: "script" | "user";
};

export class ScriptRateLimiter {
	private readonly scriptBurst: number;
	private readonly scriptRefillPerSec: number;
	private readonly userBurst: number;
	private readonly userRefillPerSec: number;
	private readonly now: () => number;

	private readonly scriptBuckets = new Map<string, BucketState>();
	private userBucket: BucketState;

	constructor(options: RateLimiterOptions = {}) {
		this.scriptBurst = Math.max(1, options.scriptBurst ?? 10);
		this.scriptRefillPerSec = Math.max(0.1, options.scriptRefillPerSec ?? 2);
		this.userBurst = Math.max(1, options.userBurst ?? 30);
		this.userRefillPerSec = Math.max(0.1, options.userRefillPerSec ?? 5);
		this.now = options.now ?? (() => Date.now());
		this.userBucket = {
			tokens: this.userBurst,
			lastRefillAt: this.now(),
		};
	}

	consume(scriptId: string, cost = 1): RateLimitCheckResult {
		const currentTime = this.now();
		const normalizedCost = Math.max(1, cost);

		this.refillBucket(this.userBucket, this.userBurst, this.userRefillPerSec, currentTime);

		if (this.userBucket.tokens < normalizedCost) {
			const deficit = normalizedCost - this.userBucket.tokens;
			return {
				allowed: false,
				retryAfterMs: Math.ceil((deficit / this.userRefillPerSec) * 1000),
				scope: "user",
			};
		}

		let scriptBucket = this.scriptBuckets.get(scriptId);

		if (!scriptBucket) {
			scriptBucket = {
				tokens: this.scriptBurst,
				lastRefillAt: currentTime,
			};
			this.scriptBuckets.set(scriptId, scriptBucket);
		} else {
			this.refillBucket(scriptBucket, this.scriptBurst, this.scriptRefillPerSec, currentTime);
		}

		if (scriptBucket.tokens < normalizedCost) {
			const deficit = normalizedCost - scriptBucket.tokens;
			return {
				allowed: false,
				retryAfterMs: Math.ceil((deficit / this.scriptRefillPerSec) * 1000),
				scope: "script",
			};
		}

		this.userBucket.tokens -= normalizedCost;
		scriptBucket.tokens -= normalizedCost;

		return {
			allowed: true,
			retryAfterMs: 0,
		};
	}

	resetScript(scriptId: string) {
		this.scriptBuckets.delete(scriptId);
	}

	resetAll() {
		this.scriptBuckets.clear();
		this.userBucket = {
			tokens: this.userBurst,
			lastRefillAt: this.now(),
		};
	}

	private refillBucket(
		bucket: BucketState,
		capacity: number,
		refillPerSec: number,
		currentTime: number
	) {
		const elapsedMs = Math.max(0, currentTime - bucket.lastRefillAt);

		if (elapsedMs === 0) {
			return;
		}

		const added = (elapsedMs / 1000) * refillPerSec;
		bucket.tokens = Math.min(capacity, bucket.tokens + added);
		bucket.lastRefillAt = currentTime;
	}
}

export type RecursionScope = "event" | "input" | "ipc";

export class RecursionGuard {
	private readonly maxDepth: number;
	private readonly depths = new Map<RecursionScope, number>();

	constructor(maxDepth = 4) {
		this.maxDepth = Math.max(1, maxDepth);
	}

	getDepth(scope: RecursionScope): number {
		return this.depths.get(scope) ?? 0;
	}

	enter(scope: RecursionScope): boolean {
		const current = this.getDepth(scope);

		if (current >= this.maxDepth) {
			return false;
		}

		this.depths.set(scope, current + 1);
		return true;
	}

	exit(scope: RecursionScope) {
		const current = this.getDepth(scope);

		if (current <= 1) {
			this.depths.delete(scope);
		} else {
			this.depths.set(scope, current - 1);
		}
	}

	run<T>(scope: RecursionScope, fn: () => T): {executed: boolean; value?: T} {
		if (!this.enter(scope)) {
			return {executed: false};
		}

		try {
			return {executed: true, value: fn()};
		} finally {
			this.exit(scope);
		}
	}
}
