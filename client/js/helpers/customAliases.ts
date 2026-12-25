export function getCustomAliasCommands(
	rawAliases: unknown,
	networkName?: string,
	channelName?: string
): string[] {
	if (typeof rawAliases !== "string" || !rawAliases.trim() || rawAliases.length > 32_768) {
		return [];
	}

	try {
		const parsed: unknown = JSON.parse(rawAliases);

		if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
			return [];
		}

		const matchesScope = (pattern: unknown, value?: string): boolean => {
			if (typeof pattern !== "string" || !pattern.trim()) {
				return true;
			}

			if (!value) {
				return false;
			}

			const p = pattern.trim().toLowerCase();
			const v = value.toLowerCase();

			if (!p.includes("*")) {
				return p === v;
			}

			const escaped = p.replace(/[.+?^$()|[\]\\]/g, "\\$&").replace(/\*/g, ".*");
			return new RegExp("^" + escaped + "$", "i").test(v);
		};

		const result: string[] = [];

		for (const [key, def] of Object.entries(parsed as Record<string, unknown>)) {
			const clean = key.trim().replace(/^\/+/, "").toLowerCase();

			if (!clean || !/^[a-z0-9_-]{1,32}$/.test(clean)) {
				continue;
			}

			if (typeof def === "string") {
				result.push("/" + clean);
				continue;
			}

			if (def && typeof def === "object" && !Array.isArray(def)) {
				const rec = def as Record<string, any>;
				const netPat = rec.when?.network ?? rec.network;
				const chanPat = rec.when?.channel ?? rec.channel;

				if (matchesScope(netPat, networkName) && matchesScope(chanPat, channelName)) {
					result.push("/" + clean);
				}
			}
		}

		return result;
	} catch {
		return [];
	}
}
