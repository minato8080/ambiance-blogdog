export interface Env {
  /** Cloud Run の API の URL（末尾スラッシュなし） */
  API_ORIGIN: string;
  /** API と共有するキー。`wrangler secret put API_KEY` で登録する */
  API_KEY: string;
}

export interface Page {
  body: string;
  contentType: string;
}

const API_PATHS = new Set(["/similar", "/random", "/blogs", "/stats", "/keywords"]);
const API_TIMEOUT_MS = 30_000;

function error(status: number, code: string, message: string): Response {
  return Response.json({ code, message }, { status, headers: { "Cache-Control": "no-store" } });
}

/**
 * Cloudflare Access を通ったリクエストだけに画面を返し、`/api/*` を Cloud Run の API に中継する。
 * Access の設定漏れで公開されないよう、`authenticated` が偽なら画面も含めてすべて拒否する。
 */
export async function handle(
  request: Request,
  env: Env,
  authenticated: boolean,
  pages: Record<string, Page>,
): Promise<Response> {
  if (!authenticated) {
    return error(403, "ACCESS_REQUIRED", "ログインが必要です");
  }
  if (request.method !== "GET") {
    return error(405, "METHOD_NOT_ALLOWED", "GET のみ利用できます");
  }

  const url = new URL(request.url);
  if (url.pathname === "/") {
    return new Response(null, { status: 302, headers: { Location: "/viewer.html" } });
  }
  if (url.pathname.startsWith("/api/")) {
    return proxy(url, env);
  }
  if (Object.hasOwn(pages, url.pathname)) {
    const page = pages[url.pathname];
    return new Response(page.body, {
      headers: { "Content-Type": page.contentType, "Cache-Control": "private, no-cache" },
    });
  }
  return error(404, "NOT_FOUND", "ページが見つかりません");
}

async function proxy(url: URL, env: Env): Promise<Response> {
  const path = url.pathname.slice("/api".length);
  if (!API_PATHS.has(path)) {
    return error(404, "NOT_FOUND", "API が見つかりません");
  }
  if (!env.API_ORIGIN || !env.API_KEY) {
    console.error("API_ORIGIN または API_KEY が未設定です");
    return error(503, "NOT_CONFIGURED", "API の接続設定がありません");
  }

  let res: Response;
  try {
    // ブラウザのヘッダー（Access の Cookie や JWT）は API に渡さない。
    res = await fetch(env.API_ORIGIN + path + url.search, {
      headers: { Authorization: `Bearer ${env.API_KEY}` },
      redirect: "manual",
      signal: AbortSignal.timeout(API_TIMEOUT_MS),
    });
  } catch (e) {
    console.error("API への接続に失敗しました", e);
    return error(502, "API_UNREACHABLE", "API に接続できませんでした");
  }
  if (res.status === 401) {
    console.error("API がキーを拒否しました。Worker と Cloud Run の API_KEY を確認してください");
    return error(502, "API_KEY_REJECTED", "API の接続設定に誤りがあります");
  }
  return new Response(res.body, {
    status: res.status,
    headers: {
      "Content-Type": res.headers.get("Content-Type") ?? "application/json",
      "Cache-Control": "no-store",
    },
  });
}
