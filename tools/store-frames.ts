/**
 * The extension family's store frames, the same file in every repository of the family: the HTML
 * of a 1280x800 screenshot, the 440x280 small promo tile and the 1400x560 marquee tile, laid out
 * once so the three listings match (the brand guide's "Store listing assets"). Each repository's
 * image script captures its own pictures and hands them to these frames; only the name, the icon,
 * the accent and the words change. Text is set in Inter from the pinned font file in
 * `store/fonts/` (SIL Open Font License), never the machine's system font, so the art is the same
 * on every computer.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";

/** The family's shared colours: cream ground, ink, muted text, hairlines, white cards. */
export const familyColors = {
  cream: "#f5f1e8",
  ink: "#1f2430",
  muted: "#666a76",
  hairline: "#e4ded1",
  card: "#ffffff",
} as const;

/** The line every listing of the family closes on. */
export const familyClosingLine = "Nothing leaves your browser.";

/** The closing line of an extension that makes any request of its own, even one with no data. */
export const familyClosingLineWithRequests = "Nothing about you leaves your browser.";

/** The maker's name, which the family's extensions carry as their endorser. */
export const familyName = "Nick Harder";

/** The endorser line on the marquee tile, the end cards and the website. */
export const familyEndorser = `An extension by ${familyName}`;

/** The family's own line, under the endorser on end cards and on the website. */
export const familyLine = "The web, minus the catch.";

/** The call to action every end card closes on. */
export const familyCallToAction = "Add to Chrome. It’s free.";

/** The store's sizes, in pixels. */
export const screenshotSizeInPixels = { width: 1280, height: 800 } as const;
export const smallTileSizeInPixels = { width: 440, height: 280 } as const;
export const marqueeTileSizeInPixels = { width: 1400, height: 560 } as const;

/** What one extension brings to the frames. */
export interface FamilyMember {
  /** The extension's name, as the manifest says it. */
  readonly name: string;
  /** Its deep accent, from the brand guide. */
  readonly deepAccent: string;
  /** Its icon, as a data URL (SVG or PNG). */
  readonly iconDataUrl: string;
}

/**
 * The `@font-face` rule for the pinned Inter, with the font inlined, so a page set with
 * `setContent` needs no file access.
 *
 * @param repositoryRoot - The repository's root, which holds `store/fonts/`.
 * @returns CSS that defines the "Family Inter" face.
 */
export function familyFontFaceCss(repositoryRoot: string): string {
  const fontBytes = readFileSync(join(repositoryRoot, "store/fonts/inter-latin-wght-normal.woff2"));
  const fontDataUrl = `data:font/woff2;base64,${fontBytes.toString("base64")}`;
  return `@font-face{font-family:"Family Inter";font-style:normal;font-weight:100 900;
    font-display:block;src:url(${fontDataUrl}) format("woff2")}`;
}

/** The base style every frame shares. */
function baseStyle(fontFaceCss: string, width: number, height: number): string {
  return `${fontFaceCss}
  html,body{margin:0;width:${width}px;height:${height}px;overflow:hidden}
  body{background:${familyColors.cream};color:${familyColors.ink};box-sizing:border-box;
    font-family:"Family Inter",sans-serif;-webkit-font-smoothing:antialiased}
  .card{display:block;background:${familyColors.card};border-radius:12px;
    box-shadow:0 1px 0 ${familyColors.hairline},0 16px 44px rgba(31,36,48,.16)}`;
}

/** A picture as an `<img class="card">`, scaled to fit a box and never past its own size. */
export function cardPicture(
  pictureDataUrl: string,
  maximumWidthInPixels: number,
  maximumHeightInPixels: number,
): string {
  return `<img class="card" alt="" src="${pictureDataUrl}"
    style="max-width:${maximumWidthInPixels}px;max-height:${maximumHeightInPixels}px">`;
}

