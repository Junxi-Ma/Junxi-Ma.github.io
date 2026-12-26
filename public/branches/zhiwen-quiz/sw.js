/* 知问题库离线壳缓存。发布新版本时同步更新 CACHE_NAME。 */

const CACHE_NAME = "zhiwen-quiz-shell-v6-2026-12-26";
const SHELL_URL = new URL("./index.html", self.location.href).href;
const PRECACHE_URLS = [
	"./index.html",
	"./styles.css",
	"./vendor/lucide-subset.js",
	"./js/app.js",
	"./js/study.js",
	"./js/parser.js",
	"./js/store.js",
	"./js/cloud.js",
	"./js/sync-core.js",
	"./assets/brand/zhiwen-light.webp",
	"./assets/brand/zhiwen-dark.webp",
	"./assets/brand/zhiwen-mark-light.webp",
	"./assets/brand/zhiwen-mark-dark.webp",
	"./assets/ink-landscape.webp",
	"./data/banks-index.json",
	"./data/party-exam.json",
];

function absoluteUrl(value) {
	return new URL(value, self.location.href).href;
}

async function staleWhileRevalidate(event, request, fallbackRequest = request) {
	const cachePromise = caches.open(CACHE_NAME);
	const networkPromise = cachePromise.then(async (cache) => {
		try {
			const response = await fetch(request);
			if (response.ok) await cache.put(fallbackRequest, response.clone());
			return response;
		} catch {
			return null;
		}
	});
	event.waitUntil(networkPromise);
	const cached = await cachePromise.then((cache) => cache.match(fallbackRequest));
	if (cached) return cached;
	const fresh = await networkPromise;
	return fresh || Response.error();
}

async function cacheFirst(request) {
	const cache = await caches.open(CACHE_NAME);
	const cached = await cache.match(request);
	if (cached) return cached;
	const response = await fetch(request);
	if (response.ok) await cache.put(request, response.clone());
	return response;
}

self.addEventListener("install", (event) => {
	event.waitUntil(
		caches
			.open(CACHE_NAME)
			.then((cache) =>
				cache.addAll(
					PRECACHE_URLS.map(
						(url) => new Request(absoluteUrl(url), { cache: "reload" }),
					),
				),
			)
			.then(() => self.skipWaiting()),
	);
});

self.addEventListener("activate", (event) => {
	event.waitUntil(
		caches
			.keys()
			.then((keys) =>
				Promise.all(
					keys
						.filter(
							(key) =>
								key.startsWith("zhiwen-quiz-shell-") && key !== CACHE_NAME,
						)
						.map((key) => caches.delete(key)),
				),
			)
			.then(() => self.clients.claim()),
	);
});

self.addEventListener("fetch", (event) => {
	const { request } = event;
	if (request.method !== "GET") return;
	const url = new URL(request.url);
	const scope = new URL(self.registration.scope);
	if (url.origin !== scope.origin || !url.pathname.startsWith(scope.pathname)) return;
	if (url.pathname.endsWith("/sw.js")) return;

	if (request.mode === "navigate") {
		event.respondWith(staleWhileRevalidate(event, request, SHELL_URL));
		return;
	}

	if (url.pathname.startsWith(`${scope.pathname}data/`)) {
		event.respondWith(staleWhileRevalidate(event, request));
		return;
	}

	event.respondWith(cacheFirst(request));
});
