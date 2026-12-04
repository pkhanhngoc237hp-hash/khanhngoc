const MAX_ITEMS = 6;
const MAX_IMAGE_CHARS = 3_500_000;

function reply(statusCode, body) {
  return { statusCode, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" }, body: JSON.stringify(body) };
}

exports.handler = async (event) => {
  if (event.httpMethod === "OPTIONS") return { statusCode: 204, headers: { "Access-Control-Allow-Headers": "Content-Type", "Access-Control-Allow-Methods": "POST, OPTIONS" } };
  if (event.httpMethod !== "POST") return reply(405, { error: "Method not allowed." });

  const key = process.env.RAPIDAPI_KEY;
  if (!key) return reply(503, { error: "AI is not connected yet. Add your RAPIDAPI_KEY in Netlify → Site configuration → Environment variables, then redeploy." });

  let payload;
  try { payload = JSON.parse(event.body || "{}"); } catch { return reply(400, { error: "Invalid request data." }); }
  const all = Array.isArray(payload.items) ? payload.items : [];
  const mode = payload.mode === "smart" ? "smart" : "all";
  if (all.length < 2) return reply(400, { error: "Select at least two clothing items." });

  const priority = { top: 0, bottom: 1, outerwear: 2, shoes: 3, bag: 4, accessory: 5, other: 6 };
  let items = all;
  if (mode === "smart") {
    const used = new Set();
    items = all.slice().sort((a,b) => (priority[a.category] ?? 6) - (priority[b.category] ?? 6)).filter(item => {
      const cat = item.category || "other";
      if (used.has(cat) && ["top","bottom","outerwear","shoes","bag"].includes(cat)) return false;
      used.add(cat); return true;
    }).slice(0, MAX_ITEMS);
  }
  if (items.length > MAX_ITEMS) return reply(400, { error: "Use All mode supports up to 6 selected items. Deselect a few pieces." });
  if (items.some(x => typeof x.image !== "string" || !x.image.startsWith("data:image/") || x.image.length > MAX_IMAGE_CHARS)) return reply(400, { error: "An image is invalid or too large. Try smaller JPG, PNG or WEBP photos." });

  try {
    const sharp = require("sharp");
    const labels = { top:"TOP / SHIRT / SWEATER", bottom:"TROUSERS / JEANS / SKIRT", outerwear:"COAT / JACKET", shoes:"SHOES", bag:"BAG", accessory:"SCARF / ACCESSORY", other:"CLOTHING ITEM" };
    const cols = 2, cellW = 520, cellH = 620, gap = 24, rows = Math.ceil(items.length / cols);
    const width = cols * cellW + (cols + 1) * gap, height = rows * cellH + (rows + 1) * gap;
    const composites = [], descriptions = [];
    for (let i = 0; i < items.length; i++) {
      const item = items[i], buffer = Buffer.from(item.image.split(",")[1], "base64");
      const tile = await sharp(buffer).rotate().resize(cellW - 40, cellH - 110, { fit: "contain", background: "#ffffff" }).jpeg({ quality: 86 }).toBuffer();
      composites.push({ input: tile, left: gap + (i % cols) * (cellW + gap) + 20, top: gap + Math.floor(i / cols) * (cellH + gap) + 20 });
      descriptions.push(`${labels[item.category] || labels.other}: ${String(item.name || "uploaded item").replace(/\.[^.]+$/, "").slice(0, 60)}`);
    }
    const board = await sharp({ create: { width, height, channels: 3, background: "#f5f3ed" } }).composite(composites).jpeg({ quality: 86 }).toBuffer();
    const fs = require("fs"), path = require("path");
    const avatarPath = path.join(__dirname, "../../public/mannequin.jpg");
    if (!fs.existsSync(avatarPath)) return reply(500, { error: "The mannequin reference image is missing from the deployment." });
    const avatar = await sharp(fs.readFileSync(avatarPath)).jpeg({ quality: 92 }).toBuffer();

    const form = new FormData();
    form.append("clothing_image", new Blob([board], { type: "image/jpeg" }), "wardrobe-items.jpg");
    form.append("avatar_image", new Blob([avatar], { type: "image/jpeg" }), "faceless-mannequin.jpg");
    form.append("avatar_prompt", "A full-body faceless ivory tailor mannequin, no face, no hair, standing straight, front view, clean neutral studio background. Keep the mannequin fully visible.");
    const occasion = String(payload.occasion || "everyday casual").slice(0, 60);
    const season = String(payload.season || "season appropriate").slice(0, 40);
    const include = mode === "all"
      ? "Include every selected garment and accessory shown in the separate reference panels whenever physically wearable together. Do not intentionally omit any selected item."
      : "Select only the most compatible items from the reference panels. Prioritize a practical top-and-bottom combination, then add appropriate outerwear, footwear, bag and accessories. Omit pieces that clash or are not useful.";
    form.append("clothing_prompt", `You are a practical everyday fashion stylist. Create ONE complete, realistic, wearable full-body outfit on the supplied faceless mannequin. ${include} Items in the reference board: ${descriptions.join("; ")}. Occasion: ${occasion}. Season: ${season}. Prioritize comfort, balanced colors, sensible proportions and realistic layering. Preserve each selected item's recognizable color, pattern, silhouette and details as closely as possible. Do not invent unrelated garments. Show one mannequin wearing the outfit, front view, full body, plain studio background. The output must be a single try-on photograph, not a collage, not a flat lay.`);
    form.append("seed", "-1");

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 180000);
    let response;
    try {
      response = await fetch("https://try-on-diffusion.p.rapidapi.com/try-on-file", {
        method: "POST",
        headers: { "x-rapidapi-key": key, "x-rapidapi-host": "try-on-diffusion.p.rapidapi.com" },
        body: form, signal: controller.signal
      });
    } finally { clearTimeout(timeout); }

    if (!response.ok) {
      const detail = await response.text();
      let message = detail.slice(0, 300);
      try { const parsed = JSON.parse(detail); message = parsed.detail || parsed.message || parsed.error || message; } catch {}
      return reply(response.status, { error: `The AI provider returned ${response.status}: ${message}` });
    }
    const mime = response.headers.get("content-type") || "image/jpeg";
    if (!mime.startsWith("image/")) return reply(502, { error: "The AI provider did not return an image." });
    const result = Buffer.from(await response.arrayBuffer());
    return reply(200, { success: true, image: `data:${mime};base64,${result.toString("base64")}`, usedItems: items.length, mode });
  } catch (err) {
    const message = err.name === "AbortError" ? "The AI request timed out. Please try again." : `Could not process the images: ${err.message}`;
    return reply(500, { error: message });
  }
};
