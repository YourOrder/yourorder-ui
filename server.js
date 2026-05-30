const http = require("http");
const fs = require("fs");
const path = require("path");

const PORT = Number(process.env.PORT || 5174);
const HOST = process.env.HOST || "127.0.0.1";
const GATEWAY = process.env.GATEWAY_URL || "http://127.0.0.1:8080";
const PUBLIC_DIR = path.join(__dirname, "public");

const routes = new Map([
  ["/", "index.html"],
  ["/login", "login.html"],
  ["/products", "products.html"],
  ["/merchant", "merchant.html"],
  ["/admin", "admin.html"]
]);

const contentTypes = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8"
};

function send(res, status, body, type = "text/plain; charset=utf-8") {
  res.writeHead(status, { "Content-Type": type });
  res.end(body);
}

function serveStatic(req, res) {
  const url = new URL(req.url, `http://${req.headers.host}`);
  const routeFile = routes.get(url.pathname);
  const relativePath = routeFile || url.pathname.replace(/^\/+/, "");
  const filePath = path.normalize(path.join(PUBLIC_DIR, relativePath));

  if (!filePath.startsWith(PUBLIC_DIR)) {
    send(res, 403, "Forbidden");
    return;
  }

  fs.readFile(filePath, (err, data) => {
    if (err) {
      send(res, 404, "Not found");
      return;
    }

    send(res, 200, data, contentTypes[path.extname(filePath)] || "application/octet-stream");
  });
}

function proxy(req, res) {
  const url = new URL(req.url, `http://${req.headers.host}`);
  const targetPath = url.searchParams.get("path");

  if (!targetPath || !targetPath.startsWith("/")) {
    send(res, 400, JSON.stringify({ error: "path query parameter is required" }), "application/json; charset=utf-8");
    return;
  }

  const target = new URL(targetPath, GATEWAY);
  const headers = { ...req.headers, host: target.host };
  delete headers.connection;
  delete headers["content-length"];

  const proxyReq = http.request(target, {
    method: req.method,
    headers
  }, (proxyRes) => {
    const responseHeaders = { ...proxyRes.headers };
    delete responseHeaders["transfer-encoding"];
    res.writeHead(proxyRes.statusCode || 500, responseHeaders);
    proxyRes.pipe(res);
  });

  proxyReq.on("error", (error) => {
    send(res, 502, JSON.stringify({ error: error.message }), "application/json; charset=utf-8");
  });

  req.pipe(proxyReq);
}

http.createServer((req, res) => {
  if (req.url.startsWith("/api/proxy")) {
    proxy(req, res);
    return;
  }

  serveStatic(req, res);
}).listen(PORT, HOST, () => {
  console.log(`YourOrder web app: http://${HOST}:${PORT}`);
  console.log(`gateway=${GATEWAY}`);
});