/** The part of a picture to show, in the picture's CSS pixels (half its device pixels). */
export interface PictureCrop {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/**
 * Part of a picture, enlarged, on a card: the brand guide asks that the thing a screenshot is about
 * fill most of the frame, so a price, a link or a name reads at the store's half size.
 *
 * @param pictureDataUrl - A PNG taken at twice its CSS pixels.
 * @param pictureWidthInPixels - The picture's width in CSS pixels.
 * @param crop - The part to show, in CSS pixels.
 * @param scale - How much to enlarge it.
 */
export function croppedPicture(
  pictureDataUrl: string,
  pictureWidthInPixels: number,
  crop: PictureCrop,
  scale: number,
): string {
  return `<div class="card" style="position:relative;overflow:hidden;width:${crop.width * scale}px;
    height:${crop.height * scale}px"><img alt="" src="${pictureDataUrl}" style="position:absolute;
    left:${-crop.x * scale}px;top:${-crop.y * scale}px;width:${pictureWidthInPixels * scale}px"></div>`;
}

/**
 * Two pictures side by side, each under a label: "Without <name>" in muted grey and
 * "With <name>" in the accent.
 */
export function beforeAfterPictures(
  member: FamilyMember,
  beforeDataUrl: string,
  afterDataUrl: string,
  maximumHeightInPixels: number,
): string {
  const label = (text: string, background: string): string =>
    `<span style="display:inline-block;margin:0 0 12px;padding:6px 14px;border-radius:8px;
      background:${background};color:#fff;font-size:18px;font-weight:700">${text}</span>`;
  return `<div style="display:flex;gap:32px;align-items:flex-start">
    <div>${label(`Without ${member.name}`, familyColors.muted)}${cardPicture(beforeDataUrl, 544, maximumHeightInPixels - 48)}</div>
    <div>${label(`With ${member.name}`, member.deepAccent)}${cardPicture(afterDataUrl, 544, maximumHeightInPixels - 48)}</div>
  </div>`;
}

/**
 * The privacy screenshot's picture: the icon and three or four short facts, large enough to read
 * at the store's half size, in place of a shrunken welcome page.
 *
 * @param member - The extension.
 * @param facts - Each one true for every user and checkable in the code: "No account."
 */
export function privacyFactsPicture(member: FamilyMember, facts: readonly string[]): string {
  const check = `<svg width="36" height="36" viewBox="0 0 36 36" aria-hidden="true" style="flex:none">
    <circle cx="18" cy="18" r="18" fill="${member.deepAccent}"/>
    <path d="M10 18.5l5.5 5.5L26 13" fill="none" stroke="#fff" stroke-width="3.6" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
  const rows = facts
    .map(
      (fact) =>
        `<div style="display:flex;gap:20px;align-items:center;font-size:32px;font-weight:600">${check}<span>${fact}</span></div>`,
    )
    .join("");
  return `<div class="card" style="display:flex;align-items:center;gap:56px;padding:52px 64px">
    <img alt="" src="${member.iconDataUrl}" style="width:220px;height:220px">
    <div style="display:grid;gap:26px">${rows}</div></div>`;
}

/** The height left for the picture under a headline alone, and under a headline and a subline. */
export const pictureAreaHeightInPixels = { headlineOnly: 576, withSubline: 528 } as const;

/**
 * One 1280x800 screenshot: the headline (44 px, weight 600) and an optional subline (26 px, 500)
 * at the top, never more than two lines of text, and the picture centred in the rest.
 *
 * @param fontFaceCss - From `familyFontFaceCss`.
 * @param headline - Verb first, at most eight words.
 * @param subline - One short line, or null.
 * @param pictureHtml - The picture: `cardPicture` or `beforeAfterPictures`, or any HTML.
 * @returns The page to capture at 1280x800.
 */
export function screenshotPage(
  fontFaceCss: string,
  headline: string,
  subline: string | null,
  pictureHtml: string,
): string {
  const sublineHtml = subline === null ? "" : `<p class="subline">${subline}</p>`;
  return `<!doctype html><html lang="en"><meta charset="utf-8"><style>
  ${baseStyle(fontFaceCss, screenshotSizeInPixels.width, screenshotSizeInPixels.height)}
  body{display:flex;flex-direction:column;align-items:center;padding:56px 80px 0}
  h1{margin:0;font-size:44px;font-weight:600;letter-spacing:-0.6px;line-height:1.2;text-align:center;text-wrap:balance}
  .subline{margin:10px 0 0;font-size:26px;font-weight:500;color:${familyColors.muted};text-align:center}
  .stage{flex:1;width:100%;display:flex;align-items:center;justify-content:center;padding:0 0 32px}
  </style><h1>${headline}</h1>${sublineHtml}<div class="stage">${pictureHtml}</div></html>`;
}

/**
 * The icon on a cream rounded square, so it stands out on the deep accent of the tiles.
 *
 * @param member - The extension.
 * @param sizeInPixels - The square's side.
 */
function iconOnCream(member: FamilyMember, sizeInPixels: number): string {
  return `<div style="flex:none;width:${sizeInPixels}px;height:${sizeInPixels}px;border-radius:${sizeInPixels * 0.26}px;
    background:${familyColors.cream};display:grid;place-content:center;box-shadow:0 10px 30px rgba(0,0,0,.25)">
    <img alt="" src="${member.iconDataUrl}" style="width:${sizeInPixels * 1.08}px;height:${sizeInPixels * 1.08}px"></div>`;
}

/** The longest name, in characters, that fits beside the icon on one line of the small tile. */
const longestOneLineName = 10;

/**
 * The name as the small tile sets it: one line, or two for a long name, split at the space that
 * keeps the longer line shortest. The break is written out because a line the browser wraps by
 * itself leaves its box at full width, which pushes the icon against the tile's edge.
 *
 * @param name - The extension's name.
 * @returns HTML for the heading.
 */
export function smallTileName(name: string): string {
  const words = name.split(" ");
  if (name.length <= longestOneLineName || words.length === 1) return name;
  const splits = words.slice(1).map((_, index) => {
    return [words.slice(0, index + 1).join(" "), words.slice(index + 1).join(" ")];
  });
  const longerLine = (lines: string[]): number => Math.max(...lines.map((line) => line.length));
  return splits
    .reduce((best, lines) => (longerLine(lines) <= longerLine(best) ? lines : best))
    .join("<br>");
}

/**
 * The 440x280 small promo tile: full bleed in the extension's deep accent, the icon on a cream
 * square and the name in white, nothing else. Chrome asks for saturated colour, little white or
 * light grey, and almost no text on tiles, so they read at half size and side by side.
 */
export function smallTilePage(fontFaceCss: string, member: FamilyMember): string {
  return `<!doctype html><html lang="en"><meta charset="utf-8"><style>
  ${baseStyle(fontFaceCss, smallTileSizeInPixels.width, smallTileSizeInPixels.height)}
  body{background:${member.deepAccent};color:#fff;display:flex;align-items:center;justify-content:center;gap:22px}
  h1{margin:0;font-size:46px;font-weight:800;letter-spacing:-1px;line-height:1.1;white-space:nowrap}
  </style>${iconOnCream(member, 112)}<h1>${smallTileName(member.name)}</h1></html>`;
}

/**
 * The 1400x560 marquee tile: full bleed in the deep accent, the icon, the name and the family's
 * endorser line on the left, and one picture on the right: the product, or the extension's
 * signature image (No Sale's struck price falling away).
 */
export function marqueeTilePage(
  fontFaceCss: string,
  member: FamilyMember,
  pictureHtml: string,
): string {
  return `<!doctype html><html lang="en"><meta charset="utf-8"><style>
  ${baseStyle(fontFaceCss, marqueeTileSizeInPixels.width, marqueeTileSizeInPixels.height)}
  body{background:${member.deepAccent};color:#fff;display:flex;align-items:center;padding:0 80px 0 96px;gap:64px}
  .brand{flex:0 0 440px}
  h1{margin:28px 0 0;font-size:76px;font-weight:800;letter-spacing:-2px;line-height:1.05}
  .endorser{margin:14px 0 0;font-size:22px;font-weight:600;color:rgba(255,255,255,.72)}
  .picture{flex:1;display:flex;align-items:center;justify-content:center}
  </style><div class="brand">${iconOnCream(member, 150)}<h1>${member.name}</h1>
  <p class="endorser">${familyEndorser}</p></div>
  <div class="picture">${pictureHtml}</div></html>`;
}
