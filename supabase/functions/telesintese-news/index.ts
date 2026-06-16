// Edge function: busca as últimas notícias do feed RSS do Telesíntese.
const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const FEED_URL = "https://telesintese.com.br/feed/";
const CACHE_TTL_MS = 10 * 60 * 1000;

interface NewsItem {
  title: string;
  link: string;
  description: string;
  pubDate: string;
  image: string | null;
  category: string | null;
}

let cache: { expiresAt: number; items: NewsItem[] } | null = null;

function pick(xml: string, tag: string): string {
  const re = new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`, "i");
  const m = xml.match(re);
  return m ? m[1] : "";
}

function stripCdata(s: string): string {
  return s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1").trim();
}

function decodeEntities(s: string): string {
  return s
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#039;/g, "'")
    .replace(/&#8220;/g, "\u201C")
    .replace(/&#8221;/g, "\u201D")
    .replace(/&#8217;/g, "\u2019")
    .replace(/&nbsp;/g, " ");
}

function stripHtml(s: string): string {
  return s.replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim();
}

function extractFirstImage(html: string): string | null {
  const m = html.match(/<img[^>]+src=["']([^"']+)["']/i);
  return m ? m[1] : null;
}

function parseFeed(xml: string): NewsItem[] {
  const items: NewsItem[] = [];
  const re = /<item>([\s\S]*?)<\/item>/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(xml))) {
    const block = match[1];
    const title = decodeEntities(stripCdata(pick(block, "title")));
    const link = stripCdata(pick(block, "link")).trim();
    const pubDate = stripCdata(pick(block, "pubDate"));
    const category = decodeEntities(stripCdata(pick(block, "category"))) || null;
    const contentEncoded = stripCdata(pick(block, "content:encoded"));
    const descRaw = stripCdata(pick(block, "description"));
    const description = decodeEntities(stripHtml(descRaw)).slice(0, 220);

    let image: string | null = null;
    const enc = block.match(/<enclosure[^>]+url=["']([^"']+)["']/i);
    if (enc) image = enc[1];
    if (!image) {
      const mc = block.match(/<media:content[^>]+url=["']([^"']+)["']/i);
      if (mc) image = mc[1];
    }
    if (!image && contentEncoded) image = extractFirstImage(contentEncoded);
    if (!image && descRaw) image = extractFirstImage(descRaw);

    if (title && link) {
      items.push({ title, link, description, pubDate, image, category });
    }
  }
  return items;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const now = Date.now();
    if (cache && cache.expiresAt > now) {
      return new Response(
        JSON.stringify({ items: cache.items, cached: true }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 8000); // 8s
    let xml: string;
    try {
      const res = await fetch(FEED_URL, {
        headers: { "User-Agent": "Mozilla/5.0 IntranetK2/1.0" },
        signal: controller.signal,
      });
      if (!res.ok) throw new Error(`Feed status ${res.status}`);
      xml = await res.text();
    } finally {
      clearTimeout(timeoutId);
    }

    const items = parseFeed(xml).slice(0, 10);
    cache = { items, expiresAt: now + CACHE_TTL_MS };

    return new Response(
      JSON.stringify({ items, cached: false }),
      { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown error";
    console.error("[telesintese-news] error:", message);
    // Fallback: serve cache antigo (mesmo expirado) se existir, evita tela em branco.
    if (cache && cache.items.length > 0) {
      return new Response(
        JSON.stringify({ items: cache.items, cached: true, stale: true, error: message }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }
    return new Response(
      JSON.stringify({ error: message, items: [] }),
      { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  }
});
