import assert from "node:assert/strict";
import { afterEach, mock, test } from "node:test";
import { handle } from "../src/app.ts";

const env = { API_ORIGIN: "https://api.example", API_KEY: "k" };
const pages = { "/viewer.html": { body: "<p>viewer</p>", contentType: "text/html; charset=utf-8" } };

function call(
  path: string,
  { auth = true, init = {}, e = env }: { auth?: boolean; init?: RequestInit; e?: typeof env } = {},
) {
  return handle(new Request("https://web.example" + path, init), e, auth, pages);
}
function stubApi(res: () => Response) {
  return mock.method(globalThis, "fetch", async () => res());
}
afterEach(() => mock.restoreAll());

test("未ログインなら画面も API も拒否し、API を呼ばない", async () => {
  const api = stubApi(() => Response.json({}));
  for (const p of ["/", "/viewer.html", "/api/similar?url=x", "/api/blogs", "/none"]) {
    assert.equal((await call(p, { auth: false })).status, 403, p);
  }
  assert.equal(api.mock.callCount(), 0);
});

test("ログイン済みなら画面を返す", async () => {
  const res = await call("/viewer.html");
  assert.equal(res.status, 200);
  assert.equal(await res.text(), "<p>viewer</p>");
  const root = await call("/");
  assert.equal(root.status, 302);
  assert.equal(root.headers.get("Location"), "/viewer.html");
  assert.equal((await call("/constructor")).status, 404);
});

test("クエリとキーだけを API に渡し、ブラウザの認証情報は渡さない", async () => {
  const api = stubApi(() => Response.json({ total: 1 }));
  const res = await call("/api/similar?url=https%3A%2F%2Fa.example%2Fentry%3Fx%3D1&limit=5", {
    init: { headers: { "Cf-Access-Jwt-Assertion": "t", Authorization: "Bearer other" } },
  });
  assert.deepEqual(await res.json(), { total: 1 });
  const [url, init] = api.mock.calls[0].arguments as unknown as [string, RequestInit];
  assert.equal(url, "https://api.example/similar?url=https%3A%2F%2Fa.example%2Fentry%3Fx%3D1&limit=5");
  assert.deepEqual(init.headers, { Authorization: "Bearer k" });
});

test("許可していない API とメソッドは中継しない", async () => {
  const api = stubApi(() => Response.json({}));
  assert.equal((await call("/api/admin")).status, 404);
  assert.equal((await call("/api/similar/../secret")).status, 404);
  assert.equal((await call("/api/blogs", { init: { method: "POST" } })).status, 405);
  assert.equal(api.mock.callCount(), 0);
});

test("API のエラーはそのまま返す", async () => {
  stubApi(() => Response.json({ code: "INVALID_PARAMS" }, { status: 400 }));
  const res = await call("/api/similar");
  assert.equal(res.status, 400);
  assert.deepEqual(await res.json(), { code: "INVALID_PARAMS" });
});

test("API がキーを拒否したら 502 を返す", async () => {
  mock.method(console, "error", () => {});
  stubApi(() => new Response("", { status: 401 }));
  assert.equal((await call("/api/blogs")).status, 502);
});

test("API に接続できなければ 502、キーが未設定なら 503 を返す", async () => {
  mock.method(console, "error", () => {});
  mock.method(globalThis, "fetch", async () => {
    throw new TypeError("network");
  });
  assert.equal((await call("/api/blogs")).status, 502);
  assert.equal((await call("/api/blogs", { e: { API_ORIGIN: env.API_ORIGIN, API_KEY: "" } })).status, 503);
});
