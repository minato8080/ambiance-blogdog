import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const source = readFileSync(new URL("../../public/api.js", import.meta.url), "utf8");
const { escapeHtml, externalLink } = new Function(`${source}; return { escapeHtml, externalLink };`)();

test("escapeHtml はタグと属性の区切り文字を文字として扱う", () => {
  assert.equal(escapeHtml(`<img src=x onerror="a('&')">`), "&lt;img src=x onerror=&quot;a(&#39;&amp;&#39;)&quot;&gt;");
  assert.equal(escapeHtml(0), "0");
});

test("externalLink は http(s) の URL だけをリンクにする", () => {
  assert.equal(
    externalLink("https://a.example/?x=1&y=2", "<b>", "blog-name"),
    `<a href="https://a.example/?x=1&amp;y=2" target="_blank" rel="noopener noreferrer" class="blog-name">&lt;b&gt;</a>`,
  );
  for (const url of ["javascript:alert(1)", " JaVa\nScript:alert(1)", "data:text/html,x", "//a.example", "", undefined]) {
    assert.doesNotMatch(externalLink(url, "t"), /href/, String(url));
  }
  assert.doesNotMatch(externalLink(`https://a.example/" onclick="x`, "t"), /" onclick="/);
});
