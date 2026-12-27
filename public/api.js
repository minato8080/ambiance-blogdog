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

// クロールで集めた値は外部の誰でも書けるため、innerHTML に入れる前に必ずこの関数を通す。
function escapeHtml(value) {
  const entities = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
  return String(value).replace(/[&<>"']/g, (c) => entities[c]);
}

// 外部の URL を別タブで開くリンクの HTML。http(s) 以外の URL には href を付けず、文字だけを表示する。
function externalLink(url, text, className = "") {
  const href = URL.canParse(url) && /^https?:$/.test(new URL(url).protocol) ? ` href="${escapeHtml(url)}"` : "";
  const cls = className ? ` class="${escapeHtml(className)}"` : "";
  return `<a${href} target="_blank" rel="noopener noreferrer"${cls}>${escapeHtml(text)}</a>`;
}
