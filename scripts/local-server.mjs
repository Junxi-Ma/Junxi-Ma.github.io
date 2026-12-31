import { createReadStream, existsSync } from "node:fs";
import { stat } from "node:fs/promises";
import http from "node:http";
import path from "node:path";

const ROOT = path.resolve(process.cwd(), "dist");
const HOST = process.env.HOST || "127.0.0.1";
const PORT = Number(process.env.PORT || 4323);
const BODY_LIMIT = 16 * 1024 * 1024;
const RESPONSE_LIMIT = 32 * 1024 * 1024;
const UPSTREAM_TIMEOUT_MS = 30_000;

const MIME = {
	".avif": "image/avif",
	".css": "text/css; charset=utf-8",
	".gif": "image/gif",
	".html": "text/html; charset=utf-8",
	".ico": "image/x-icon",
	".jpeg": "image/jpeg",
	".jpg": "image/jpeg",
	".js": "text/javascript; charset=utf-8",
	".json": "application/json; charset=utf-8",
	".map": "application/json; charset=utf-8",
	".mjs": "text/javascript; charset=utf-8",
	".mp3": "audio/mpeg",
	".mp4": "video/mp4",
	".ogg": "audio/ogg",
	".png": "image/png",
	".svg": "image/svg+xml",
	".txt": "text/plain; charset=utf-8",
	".wasm": "application/wasm",
	".webm": "video/webm",
	".webp": "image/webp",
	".woff": "font/woff",
	".woff2": "font/woff2",
	".xml": "application/xml; charset=utf-8",
};

if (!existsSync(path.join(ROOT, "index.html"))) {
	console.error("dist/index.html 不存在。请先运行 npm run build。");
	process.exit(1);
}

function proxyPath(pathname) {
	if (/^\/api\/opencode-go\/systemone\/?$/.test(pathname)) {
		return {
			url: "https://opencode.ai/inference/go/systemone/v1/systemone",
			method: "POST",
		};
	}
	if (/^\/api\/opencode-go\/models\/?$/.test(pathname)) {
		return {
			url: "https://opencode.ai/zen/go/v1/models",
			method: "GET",
		};
	}
	return null;
}

async function readRequestBody(req) {
	const chunks = [];
	let size = 0;
	for await (const chunk of req) {
		size += chunk.length;
		if (size > BODY_LIMIT) throw new Error("请求体超过 16 MB");
		chunks.push(chunk);
	}
	return Buffer.concat(chunks);
}

async function readResponseBody(response, limit) {
	if (!response.body) return Buffer.alloc(0);
	const reader = response.body.getReader();
	const chunks = [];
	let size = 0;
	while (true) {
		const { done, value } = await reader.read();
		if (done) break;
		size += value.byteLength;
		if (size > limit) {
			await reader.cancel();
			throw new Error("upstream response too large");
		}
		chunks.push(Buffer.from(value));
	}
	return Buffer.concat(chunks);
}

async function proxy(req, res, target) {
	if (req.method !== target.method) {
		res.writeHead(405, { "content-type": "application/json; charset=utf-8" });
		res.end(JSON.stringify({ error: { message: "Method not allowed" } }));
		return;
	}

	const headers = {};
	for (const name of ["accept", "authorization", "content-type", "x-opencode-session"]) {
		const value = req.headers[name];
		if (typeof value === "string" && value) headers[name] = value;
	}

	try {
		const body =
			req.method === "POST" ? await readRequestBody(req) : undefined;
		const upstream = await fetch(target.url, {
			method: target.method,
			headers,
			body,
			signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
		});
		const payload = await readResponseBody(upstream, RESPONSE_LIMIT);
		res.writeHead(upstream.status, {
			"content-type":
				upstream.headers.get("content-type") ||
				"application/json; charset=utf-8",
			"cache-control": "no-store",
			"x-content-type-options": "nosniff",
		});
		res.end(payload);
	} catch (error) {
		console.warn("[proxy]", error?.message || String(error));
		res.writeHead(502, { "content-type": "application/json; charset=utf-8" });
		res.end(
			JSON.stringify({
				error: {
					message: "OpenCode Go 本地代理失败，请稍后重试",
				},
			})
		);
	}
}

async function findFile(pathname) {
	let safePath;
	try {
		safePath = decodeURIComponent(pathname);
	} catch {
		return null;
	}

	const candidates = [];
	if (safePath.endsWith("/")) candidates.push(`${safePath}index.html`);
	else {
		candidates.push(safePath);
		candidates.push(`${safePath}/index.html`);
		candidates.push(`${safePath}.html`);
	}

	for (const candidate of candidates) {
		const resolved = path.resolve(ROOT, `.${candidate}`);
		if (resolved !== ROOT && !resolved.startsWith(`${ROOT}${path.sep}`)) continue;
		try {
			const info = await stat(resolved);
			if (info.isFile()) return { file: resolved, info };
		} catch {
			/* Try the next extension or directory index. */
		}
	}
	return null;
}

async function serveStatic(req, res, pathname) {
	if (!["GET", "HEAD"].includes(req.method || "")) {
		res.writeHead(405, { "content-type": "text/plain; charset=utf-8" });
		res.end("Method not allowed");
		return;
	}

	const found =
		(await findFile(pathname)) ||
		(await findFile("/404.html"));
	if (!found) {
		res.writeHead(404, { "content-type": "text/plain; charset=utf-8" });
		res.end("Not found");
		return;
	}

	const ext = path.extname(found.file).toLowerCase();
	const isHtml = ext === ".html";
	const isFingerprinted = pathname.startsWith("/_astro/");
	res.writeHead(isHtml && pathname !== "/404.html" ? 200 : isHtml ? 404 : 200, {
		"content-type": MIME[ext] || "application/octet-stream",
		"content-length": found.info.size,
		"cache-control": isFingerprinted
			? "public, max-age=31536000, immutable"
			: "no-cache",
		"x-content-type-options": "nosniff",
	});

	if (req.method === "HEAD") {
		res.end();
		return;
	}
	createReadStream(found.file).pipe(res);
}

const server = http.createServer(async (req, res) => {
	const url = new URL(req.url || "/", `http://${HOST}:${PORT}`);
	const target = proxyPath(url.pathname);
	if (target) {
		await proxy(req, res, target);
		return;
	}
	await serveStatic(req, res, url.pathname);
});

server.listen(PORT, HOST, () => {
	console.log(`Local site: http://${HOST}:${PORT}/`);
	console.log(`Jev tool:   http://${HOST}:${PORT}/tools/jev/`);
	console.log("OpenCode Go proxy: /api/opencode-go/*");
});
