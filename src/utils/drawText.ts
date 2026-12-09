import { readFileSync } from "fs";
import { Jimp } from "jimp";
import opentype from "opentype.js";
import { FONT_PATH, KEY_SIZE } from "../const/const";

/**
 * Draws key text with the bundled Geist font instead of relying on Stream Deck's
 * title renderer. opentype.js turns the text into glyph outlines and a small
 * scanline rasterizer (with supersampling for anti-aliasing) paints them on the image.
 */

export type TextAlign = "top" | "middle" | "bottom";

export interface DrawTextOptions {
  align?: TextAlign;
  fontSize?: number;
  /** Max number of lines; the last one is truncated with an ellipsis. */
  maxLines?: number;
  color?: [number, number, number];
  /** Soft dark shadow drawn behind the text so it stays legible over wallpaper previews. */
  outline?: boolean;
  bottomMargin?: number;
}

/** Style used for the user-facing title on wallpaper / playlist keys. */
export const KEY_TITLE_OPTIONS: DrawTextOptions = { align: "middle", fontSize: 11, maxLines: 3 };

const SUPERSAMPLE = 4;
const SIDE_PADDING = 4;
const EDGE_MARGIN = 5;
const LINE_HEIGHT = 1.15;
const CURVE_STEPS = 8;

let cachedFont: opentype.Font | null = null;
function getFont(): opentype.Font {
  if (!cachedFont) {
    const buf = readFileSync(FONT_PATH);
    cachedFont = opentype.parse(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
  }
  return cachedFont;
}

function measure(font: opentype.Font, text: string, size: number): number {
  return font.getAdvanceWidth(text, size);
}

/** Cuts a single word so it fits in maxWidth, returning [fitting part, rest]. */
function splitWord(font: opentype.Font, word: string, size: number, maxWidth: number): [string, string] {
  let i = word.length;
  while (i > 1 && measure(font, word.slice(0, i), size) > maxWidth) i--;
  return [word.slice(0, i), word.slice(i)];
}

function ellipsize(font: opentype.Font, line: string, size: number, maxWidth: number): string {
  let s = line.trimEnd();
  while (s.length > 0 && measure(font, s + "…", size) > maxWidth) s = s.slice(0, -1).trimEnd();
  return s + "…";
}

/** Word-wraps by real glyph widths. Explicit "\n" are kept (empty lines included). */
export function layoutLines(text: string, size: number, maxWidth: number, maxLines = Infinity): string[] {
  const font = getFont();
  const lines: string[] = [];

  for (const paragraph of text.split("\n")) {
    let current = "";
    const words = paragraph.split(/\s+/).filter(Boolean);
    if (words.length === 0) lines.push("");

    for (let word of words) {
      const candidate = current ? `${current} ${word}` : word;
      if (measure(font, candidate, size) <= maxWidth) {
        current = candidate;
        continue;
      }
      if (current) lines.push(current);
      current = "";
      while (measure(font, word, size) > maxWidth) {
        const [head, rest] = splitWord(font, word, size, maxWidth);
        lines.push(head);
        word = rest;
      }
      current = word;
    }
    if (current) lines.push(current);
  }

  if (lines.length > maxLines) {
    const kept = lines.slice(0, maxLines);
    kept[maxLines - 1] = ellipsize(font, kept[maxLines - 1], size, maxWidth);
    return kept;
  }
  return lines;
}

type Edge = { x0: number; y0: number; x1: number; y1: number; dir: number };

/** Flattens an opentype path into line edges (already in supersampled coordinates). */
function pathToEdges(path: opentype.Path): Edge[] {
  const edges: Edge[] = [];
  let sx = 0, sy = 0, cx = 0, cy = 0;
  const add = (x: number, y: number) => {
    const [x0, y0, x1, y1] = [cx * SUPERSAMPLE, cy * SUPERSAMPLE, x * SUPERSAMPLE, y * SUPERSAMPLE];
    if (y0 !== y1) edges.push(y0 < y1 ? { x0, y0, x1, y1, dir: 1 } : { x0: x1, y0: y1, x1: x0, y1: y0, dir: -1 });
    cx = x;
    cy = y;
  };

  for (const c of path.commands) {
    switch (c.type) {
      case "M":
        sx = cx = c.x;
        sy = cy = c.y;
        break;
      case "L":
        add(c.x, c.y);
        break;
      case "Q": {
        const [px, py] = [cx, cy];
        for (let i = 1; i <= CURVE_STEPS; i++) {
          const t = i / CURVE_STEPS, u = 1 - t;
          add(u * u * px + 2 * u * t * c.x1 + t * t * c.x, u * u * py + 2 * u * t * c.y1 + t * t * c.y);
        }
        break;
      }
      case "C": {
        const [px, py] = [cx, cy];
        for (let i = 1; i <= CURVE_STEPS; i++) {
          const t = i / CURVE_STEPS, u = 1 - t;
          add(
            u * u * u * px + 3 * u * u * t * c.x1 + 3 * u * t * t * c.x2 + t * t * t * c.x,
            u * u * u * py + 3 * u * u * t * c.y1 + 3 * u * t * t * c.y2 + t * t * t * c.y,
          );
        }
        break;
      }
      case "Z":
        add(sx, sy);
        break;
    }
  }
  return edges;
}

/** Non-zero winding scanline fill. Returns per-pixel coverage (0..1). */
function rasterize(edges: Edge[], width: number, height: number): Float32Array {
  const coverage = new Float32Array(width * height);
  const sw = width * SUPERSAMPLE;
  const weight = 1 / (SUPERSAMPLE * SUPERSAMPLE);

  for (let sy = 0; sy < height * SUPERSAMPLE; sy++) {
    const y = sy + 0.5;
    const hits: { x: number; dir: number }[] = [];
    for (const e of edges) {
      if (y < e.y0 || y >= e.y1) continue;
      hits.push({ x: e.x0 + ((y - e.y0) / (e.y1 - e.y0)) * (e.x1 - e.x0), dir: e.dir });
    }
    if (hits.length < 2) continue;
    hits.sort((a, b) => a.x - b.x);

    const row = Math.floor(sy / SUPERSAMPLE) * width;
    let winding = 0;
    for (let i = 0; i < hits.length - 1; i++) {
      winding += hits[i].dir;
      if (winding === 0) continue;
      const from = Math.max(0, Math.round(hits[i].x));
      const to = Math.min(sw, Math.round(hits[i + 1].x));
      for (let sx = from; sx < to; sx++) coverage[row + Math.floor(sx / SUPERSAMPLE)] += weight;
    }
  }

  for (let i = 0; i < coverage.length; i++) if (coverage[i] > 1) coverage[i] = 1;
  return coverage;
}

/** 1px dilation of a coverage mask, used for the outline. */
function dilate(mask: Float32Array, width: number, height: number): Float32Array {
  const out = new Float32Array(mask.length);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let m = 0;
      for (let dy = -1; dy <= 1; dy++) {
        const yy = y + dy;
        if (yy < 0 || yy >= height) continue;
        for (let dx = -1; dx <= 1; dx++) {
          const xx = x + dx;
          if (xx < 0 || xx >= width) continue;
          const v = mask[yy * width + xx] * (dx !== 0 && dy !== 0 ? 0.7 : 1);
          if (v > m) m = v;
        }
      }
      out[y * width + x] = m;
    }
  }
  return out;
}

