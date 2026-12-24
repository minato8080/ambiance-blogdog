// API は同じドメインの Worker（/api/*）が中継する。
// ログインの期限が切れると Cloudflare Access がログイン画面へ転送するため、ページを再読み込みしてログインし直す。
async function apiFetch(path) {
  const res = await fetch("/api" + path, { redirect: "manual" });
  if (res.type === "opaqueredirect") {
    location.reload();
    throw new Error("ログインの期限が切れました");
  }
  return res;
}
