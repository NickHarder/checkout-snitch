/**
 * Make Checkout Snitch's promo videos into `store/`, to the family's promo plan: one idea, *Your
 * receipt is nobody else's business.*, opened on the viewer's own problem rather than the logo,
 * with the family's brand codes (the icon in the corner from the first frame, the subtract blade
 * that cuts the old thing in two, the shared end card with "An extension by Nick Harder"):
 *
 * - `promo-trailer.mp4`: 40 seconds, 1920x1080, with music (`tools/promo-music.ts`, in A major),
 *   for the listing's YouTube video: an order page, and what four ad networks were told about it,
 *   slip by slip ("Four ad networks heard about it."); the popup's receipt; the subtract, which
 *   cuts the sent receipt in two and brings in the stopped one; past receipts; the eight networks;
 *   the end card.
 * - `promo-video.mp4`: 15 seconds, 1280x720, with music, for X and LinkedIn: the slips, the
 *   subtract, the end card.
 * - `promo-short.mp4`: the same 15 seconds upright, 1080x1920, for Shorts, Reels and TikTok.
 *
 * The slips' words are what the extension's own reader and receipt write for the made-up order
 * (`store/demo-order.html`), and the page, popup and past receipts are pictures of the real,
 * built extension (`tools/promo-shots.ts`). Run after `npm run build`:
 *
 *     node tools/make-promo-videos.ts [--stills <directory>]
 *
 * --stills saves two stills of every scene of every cut and encodes nothing, to check the framing.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { NETWORK_NAMES } from "../src/network-names.ts";
import { beatSeconds, type MusicPlan, promoMusicWav } from "./promo-music.ts";
import { takeShots } from "./promo-shots.ts";
import {
  cornerIconHtml,
  cornerIconShown,
  endCardAnimations,
  endCardHtml,
  type FamilyBrand,
  type Filming,
  familyStageCss,
  film,
  flownIn,
  poppedIn,
  type StageAnimation,
  sceneShown,
  shownOnCut,
  slammedIn,
  stageSize,
  stills,
  subtractAnimations,
  subtractStrokeHtml,
  uprightStageSize,
} from "./promo-stage.ts";
import { familyFontFaceCss } from "./store-frames.ts";

/** The repository's root, one folder above this tool, and where the videos go. */
const REPOSITORY_ROOT = join(import.meta.dirname, "..");
const STORE_FOLDER = join(REPOSITORY_ROOT, "store");

/** Where `--stills` asks the stills to go, if it does. */
const STILLS_ARGUMENT_INDEX = process.argv.indexOf("--stills");
const STILLS_FOLDER =
  STILLS_ARGUMENT_INDEX >= 0 ? process.argv[STILLS_ARGUMENT_INDEX + 1] : undefined;

/** Checkout Snitch's raspberry and pink (`src/icons/icon.svg`), and the family's muted text. */
const MUTED_COLOR = "#666a76";
const ACCENT_COLOR = "#8e1f57";
const BRIGHT_ACCENT_COLOR = "#f6a6c9";

/** A PNG or SVG as a data address, for an `<img>`. */
function dataAddressOf(bytes: Buffer, mimeType: string): string {
  return `data:${mimeType};base64,${bytes.toString("base64")}`;
}

/** A PNG's size in CSS pixels: half its size in device pixels, from its header. */
function cssSizeOf(png: Buffer): { width: number; height: number } {
  return { width: png.readUInt32BE(16) / 2, height: png.readUInt32BE(20) / 2 };
}

const BRAND: FamilyBrand = {
  name: "Checkout Snitch",
  iconAddress: dataAddressOf(
    readFileSync(join(REPOSITORY_ROOT, "src/icons/icon.svg")),
    "image/svg+xml",
  ),
  deepAccent: ACCENT_COLOR,
  brightAccent: BRIGHT_ACCENT_COLOR,
  tagline: "Your receipt is nobody else\u2019s business.",
  detail: "Shows what your checkout sends, then stops it.",
};

/** What each network was told about the made-up order, as the popup words it. */
const SLIPS: ReadonlyArray<{ network: string; line: string }> = [
  { network: "Meta", line: "Purchase \u00b7 $41.99" },
  { network: "TikTok", line: "2 items: Blue mug, Tea towel" },
  { network: "Google Ads", line: "Order number 10432" },
  { network: "Pinterest", line: "Your email, scrambled" },
];

/** The scenes, in order; a cut plays some of them. */
const SCENE_NAMES = ["leak", "hold", "swap", "control", "networks", "close"] as const;
type SceneName = (typeof SCENE_NAMES)[number];

