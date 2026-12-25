type AttemptState = {
	windowStart: number;
	attempts: number;
	pending: number;
	blockedUntil: number;
};

const windowMs = 15 * 60 * 1000;
const maxAttempts = 5;
const maxPendingAttempts = 3;
const maxEntries = 10_000;

export default class AuthenticationAttemptLimiter {
	private attempts = new Map<string, AttemptState>();
	private sincePrune = 0;

	tryStart(ip: string, username: string, now = Date.now()): boolean {
		if (++this.sincePrune >= 64 || this.attempts.size >= maxEntries) {
			this.prune(now);
		}

		const key = this.getKey(ip, username);
		let state = this.attempts.get(key);

		if (!state) {
			if (this.attempts.size >= maxEntries) {
				return false;
			}

			state = {windowStart: now, attempts: 0, pending: 0, blockedUntil: 0};
			this.attempts.set(key, state);
		} else if (state.pending === 0 && now - state.windowStart >= windowMs) {
			state.windowStart = now;
			state.attempts = 0;
			state.blockedUntil = 0;
		}

		if (
			now < state.blockedUntil ||
			state.attempts >= maxAttempts ||
			state.pending >= maxPendingAttempts
		) {
			return false;
		}

		state.attempts++;
		state.pending++;
		return true;
	}

	finish(ip: string, username: string, success: boolean, now = Date.now()) {
		const key = this.getKey(ip, username);
		const state = this.attempts.get(key);

		if (!state) {
			return;
		}

		state.pending = Math.max(0, state.pending - 1);

		if (success) {
			this.attempts.delete(key);
		} else if (state.attempts >= maxAttempts) {
			state.blockedUntil = now + windowMs;
		}
	}

	private getKey(ip: string, username: string) {
		return `${ip}\0${username.toLowerCase()}`;
	}

	private prune(now: number) {
		this.sincePrune = 0;

		for (const [key, state] of this.attempts) {
			if (
				state.pending === 0 &&
				now >= Math.max(state.blockedUntil, state.windowStart + windowMs)
			) {
				this.attempts.delete(key);
			}
		}
	}
}
