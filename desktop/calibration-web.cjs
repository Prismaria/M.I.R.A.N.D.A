const { randomUUID } = require("node:crypto");
const { readFile } = require("node:fs/promises");
const { createServer } = require("node:http");
const path = require("node:path");

function createCalibrationWeb(root, dispatch, presenceChanged) {
  const prefix = `/calibration/${randomUUID()}/`;
  const pages = {
    "": ["ui/calibration.html", "text/html; charset=utf-8"],
    "console.css": ["ui/console.css", "text/css; charset=utf-8"],
    "calibration.js": ["dist/calibration-page.js", "text/javascript; charset=utf-8"],
  };
  const visitors = new Set();
  let origin;
  let listening;
  const server = createServer(async (request, response) => {
    response.setHeader("Cache-Control", "no-store");
    response.setHeader("Referrer-Policy", "no-referrer");
    response.setHeader("Content-Security-Policy",
      "default-src 'self'; script-src 'self' blob:; media-src 'self' blob:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'");
    if (!origin || request.headers.host !== origin.slice("http://".length) ||
        !request.url.startsWith(prefix)) {
      response.writeHead(404).end();
      return;
    }
    const route = request.url.slice(prefix.length);
    try {
      if (request.method === "GET" && Object.hasOwn(pages, route)) {
        const [file, type] = pages[route];
        const contents = await readFile(path.join(root, file));
        response.writeHead(200, { "Content-Type": type }).end(contents);
      } else if (request.method === "GET" && route === "presence") {
        if (request.headers["sec-fetch-site"] === "cross-site") {
          response.writeHead(403).end();
          return;
        }
        visitors.add(response);
        if (visitors.size === 1) presenceChanged(true);
        response.on("close", () => {
          if (visitors.delete(response) && !visitors.size) presenceChanged(false);
        });
        response.writeHead(200, { "Content-Type": "text/event-stream" });
        response.write("event: ready\ndata: connected\n\n");
      } else if (request.method === "POST" && route === "api") {
        if (request.headers.origin !== origin || request.headers["content-type"] !== "application/json") {
          response.writeHead(403).end();
          return;
        }
        const chunks = [];
        for await (const chunk of request) chunks.push(chunk);
        const { operation, data } = JSON.parse(Buffer.concat(chunks).toString("utf8"));
        if (operation === "save") data.audio = Buffer.from(data.audio, "base64");
        const result = await dispatch(operation, data);
        if (operation === "audio") {
          response.writeHead(200, { "Content-Type": "audio/wav" }).end(result);
        } else {
          response.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify(result ?? null));
        }
      } else {
        response.writeHead(404).end();
      }
    } catch (error) {
      response.writeHead(400, { "Content-Type": "text/plain; charset=utf-8" }).end(error.message);
    }
  });
  return {
    url() {
      listening ??= new Promise((resolve, reject) => {
        server.once("error", reject);
        server.listen(0, "127.0.0.1", () => {
          origin = `http://127.0.0.1:${server.address().port}`;
          resolve(origin + prefix);
        });
      }).catch((error) => {
        listening = undefined;
        throw error;
      });
      return listening;
    },
    stop() {
      server.close();
      server.closeAllConnections();
    },
  };
}

module.exports = { createCalibrationWeb };