/** A cut of the video: when each scene starts and ends, its stage, its size and its file. */
interface Cut {
  readonly fileName: string;
  readonly totalSeconds: number;
  readonly upright: boolean;
  readonly scale: number;
  /** Each scene's start and end, in seconds; a scene a cut leaves out is absent. */
  readonly sceneSeconds: Partial<Record<SceneName, readonly [number, number]>>;
}

/** The trailer: the plan's beat sheet. */
const TRAILER_CUT: Cut = {
  fileName: "promo-trailer.mp4",
  totalSeconds: 40,
  upright: false,
  scale: 1.5,
  sceneSeconds: {
    leak: [0, 8],
    hold: [8, 14],
    swap: [14, 21],
    control: [21, 27],
    networks: [27, 33],
    close: [33, 40],
  },
};

/** The 15-second cuts: the slips, the swap, the end card. */
const SHORT_SCENES = { leak: [0, 5.5], swap: [5.5, 10], close: [10, 15] } as const;
const SHORT_CUT: Cut = {
  fileName: "promo-video.mp4",
  totalSeconds: 15,
  upright: false,
  scale: 1,
  sceneSeconds: SHORT_SCENES,
};
const UPRIGHT_CUT: Cut = {
  fileName: "promo-short.mp4",
  totalSeconds: 15,
  upright: true,
  scale: 1.5,
  sceneSeconds: SHORT_SCENES,
};

/** The swap scene's moments, in seconds from its start in the trailer. */
const SWAP_MOMENTS = { subtract: 1.5, after: 2.1, sub: 4.1 } as const;

/** How long `flownIn` and `slammedIn` take to land, in seconds (`tools/promo-stage.ts`). */
const FLY_IN_SECONDS = 0.5;
const SLAM_SECONDS = 0.15;

/** The music: A major, its parts on the trailer's cuts; F-sharp minor under the slips. */
function musicPlanOf(cut: Cut): MusicPlan {
  const swap = cut.sceneSeconds.swap ?? [0, 0];
  const close = cut.sceneSeconds.close ?? [cut.totalSeconds, cut.totalSeconds];
  const trailerSwap = TRAILER_CUT.sceneSeconds.swap ?? [0, 7];
  const pace = (swap[1] - swap[0]) / (trailerSwap[1] - trailerSwap[0]);
  const subtractAt = swap[0] + SWAP_MOMENTS.subtract * pace;
  return {
    totalSeconds: cut.totalSeconds,
    problemSeconds: 0,
    fixSeconds: Math.ceil((subtractAt + 0.6) / beatSeconds) * beatSeconds,
    closeSeconds: close[0],
    subtractSeconds: subtractAt,
    problemChords: [
      [54, 57, 61],
      [50, 54, 57],
      [54, 57, 61],
      [49, 53, 56],
    ],
    grooveChords: [
      [57, 61, 64],
      [52, 56, 59],
      [54, 57, 61],
      [50, 54, 57],
    ],
    closingChord: [57, 61, 64],
  };
}

const shots = await takeShots();

/** Where things sit on a stage, wide or upright. */
interface Layout {
  readonly width: number;
  readonly height: number;
  readonly captionTop: number;
  readonly captionSize: number;
  /** The order page's window. */
  readonly page: { left: number; top: number; width: number };
  /** The slips' column: its left, its first top, the step between slips and its width. */
  readonly slips: { left: number; top: number; step: number; width: number };
  /** The receipt card of the swap scene. */
  readonly receipt: { left: number; top: number; width: number };
  /** Where the line under the picture goes. */
  readonly subTop: number;
}

const WIDE_LAYOUT: Layout = {
  width: stageSize.width,
  height: stageSize.height,
  captionTop: 56,
  captionSize: 54,
  page: { left: 60, top: 170, width: 640 },
  slips: { left: 740, top: 176, step: 98, width: 480 },
  receipt: { left: 250, top: 160, width: 780 },
  subTop: 610,
};
const UPRIGHT_LAYOUT: Layout = {
  width: uprightStageSize.width,
  height: uprightStageSize.height,
  captionTop: 150,
  captionSize: 50,
  page: { left: 40, top: 330, width: 640 },
  slips: { left: 60, top: 740, step: 96, width: 600 },
  receipt: { left: 30, top: 380, width: 660 },
  subTop: 1140,
};

