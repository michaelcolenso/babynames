// GET /blog/:slug/  → server-rendered HTML
//
// Single blog post page. Hits D1 by slug, renders full HTML.

import { getBlogPost, linkifyBlogBody, pageShell, renderBlogPost } from "@nv/shared";
import type { PagesFunction } from "@cloudflare/workers-types";

export const onRequestGet: PagesFunction<Env, "slug"> = async (ctx) => {
  const slug = ctx.params.slug;
  if (typeof slug !== "string" || !slug) {
    return new Response("missing slug", { status: 400 });
  }

  const post = await getBlogPost(ctx.env.DB, slug);

  if (!post) {
    return new Response(renderNotFound(slug), {
      status: 404,
      headers: {
        "Content-Type": "text/html; charset=utf-8",
        "Cache-Control": "public, s-maxage=300, stale-while-revalidate=3600",
        "X-Robots-Tag": "noindex",
      },
    });
  }

  const url = new URL(ctx.request.url);
  const canonical = `${url.origin}/blog/${encodeURIComponent(slug)}/`;

  const linkedBody = await linkifyBlogBody(post.bodyHtml, ctx.env.DB);
  const html = renderBlogPost({ ...post, bodyHtml: linkedBody }, { canonical });

  return new Response(html, {
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "public, s-maxage=86400, stale-while-revalidate=604800",
      Link: `<${canonical}>; rel="canonical"`,
    },
  });
};

export const onRequestHead: PagesFunction<Env, "slug"> = async (ctx) => withoutBody(await onRequestGet(ctx));

function withoutBody(response: Response): Response {
  return new Response(null, {
    status: response.status,
    statusText: response.statusText,
    headers: response.headers,
  });
}

function renderNotFound(slug: string): string {
  return pageShell({
    title: "Post not found — Namecalling",
    description: "No blog post with that address.",
    canonical: `https://nobodynamed.com/blog/${encodeURIComponent(slug)}/`,
    currentPath: "/blog",
    headExtras: '<meta name="robots" content="noindex">',
    body: `
  <h1>Post not found</h1>
  <p class="lede">No blog post with that address.</p>
  <p><a href="/blog/">← Namecalling</a></p>
`,
    footerVariant: "full",
  });
}
