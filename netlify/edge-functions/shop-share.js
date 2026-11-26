// Edge function for /shop/
//
// The shop grid is filled in by JavaScript after the page loads, so Pinterest,
// iMessage, Facebook and other link previewers used to see an empty shop.
// This runs on Netlify before the page is sent and:
//   1. puts the real product photos into the grid as plain HTML (the page's
//      own script still re-renders it as before), so "Save from URL" finds them;
//   2. for links like /shop/?item=roots-boyce, swaps the share tags (og:title,
//      og:image...) to that one item, so each book can be pinned on its own.
// If anything goes wrong it just returns the page unchanged.

const SUPABASE_URL = "https://deeuvcgppbyxflvrelzy.supabase.co";
const SUPABASE_KEY = "sb_publishable_xySGLwiTEcmqO2vUInkWDA_cbxeFccW"; // same public read-only key the page uses
const SITE = "https://safekeepingirl.com";
const LABELS = { book: "Book", cd: "Music", magazine: "Magazine", decor: "Home + holiday", other: "Find" };

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const absImg = (src) => (!src ? `${SITE}/assets/logo.jpg` : /^https?:/.test(src) ? src : `${SITE}/${String(src).replace(/^\/+/, "")}`);
const money = (cents) => "$" + (Number(cents || 0) / 100).toFixed(2).replace(/\.00$/, "");
const clip = (s, n) => { s = String(s ?? "").replace(/\s+/g, " ").trim(); return s.length > n ? s.slice(0, n - 1).trimEnd() + "…" : s; };

function isAvailable(p) {
  if (p.status === "available") return true;
  return p.status === "reserved" && p.reserved_until && new Date(p.reserved_until) < new Date();
}

function setMeta(html, attr, key, value) {
  const re = new RegExp(`<meta\\s+${attr}="${key}"\\s+content="[^"]*">`);
  const tag = `<meta ${attr}="${key}" content="${esc(value)}">`;
  return re.test(html) ? html.replace(re, tag) : html.replace("</head>", `${tag}\n</head>`);
}

export function rewrite(html, products, itemId) {
  if (!Array.isArray(products) || !products.length) return html;
  const rank = (p) => (isAvailable(p) ? 0 : p.status === "reserved" ? 1 : 2);
  const list = [...products].sort((a, b) => rank(a) - rank(b));
  const item = itemId ? list.find((p) => p.id === itemId) : null;

  // share tags
  if (item) {
    const title = `${item.title} — The Safekeeping Shop`;
    const desc = clip(item.story || `${[item.creator, item.year].filter(Boolean).join(" · ")}. One of one. 25% of every sale goes to the Safekeeping Book Fund.`, 280);
    html = html.replace(/<title>[^<]*<\/title>/, `<title>${esc(title)}</title>`);
    html = setMeta(html, "name", "description", desc);
    html = setMeta(html, "property", "og:title", title);
    html = setMeta(html, "property", "og:description", desc);
    html = setMeta(html, "property", "og:url", `${SITE}/shop/?item=${encodeURIComponent(item.id)}`);
    html = setMeta(html, "property", "og:image", absImg(item.images?.[0]));
    html = setMeta(html, "property", "og:image:alt", item.title);
  } else {
    const lead = list.find(isAvailable) || list[0];
    html = setMeta(html, "property", "og:image", absImg(lead.images?.[0]));
  }

  // plain-HTML grid (the page script replaces it once it loads)
  const shown = item ? [item, ...list.filter((p) => p !== item)] : list;
  const cards = shown.slice(0, 40).map((p) => {
    const gone = !isAvailable(p);
    return `<a class="card${gone ? " is-gone" : ""}" href="/shop/?item=${encodeURIComponent(p.id)}" data-open="${esc(p.id)}">
      <div class="card-img"><img src="${esc(absImg(p.images?.[0]))}" alt="${esc(p.title)}" width="1050" height="1400">
        <span class="card-tag mono">${esc(LABELS[p.category] || "Find")}</span>
        ${p.status === "sold" ? `<div class="stamp"><span>Sold</span></div>` : ""}
      </div>
      <h3>${esc(p.title)}</h3>
      <p class="meta">${esc([p.creator, p.year].filter(Boolean).join(" · "))}</p>
      <span class="price">${money(p.price_cents)}</span>
    </a>`;
  }).join("\n");
  return html.replace(
    /(<div class="grid" id="grid"[^>]*>)\s*<p class="empty">[\s\S]*?<\/p>/,
    `$1\n${cards}`
  );
}

export default async (request, context) => {
  const res = await context.next();
  if (!(res.headers.get("content-type") || "").includes("text/html")) return res;
  try {
    const html = await res.clone().text();
    const api = await fetch(
      `${SUPABASE_URL}/rest/v1/products?select=id,title,creator,year,category,price_cents,story,images,status,reserved_until&order=sort.asc,created_at.desc`,
      { headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${SUPABASE_KEY}` } }
    );
    const products = api.ok ? await api.json() : [];
    const itemId = new URL(request.url).searchParams.get("item");
    const headers = new Headers(res.headers);
    headers.delete("content-length");
    return new Response(rewrite(html, products, itemId), { status: res.status, headers });
  } catch {
    return res;
  }
};

export const config = { path: ["/shop", "/shop/"] };