/** One slip: the network and the line it was told. */
function slipHtml(
  id: string,
  slip: { network: string; line: string },
  left: number,
  top: number,
  width: number,
): string {
  return `<div class="at slip pop" id="${id}" style="left:${left}px;top:${top}px;width:${width}px">
    <span class="slip-network">${slip.network}</span><span class="slip-line">${slip.line}</span></div>`;
}

/** The receipt card of the swap scene: every slip with a Sent or Stopped chip. */
function receiptCardHtml(id: string, layout: Layout, isStopped: boolean): string {
  const rows = SLIPS.map(
    (
      slip,
    ) => `<div class="row"><span class="row-network">${slip.network}</span><span class="row-line">${slip.line}</span>
      <span class="chip ${isStopped ? "stopped" : "sent"}">${isStopped ? "\u2713 Stopped" : "\u2197 Sent"}</span></div>`,
  ).join("");
  const title = isStopped ? "Kept in your browser" : "What this order told ad networks";
  return `<div class="at receipt" id="${id}" style="left:${layout.receipt.left}px;top:${layout.receipt.top}px;width:${layout.receipt.width}px;${isStopped ? "opacity:0" : ""}">
    <div class="receipt-title">${title}</div>${rows}</div>`;
}

/** The popup's cards, cropped from the shot, at a scale. */
function popupCardsHtml(id: string, left: number, top: number, scale: number): string {
  const popupSize = cssSizeOf(shots.popupStopped);
  const crop = { y: 128, height: 380 };
  return `<div class="at window pop" id="${id}" style="left:${left}px;top:${top}px;width:${popupSize.width * scale}px;height:${crop.height * scale}px;overflow:hidden">
    <img alt="" src="${dataAddressOf(shots.popupStopped, "image/png")}" style="position:absolute;left:0;top:${-crop.y * scale}px;width:${popupSize.width * scale}px"></div>`;
}

