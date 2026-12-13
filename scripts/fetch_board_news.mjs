import fs from "node:fs";
import path from "node:path";

const RSS_URL =
  "https://news.google.com/rss/search?q=CBSE+Class+10+board+exam&hl=en-IN&gl=IN&ceid=IN:en";
const OUT_PATH = path.resolve("frontend/public/data/board-news.json");

function decodeXml(str = "") {
  return str
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .trim();
}

function parseRssItems(xml, limit = 5) {
  const items = [];
  const itemRegex = /<item>([\s\S]*?)<\/item>/g;
  let match;
  while ((match = itemRegex.exec(xml)) !== null && items.length < limit) {
    const block = match[1];
    const title = decodeXml(block.match(/<title>([\s\S]*?)<\/title>/)?.[1] || "");
    const link = decodeXml(block.match(/<link>([\s\S]*?)<\/link>/)?.[1] || "");
    const pubDate = decodeXml(block.match(/<pubDate>([\s\S]*?)<\/pubDate>/)?.[1] || "");
    const source = decodeXml(block.match(/<source[^>]*>([\s\S]*?)<\/source>/)?.[1] || "CBSE News");
    if (title && link) {
      items.push({ title, link, pubDate, source });
    }
  }
  return items;
}

async function summarizeWithGemini(items, apiKey) {
  if (!apiKey || !items.length) return items;
  try {
    const prompt = `Summarize each of these CBSE Class 10 news headlines in one short, clear sentence for students (return a JSON array of strings in the exact same order):\n${items
      .map((it, i) => `${i + 1}. ${it.title}`)
      .join("\n")}`;

    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${apiKey}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: { responseMimeType: "application/json" },
        }),
      }
    );
    if (!res.ok) return items;
    const data = await res.json();
    const text = data?.candidates?.[0]?.content?.parts?.[0]?.text;
    const summaries = JSON.parse(text || "[]");
    if (Array.isArray(summaries)) {
      return items.map((it, i) => ({
        ...it,
        summary: typeof summaries[i] === "string" ? summaries[i] : undefined,
      }));
    }
  } catch {
    // Fallback to headlines without AI summary
  }
  return items;
}

async function main() {
  const res = await fetch(RSS_URL, {
    headers: { "User-Agent": "BoardwallahNewsBot/1.0" },
  });
  if (!res.ok) {
    throw new Error(`Failed to fetch RSS: ${res.status}`);
  }
  const xml = await res.text();
  let items = parseRssItems(xml, 5);
  items = await summarizeWithGemini(items, process.env.GEMINI_API_KEY);

  fs.mkdirSync(path.dirname(OUT_PATH), { recursive: true });
  fs.writeFileSync(
    OUT_PATH,
    JSON.stringify(
      {
        updatedAt: new Date().toISOString(),
        items,
      },
      null,
      2
    ) + "\n",
    "utf8"
  );
  console.log(`Wrote ${items.length} board news items to ${OUT_PATH}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
