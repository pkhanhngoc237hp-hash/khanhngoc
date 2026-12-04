const MAX_ITEMS = 6;
const MAX_IMAGE_CHARS = 3_500_000;

function json(statusCode, body) {
  return { statusCode, headers: { "Content-Type": "application/json", "Access-Control-Allow-Origin": "*" }, body: JSON.stringify(body) };
}

exports.handler = async (event) => {
  if (event.httpMethod === "OPTIONS") return { statusCode: 204, headers: { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "Content-Type", "Access-Control-Allow-Methods": "POST" } };
  if (event.httpMethod !== "POST") return json(405, { error: "Method not allowed" });

  const key = process.env.RAPIDAPI_KEY;
  if (!key) return json(503, { error: "Chưa cấu hình RAPIDAPI_KEY trong Netlify. Hãy thêm API key miễn phí từ RapidAPI." });

  let payload;
  try { payload = JSON.parse(event.body || "{}"); } catch { return json(400, { error: "Dữ liệu gửi lên không hợp lệ." }); }
  const allItems = Array.isArray(payload.items) ? payload.items : [];
  const mode = payload.mode === "smart" ? "smart" : "all";
  if (allItems.length < 2) return json(400, { error: "Hãy chọn ít nhất 2 món đồ." });
  // Smart styling: prefer a practical outfit core and complementary pieces.
  const priority = {top:0,bottom:1,outerwear:2,shoes:3,bag:4,accessory:5,other:6};
  let items = allItems;
  if (mode === "smart") {
    const seen = new Set();
    items = allItems.slice().sort((a,b)=>(priority[a.category]??6)-(priority[b.category]??6))
      .filter(item => {
        const cat = item.category || "other";
        if (seen.has(cat) && ["top","bottom","outerwear","shoes","bag"].includes(cat)) return false;
        seen.add(cat); return true;
      }).slice(0,MAX_ITEMS);
  }
  if (items.length > MAX_ITEMS) return json(400, { error: `Chế độ dùng tất cả hiện hỗ trợ tối đa ${MAX_ITEMS} món đã chọn. Hãy bỏ bớt món hoặc dùng Smart styling.` });
  if (items.some(x => typeof x.image !== "string" || !x.image.startsWith("data:image/") || x.image.length > MAX_IMAGE_CHARS)) {
    return json(400, { error: "Ảnh không hợp lệ hoặc quá lớn. Hãy dùng JPG/PNG/WEBP dung lượng nhỏ hơn." });
  }

  // Keep every uploaded item in its own clearly separated reference panel.
  try {
    const sharp = require("sharp");
    const labels = {top:"TOP / SWEATER / SHIRT",bottom:"TROUSERS / JEANS / SKIRT",outerwear:"OUTERWEAR / COAT",shoes:"SHOES",bag:"BAG",accessory:"SCARF / ACCESSORY",other:"OTHER ITEM"};
    const cols=2, cellW=520, cellH=620, gap=24, rows=Math.ceil(items.length/cols);
    const width=cols*cellW+(cols+1)*gap, height=rows*cellH+(rows+1)*gap;
    const composites=[], descriptions=[];
    for(let i=0;i<items.length;i++){
      const item=items[i], raw=item.image.split(",")[1], buf=Buffer.from(raw,"base64");
      const tile=await sharp(buf).rotate().resize(cellW-40,cellH-110,{fit:"contain",background:"#ffffff"}).jpeg({quality:86}).toBuffer();
      const x=gap+(i%cols)*(cellW+gap), y=gap+Math.floor(i/cols)*(cellH+gap);
      composites.push({input:tile,left:x+20,top:y+20});
      const cleanName=String(item.name||"uploaded item").replace(/\.[^.]+$/,"").replace(/[_-]+/g," ").slice(0,70);
      descriptions.push(`${labels[item.category]||labels.other}: ${cleanName}`);
    }
    const board=await sharp({create:{width,height,channels:3,background:"#f5f3ed"}}).composite(composites).jpeg({quality:86}).toBuffer();

    const avatar = await sharp(require("fs").readFileSync(require("path").join(__dirname, "../../public/mannequin.jpg")))
      .jpeg({ quality: 92 }).toBuffer();

    const form = new FormData();
    form.append("clothing_image", new Blob([board], { type: "image/jpeg" }), "selected-outfit.jpg");
    form.append("avatar_image", new Blob([avatar], { type: "image/jpeg" }), "faceless-mannequin.jpg");
    form.append("avatar_prompt", "A full-body, faceless, neutral ivory tailor's mannequin, no face, no hair, standing straight, front view, plain studio background. Preserve the mannequin identity and pose.");
    const everydayStyle = String(payload.style || "everyday wearable, practical, comfortable, balanced colors, realistic layering").slice(0,240);
    const inclusionRule = mode === "all"
      ? "Use every item shown in the reference panels; do not intentionally omit any selected item."
      : "Choose the most compatible subset of items from the reference panels. Prioritize a wearable top-and-bottom combination, then add suitable outerwear, shoes, bag and accessories. It is acceptable to omit items that clash or do not fit the outfit.";
    form.append("clothing_prompt", "Act as a practical everyday fashion stylist. Create one complete, realistic, easy-to-wear full-body outfit on the faceless mannequin. " + inclusionRule + " Selected items: " + descriptions.join("; ") + ". " + everydayStyle + ". Preserve visible colors, patterns, silhouette and recognizable details as closely as possible. Coordinate colors, proportions and layers naturally. Do not replace selected garments with unrelated designs. One mannequin wearing the outfit, front view, clean studio background. Not a collage.");
    form.append("seed", "-1");
    const response = await fetch("https://try-on-diffusion.p.rapidapi.com/try-on-file", {
      method: "POST",
      headers: { "x-rapidapi-key": key, "x-rapidapi-host": "try-on-diffusion.p.rapidapi.com" },
      body: form,
      signal: AbortSignal.timeout(180000)
    });
    if (!response.ok) {
      const detail = await response.text();
      let message = detail.slice(0, 350);
      try { const parsed = JSON.parse(detail); message = parsed.detail || parsed.message || parsed.error || message; } catch {}
      return json(response.status, { error: `Dịch vụ AI trả về lỗi ${response.status}: ${message}` });
    }
    const mime = response.headers.get("content-type") || "image/jpeg";
    if (!mime.startsWith("image/")) {
      const detail = await response.text();
      return json(502, { error: "AI không trả về ảnh hợp lệ: " + detail.slice(0, 300) });
    }
    const result = Buffer.from(await response.arrayBuffer());
    return json(200, { success: true, image: `data:image/jpeg;base64,${result.toString("base64")}`, itemCount: items.length, usedItems: items.length, mode, selectedNames: items.map(x => x.name || "Uploaded item") });
  } catch (err) {
    return json(500, { error: `Không thể xử lý ảnh: ${err.message}` });
  }
};