/** Moves a mask down by `dy` pixels (soft drop shadow). */
function shift(mask: Float32Array, width: number, height: number, dy: number): Float32Array {
  const out = new Float32Array(mask.length);
  out.set(mask.subarray(0, width * (height - dy)), width * dy);
  return out;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function blend(img: any, mask: Float32Array, [r, g, b]: [number, number, number], opacity: number): void {
  const data: Buffer = img.bitmap.data;
  for (let i = 0; i < mask.length; i++) {
    const a = mask[i] * opacity;
    if (a <= 0) continue;
    const p = i * 4;
    data[p] = data[p] * (1 - a) + r * a;
    data[p + 1] = data[p + 1] * (1 - a) + g * a;
    data[p + 2] = data[p + 2] * (1 - a) + b * a;
    data[p + 3] = Math.max(data[p + 3], Math.round(a * 255));
  }
}

/** Draws centered, word-wrapped text on a Jimp image (mutates it). */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function drawText(img: any, text: string, options: DrawTextOptions = {}): void {
  const {
    align = "bottom",
    fontSize = 11,
    maxLines = 3,
    color = [255, 255, 255],
    outline = true,
    bottomMargin = EDGE_MARGIN,
  } = options;
  if (!text.trim()) return;

  const font = getFont();
  const width: number = img.bitmap.width;
  const height: number = img.bitmap.height;
  const lines = layoutLines(text, fontSize, width - SIDE_PADDING * 2, maxLines);

  const lineHeight = fontSize * LINE_HEIGHT;
  const capHeight = ((font.tables.os2?.sCapHeight || font.ascender * 0.7) / font.unitsPerEm) * fontSize;
  // Block height measured from the first cap top to the last baseline, so it centers visually.
  const blockHeight = capHeight + lineHeight * (lines.length - 1);

  let firstBaseline: number;
  if (align === "top") firstBaseline = EDGE_MARGIN + capHeight;
  else if (align === "middle") firstBaseline = (height - blockHeight) / 2 + capHeight;
  else firstBaseline = height - bottomMargin - (blockHeight - capHeight);

  const edges: Edge[] = [];
  lines.forEach((line, i) => {
    if (!line) return;
    const x = (width - measure(font, line, fontSize)) / 2;
    edges.push(...pathToEdges(font.getPath(line, x, firstBaseline + i * lineHeight, fontSize)));
  });

  const mask = rasterize(edges, width, height);
  if (outline) blend(img, shift(dilate(mask, width, height), width, height, 1), [0, 0, 0], 0.45);
  blend(img, mask, color, 1);
}

/** Loads an image (data URL or file path), draws the text on it and returns a PNG data URL. */
export async function renderKeyWithText(
  source: string,
  text: string,
  options: DrawTextOptions = {},
): Promise<string> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const img: any = source.startsWith("data:")
    ? await Jimp.fromBuffer(Buffer.from(source.split(",")[1], "base64"))
    : await Jimp.read(source);
  if (img.bitmap.width !== KEY_SIZE || img.bitmap.height !== KEY_SIZE) img.cover({ w: KEY_SIZE, h: KEY_SIZE });
  drawText(img, text, options);
  const buf = await img.getBuffer("image/png");
  return "data:image/png;base64," + buf.toString("base64");
}
