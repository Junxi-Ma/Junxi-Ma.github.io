import { solve } from "./solver.js";

self.onmessage = (event) => {
	const { id, facelets, opts } = event.data || {};
	try {
		const result = solve(facelets, opts || {});
		self.postMessage({ id, result });
	} catch (error) {
		self.postMessage({
			id,
			error: {
				message: error?.message || String(error),
				code: error?.code || "",
			},
		});
	}
};