/** The stage for a layout: every scene, the corner icon. */
function stageHtmlOf(layout: Layout, upright: boolean): string {
  const caption = (id: string, text: string, extraStyle = ""): string =>
    `<div class="at centered caption pop" id="${id}" style="top:${layout.captionTop}px;${extraStyle}">${text}</div>`;
  const pageHeight =
    (layout.page.width * cssSizeOf(shots.orderPage).height) / cssSizeOf(shots.orderPage).width;
  const strokeBox = {
    left: layout.receipt.left,
    top: layout.receipt.top + 40,
    width: layout.receipt.width,
    height: 300,
  };
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><style>
  ${familyFontFaceCss(REPOSITORY_ROOT)}
  ${familyStageCss(layout.width, layout.height)}
  .caption { font-size: ${layout.captionSize}px; font-weight: 800; letter-spacing: -0.025em; line-height: 1.08; padding: 0 40px; }
  .sub { font-size: 27px; font-weight: 500; color: ${MUTED_COLOR}; line-height: 1.35; padding: 0 40px; }
  .window { border-radius: 14px; overflow: hidden; box-shadow: 0 24px 60px rgba(40, 36, 28, .22); background: #fff; }
  .slip { background: #fff; border-radius: 14px; border-left: 8px solid ${ACCENT_COLOR}; padding: 14px 20px; box-shadow: 0 14px 34px rgba(40, 36, 28, .16); }
  .slip-network { display: block; font-size: 20px; font-weight: 700; color: ${MUTED_COLOR}; }
  .slip-line { display: block; font-size: 28px; font-weight: 700; }
  .receipt { background: #fff; border-radius: 20px; padding: 22px 30px 18px; box-shadow: 0 24px 60px rgba(40, 36, 28, .22); }
  .receipt-title { font-size: 22px; font-weight: 700; color: ${MUTED_COLOR}; margin-bottom: 8px; }
  .row { display: flex; align-items: center; gap: 16px; padding: 14px 0; border-top: 1px solid #e4ded1; font-size: ${upright ? 24 : 26}px; }
  .row-network { flex: 0 0 ${upright ? 140 : 170}px; font-weight: 800; }
  .row-line { flex: 1; font-weight: 500; }
  .chip { flex: none; font-size: ${upright ? 18 : 20}px; font-weight: 700; padding: 4px 14px; border-radius: 999px; border: 2px solid ${ACCENT_COLOR}; }
  .chip.stopped { background: ${ACCENT_COLOR}; color: #fff; }
  .net { display: inline-block; margin: 10px 12px; padding: 16px 28px; border-radius: 999px; background: #fff; font-size: 34px; font-weight: 700; box-shadow: 0 10px 30px rgba(40, 36, 28, .14); }
</style></head><body>
  ${cornerIconHtml(BRAND)}

  <div class="scene" id="leak">
    ${caption("leak-question", "You just bought a mug.")}
    ${caption("leak-count", "Four ad networks heard about it.")}
    <img class="at window" alt="" src="${dataAddressOf(shots.orderPage, "image/png")}" style="left:${layout.page.left}px;top:${layout.page.top}px;width:${layout.page.width}px;height:${pageHeight}px">
    ${SLIPS.map((slip, slipIndex) => slipHtml(`slip-${slipIndex}`, slip, layout.slips.left, layout.slips.top + slipIndex * layout.slips.step, layout.slips.width)).join("")}
    <div class="at centered sub pop" id="leak-sub" style="top:${layout.subTop}px">The total, the items, the order number, your email.</div>
  </div>

  ${
    upright
      ? ""
      : `<div class="scene" id="hold">
    <div class="at" style="left:80px;top:170px;width:560px">
      <div class="caption pop" id="hold-caption" style="padding:0">Checkout Snitch shows you the receipt.</div>
      <div class="sub pop" id="hold-sub" style="padding:0;margin-top:32px">Network by network, in plain words.</div>
    </div>
    ${popupCardsHtml("hold-popup", 700, 70, 1.55)}
  </div>`
  }

  <div class="scene" id="swap">
    ${receiptCardHtml("swap-sent", layout, false)}
    ${receiptCardHtml("swap-stopped", layout, true)}
    ${subtractStrokeHtml("swap-stroke", BRAND, strokeBox)}
    ${caption("swap-caption", BRAND.tagline)}
    <div class="at centered sub pop" id="swap-sub" style="top:${layout.subTop}px">Stopped before it leaves your browser.</div>
  </div>

  ${
    upright
      ? ""
      : `<div class="scene" id="control">
    ${caption("control-caption", "Keep a receipt of every order.")}
    <img class="at window pop" id="control-page" alt="" src="${dataAddressOf(shots.pastReceipts, "image/png")}" style="left:320px;top:150px;width:640px">
    <div class="at centered sub pop" id="control-sub" style="top:${layout.subTop}px">Allow a shop in one click if its checkout sticks.</div>
  </div>

  <div class="scene" id="networks">
    ${caption("networks-caption", "Eight ad networks. Any shop.")}
    <div class="at centered" style="top:200px;padding:0 100px">
      ${Object.values(NETWORK_NAMES)
        .map(
          (networkName, networkIndex) =>
            `<span class="net pop" id="net-${networkIndex}">${networkName}</span>`,
        )
        .join("")}
    </div>
    <div class="at centered sub pop" id="networks-sub" style="top:${layout.subTop}px">Stopped on checkout and order pages.</div>
  </div>`
  }

  ${endCardHtml(BRAND, upright)}

  <div class="at" style="left:0;right:0;bottom:0;height:10px;background:${ACCENT_COLOR};z-index:20"></div>
</body></html>`;
}

/** Shows an element at once from one time and hides it at once at another. */
function shownUntil(selector: string, startSeconds: number, endSeconds: number): StageAnimation {
  return {
    selector,
    keyframes: [
      ...(startSeconds > 0 ? [{ at: startSeconds - 0.001, opacity: 0 }] : []),
      { at: startSeconds, opacity: 1 },
      { at: endSeconds - 0.001, opacity: 1 },
      { at: endSeconds, opacity: 0 },
    ],
  };
}

/** Every animation of a cut. A scene's moments are seconds from its start in the trailer. */
function animationsOf(cut: Cut): StageAnimation[] {
  const animations: StageAnimation[] = [];
  const closeStart = cut.sceneSeconds.close?.[0] ?? cut.totalSeconds;
  animations.push(cornerIconShown(closeStart));
  for (const sceneName of SCENE_NAMES) {
    const sceneTimes = cut.sceneSeconds[sceneName];
    if (sceneTimes === undefined) {
      continue;
    }
    const [startSeconds, endSeconds] = sceneTimes;
    const trailerTimes = TRAILER_CUT.sceneSeconds[sceneName] ?? sceneTimes;
    // A shorter cut plays a scene's moments closer together, in the same proportions.
    const pace = (endSeconds - startSeconds) / (trailerTimes[1] - trailerTimes[0]);
    const at = (trailerOffsetSeconds: number): number => startSeconds + trailerOffsetSeconds * pace;
    animations.push(sceneShown(`#${sceneName}`, startSeconds, endSeconds, cut.totalSeconds));
    if (sceneName === "leak") {
      // Each slip at least eight frames after the last, so they read as a sequence.
      const slipGap = Math.max(8 / 30, 0.7 * pace);
      const slipAt = (slipIndex: number): number => at(1.4) + slipIndex * slipGap;
      const countAt = slipAt(SLIPS.length) + 0.2 * pace;
      animations.push(shownUntil("#leak-question", startSeconds, countAt));
      SLIPS.forEach((_slip, slipIndex) => {
        animations.push(
          poppedIn(`#slip-${slipIndex}`, slipAt(slipIndex), "translateX(-120px) scale(.9)"),
        );
      });
      animations.push(slammedIn("#leak-count", countAt));
      animations.push(poppedIn("#leak-sub", countAt + 0.6 * pace));
    }
    if (sceneName === "hold") {
      animations.push(shownOnCut("#hold-caption", startSeconds));
      animations.push(poppedIn("#hold-popup", at(0.4), "translateY(60px) scale(.94)"));
      animations.push(poppedIn("#hold-sub", at(1.8)));
    }
    if (sceneName === "swap") {
      const subtractAt = at(SWAP_MOMENTS.subtract);
      animations.push(...subtractAnimations("swap-stroke", subtractAt, ["#swap-sent"]));
      animations.push(flownIn("#swap-stopped", at(SWAP_MOMENTS.after)));
      // The caption slams down in the frame the stopped receipt lands.
      const landsAt = at(SWAP_MOMENTS.after) + FLY_IN_SECONDS;
      animations.push(slammedIn("#swap-caption", landsAt - SLAM_SECONDS));
      animations.push(poppedIn("#swap-sub", at(SWAP_MOMENTS.sub)));
    }
    if (sceneName === "control") {
      animations.push(shownOnCut("#control-caption", startSeconds));
      animations.push(poppedIn("#control-page", at(0.4), "translateY(60px) scale(.94)"));
      animations.push(poppedIn("#control-sub", at(2)));
    }
    if (sceneName === "networks") {
      animations.push(shownOnCut("#networks-caption", startSeconds));
      Object.keys(NETWORK_NAMES).forEach((_networkId, networkIndex) => {
        animations.push(poppedIn(`#net-${networkIndex}`, at(0.6 + networkIndex * 0.3)));
      });
      animations.push(poppedIn("#networks-sub", at(3.4)));
    }
    if (sceneName === "close") {
      animations.push(...endCardAnimations(startSeconds, BRAND.detail !== null));
    }
  }
  return animations;
}

/** Save two stills of every scene of a cut. */
async function saveStills(cut: Cut, filming: Filming, stillsFolder: string): Promise<void> {
  mkdirSync(stillsFolder, { recursive: true });
  const moments = SCENE_NAMES.flatMap((sceneName) => {
    const sceneTimes = cut.sceneSeconds[sceneName];
    if (sceneTimes === undefined) {
      return [];
    }
    const [startSeconds, endSeconds] = sceneTimes;
    return [
      { name: `${sceneName}-a`, seconds: startSeconds + (endSeconds - startSeconds) * 0.3 },
      { name: `${sceneName}-b`, seconds: endSeconds - 0.3 },
    ];
  });
  const pictures = await stills(
    filming,
    moments.map((moment) => moment.seconds),
  );
  pictures.forEach((picture, pictureIndex) => {
    const moment = moments[pictureIndex];
    if (moment !== undefined) {
      writeFileSync(join(stillsFolder, `${cut.fileName}-${moment.name}.png`), picture);
    }
  });
}

for (const cut of [TRAILER_CUT, SHORT_CUT, UPRIGHT_CUT]) {
  const layout = cut.upright ? UPRIGHT_LAYOUT : WIDE_LAYOUT;
  const filming: Filming = {
    stageHtml: stageHtmlOf(layout, cut.upright),
    animations: animationsOf(cut),
    totalSeconds: cut.totalSeconds,
    framesPerSecond: 30,
    scale: cut.scale,
    outputPath: join(STORE_FOLDER, cut.fileName),
    ...(cut.upright ? { stage: uprightStageSize } : {}),
    ...(STILLS_FOLDER === undefined ? { musicWav: promoMusicWav(musicPlanOf(cut)) } : {}),
  };
  if (STILLS_FOLDER !== undefined) {
    await saveStills(cut, filming, STILLS_FOLDER);
    continue;
  }
  await film(filming);
  console.log(`store/${cut.fileName}`);
}
