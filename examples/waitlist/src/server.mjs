// 順番待ちを HTTP で使えるようにする。GET /api で今の様子、POST /api/<操作> で { name } を渡す。
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";

const PAGE = new URL("./index.html", import.meta.url);
const OPERATIONS = ["join", "arrive", "cancel", "leave"];
const LONGEST_NAME = 20;
const LARGEST_BODY = 1000;

async function nameIn(request) {
  let body = "";
  for await (const chunk of request) {
    body += chunk;
    if (body.length > LARGEST_BODY) return undefined;
  }
  try {
    const name = JSON.parse(body)?.name;
    const trimmed = typeof name === "string" ? name.trim() : "";
    return trimmed !== "" && trimmed.length <= LONGEST_NAME ? trimmed : undefined;
  } catch {
    return undefined;
  }
}

export function serve(waitlist) {
  return createServer(async (request, response) => {
    const answer = (status, body) => {
      response.writeHead(status, { "content-type": "application/json; charset=utf-8" });
      response.end(JSON.stringify(body));
    };
    const { pathname } = new URL(request.url, "http://localhost");
    try {
      if (request.method === "GET" && pathname === "/") {
        const page = await readFile(PAGE);
        response.writeHead(200, { "content-type": "text/html; charset=utf-8" });
        return response.end(page);
      }
      if (request.method === "GET" && pathname === "/api") return answer(200, waitlist.look());
      const operation = OPERATIONS.find((o) => pathname === `/api/${o}`);
      if (request.method !== "POST" || !operation) return answer(404, { result: "not-found" });
      const name = await nameIn(request);
      if (name === undefined) return answer(400, { result: "bad-name" });
      const result = waitlist[operation](name);
      answer(result === "ok" ? 200 : 409, { result, ...waitlist.look() });
    } catch (e) {
      console.error(e);
      if (!response.headersSent) answer(500, { result: "error" });
      else response.end();
    }
  });
}
