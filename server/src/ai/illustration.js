import sharp from "sharp";

const palette = {
  white:"#ffffff", black:"#111111", red:"#e53935", blue:"#1762d8", yellow:"#ffcd26", green:"#16884b",
  orange:"#ff8329", brown:"#854a31", purple:"#803ace", pink:"#f568a5", gray:"#999999", cyan:"#55ddec"
};
const color = { type:"string", enum:Object.keys(palette) };
const kind = { type:"string", enum:["circle","square","triangle","diamond"] };
const position = { type:"integer", minimum:0, maximum:100 };
const object = properties => ({ type:"object", properties, required:Object.keys(properties), additionalProperties:false });
export const illustrationSchema = object({
  background:color,
  shapes:{ type:"array", minItems:1, maxItems:12, items:object({
    kind, color, x:position, y:position, size:{type:"integer", minimum:2, maximum:100}
  }) }
});
export const illustrationTask = "Draw a flat geometric illustration matching the user's brief. " +
  "Output only JSON. Canvas 100 by 100. x and y are each shape's center, size is its full width. " +
  "Use white background unless specified otherwise. Use the requested colors, distinct from the background. Draw back to front. Use as few shapes as needed.";

const valid = (n, min=0) => Number.isInteger(n) && n >= min && n <= 100;
function primitive({ kind:shape, color:fill, x, y, size }) {
  if (!kind.enum.includes(shape) || !color.enum.includes(fill) || !valid(x) || !valid(y) || !valid(size,2))
    throw Error("Invalid shape");
  const r = size / 2;
  const paint = palette[fill];
  if (shape === "circle") return `<circle cx="${x}" cy="${y}" r="${r}" fill="${paint}"/>`;
  if (shape === "square") return `<rect x="${x-r}" y="${y-r}" width="${size}" height="${size}" fill="${paint}"/>`;
  const base = shape === "triangle" ? `${x+r},${y+r} ${x-r},${y+r}` : `${x+r},${y} ${x},${y+r} ${x-r},${y}`;
  return `<polygon points="${x},${y-r} ${base}" fill="${paint}"/>`;
}

// Only fixed primitives, palette values and bounded numbers enter the renderer.
// No model-supplied markup, URLs, text, fonts, filters or external resources.
export async function renderIllustration(answer) {
  const {background, shapes} = JSON.parse(answer);
  if (!color.enum.includes(background) || !Array.isArray(shapes) || !shapes.length || shapes.length > 12)
    throw Error("Invalid illustration");
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="-10 -10 120 120">
    <rect x="-10" y="-10" width="120" height="120" fill="${palette[background]}"/>${shapes.map(primitive).join("")}</svg>`;
  const image = sharp(Buffer.from(svg)).removeAlpha();
  const { channels } = await image.stats();
  if (channels.every(c => c.max === c.min)) throw Error("Empty illustration");
  return image.png().toBuffer();
}
