export default (stringUri: string) => {
	let uri: URL;

	try {
		uri = new URL(stringUri);
	} catch {
		return {};
	}

	if (uri.protocol !== "irc:" && uri.protocol !== "ircs:") {
		return;
	}

	if (!uri.hostname) {
		return {};
	}

	const tls = uri.protocol === "ircs:";

	// The connect window handles channel separators and missing # prefixes.
	return {
		name: uri.hostname,
		host: uri.hostname,
		port: uri.port || (tls ? "6697" : "6667"),
		join: uri.pathname.slice(1) + uri.hash,
		tls,
	};
};
