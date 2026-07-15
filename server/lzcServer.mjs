import { createServer } from "node:http";
import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { codexGenerateMiddleware } from "./codex/api.mjs";

const serverDir = path.dirname(fileURLToPath(import.meta.url));
const distDir = path.resolve(serverDir, "../dist");
const apiMiddleware = codexGenerateMiddleware();

const contentTypes = new Map([
  [".css", "text/css; charset=utf-8"],
  [".gif", "image/gif"],
  [".html", "text/html; charset=utf-8"],
  [".ico", "image/x-icon"],
  [".jpg", "image/jpeg"],
  [".jpeg", "image/jpeg"],
  [".js", "text/javascript; charset=utf-8"],
  [".json", "application/json; charset=utf-8"],
  [".png", "image/png"],
  [".svg", "image/svg+xml"],
  [".webp", "image/webp"],
]);

function securityHeaders(res) {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "no-referrer");
  res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
}

async function serveStatic(req, res) {
  if (!new Set(["GET", "HEAD"]).has(req.method ?? "GET")) {
    res.statusCode = 405;
    res.setHeader("Allow", "GET, HEAD");
    res.end("Method not allowed");
    return;
  }

  let pathname;
  try {
    pathname = decodeURIComponent(new URL(req.url ?? "/", "http://localhost").pathname);
  } catch {
    res.statusCode = 400;
    res.end("Bad request");
    return;
  }

  const requestedPath = pathname === "/" || pathname === "/open" || !path.extname(pathname)
    ? "index.html"
    : pathname.replace(/^\/+/, "");
  const filePath = path.resolve(distDir, requestedPath);
  if (filePath !== distDir && !filePath.startsWith(`${distDir}${path.sep}`)) {
    res.statusCode = 404;
    res.end("Not found");
    return;
  }

  try {
    const fileStat = await stat(filePath);
    if (!fileStat.isFile()) throw new Error("not a file");
    const body = await readFile(filePath);
    securityHeaders(res);
    res.statusCode = 200;
    res.setHeader("Content-Type", contentTypes.get(path.extname(filePath).toLowerCase()) || "application/octet-stream");
    res.setHeader(
      "Cache-Control",
      path.basename(filePath) === "index.html" ? "no-store" : "public, max-age=31536000, immutable",
    );
    res.setHeader("Content-Length", String(body.length));
    if (req.method === "HEAD") res.end();
    else res.end(body);
  } catch {
    res.statusCode = 404;
    res.end("Not found");
  }
}

export function createMintAtelierServer() {
  return createServer((req, res) => {
    securityHeaders(res);
    Promise.resolve(apiMiddleware(req, res, () => serveStatic(req, res))).catch(() => {
      if (!res.headersSent) {
        res.statusCode = 500;
        res.setHeader("Content-Type", "text/plain; charset=utf-8");
      }
      res.end("Internal server error");
    });
  });
}

if (fileURLToPath(import.meta.url) === path.resolve(process.argv[1] ?? "")) {
  const host = process.env.HOST || "0.0.0.0";
  const port = Number(process.env.PORT || 52880);
  const server = createMintAtelierServer();
  server.listen(port, host, () => {
    process.stdout.write(`Mint Atelier listening on ${host}:${port}\n`);
  });
}
