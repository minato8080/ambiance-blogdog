import adminHtml from "../../public/admin.html";
import apiJs from "../../public/api.js";
import styleCss from "../../public/style.css";
import viewerHtml from "../../public/viewer.html";
import { handle, type Env, type Page } from "./app.ts";

const HTML = "text/html; charset=utf-8";

const pages: Record<string, Page> = {
  "/viewer.html": { body: viewerHtml, contentType: HTML },
  "/admin.html": { body: adminHtml, contentType: HTML },
  "/api.js": { body: apiJs, contentType: "text/javascript; charset=utf-8" },
  "/style.css": { body: styleCss, contentType: "text/css; charset=utf-8" },
};

export default {
  fetch(request, env, ctx) {
    return handle(request, env, ctx.access !== undefined, pages);
  },
} satisfies ExportedHandler<Env>;
