// The single address of the local Supabase: sends each path to its service, like Supabase's own
// gateway. It runs inside a container that shares the network of the others.
import { createServer, request } from "node:http";

const services = { "/auth/v1": 9999, "/rest/v1": 3000, "/storage/v1": 5000 };

createServer((req, res) => {
	const cors = {
		"access-control-allow-origin": req.headers.origin ?? "*",
		"access-control-allow-headers": req.headers["access-control-request-headers"] ?? "*",
		"access-control-allow-methods": "GET, POST, PUT, PATCH, DELETE, HEAD, OPTIONS",
		"access-control-expose-headers": "*",
	};
	if (req.method === "OPTIONS") return res.writeHead(204, cors).end();

	const prefix = Object.keys(services).find((path) => req.url.startsWith(`${path}/`));
	// Realtime is not part of the local setup.
	if (!prefix) return res.writeHead(404, cors).end();

	const upstream = request(
		{ host: "127.0.0.1", port: services[prefix], method: req.method, path: req.url.slice(prefix.length), headers: req.headers },
		(answer) => {
			const headers = Object.fromEntries(
				Object.entries(answer.headers).filter(([name]) => !name.startsWith("access-control-")),
			);
			res.writeHead(answer.statusCode, { ...headers, ...cors });
			answer.pipe(res);
		},
	);
	upstream.on("error", () => (res.headersSent ? res.destroy() : res.writeHead(502, cors).end()));
	req.pipe(upstream);
}).listen(8000, "0.0.0.0");
