#!/usr/bin/env node
/** Tiny static server for local use and tests. No dependencies. */
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const siteRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const TYPES = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8", ".webmanifest": "application/manifest+json", ".svg": "image/svg+xml",
  ".png": "image/png", ".jpg": "image/jpeg", ".ico": "image/x-icon", ".pdf": "application/pdf",
  ".woff": "font/woff", ".woff2": "font/woff2"
};

export function serve({ root = siteRoot, port = 0 } = {}) {
  const server = http.createServer((request, response) => {
    let file;
    try { file = path.join(root, decodeURIComponent(new URL(request.url, "http://localhost").pathname)); } catch { response.writeHead(400).end(); return; }
    if (file !== root && !file.startsWith(root + path.sep)) { response.writeHead(403).end(); return; }
    if (fs.existsSync(file) && fs.statSync(file).isDirectory()) {
      if (!request.url.split("?")[0].endsWith("/")) { response.writeHead(301, { Location: `${request.url.split("?")[0]}/` }).end(); return; }
      file = path.join(file, "index.html");
    }
    if (!fs.existsSync(file)) { response.writeHead(404, { "Content-Type": "text/plain" }).end("Not found"); return; }
    response.writeHead(200, { "Content-Type": TYPES[path.extname(file).toLowerCase()] || "application/octet-stream", "Cache-Control": "no-cache" });
    fs.createReadStream(file).pipe(response);
  });
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, "127.0.0.1", () => resolve({ url: `http://127.0.0.1:${server.address().port}`, close: () => new Promise(done => { server.closeAllConnections(); server.close(done); }) }));
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const site = await serve({ port: Number(process.env.PORT) || 8080 });
  console.log(`Fillvisa OS is running at ${site.url}  (Ctrl+C to stop)`);
}
