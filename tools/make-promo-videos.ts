/**
 * Make Checkout Snitch's promo videos into `store/`, to the family's promo plan: one idea, *Your
 * receipt is nobody else's business.*, opened on the viewer's own problem rather than the logo,
 * with the family's brand codes (the icon in the corner from the first frame, the subtract blade
 * that cuts the old thing in two, the shared end card with "An extension by Nick Harder"):
 *
 * - `promo-trailer.mp4`: 30 seconds, 1920x1080, with music (`tools/promo-music.ts`, in A major),
 *   for the listing's YouTube video: an order page, and what four ad networks were told about it,
 *   slip by slip ("Four ad networks heard about it."); the subtract, which cuts the popup's Sent
 *   receipt in two and brings in the Stopped one; the note on the order page; a past receipt; the eight trackers; the end card.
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
import { NOTE_ZOOM, POPUP_CARD_PAIRS, takeShots } from "./promo-shots.ts";
import {
  cameraMovedIn,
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
const SCENE_NAMES = ["leak", "swap", "note", "control", "networks", "close"] as const;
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
  totalSeconds: 30,
  upright: false,
  scale: 1.5,
  sceneSeconds: {
    leak: [0, 5],
    swap: [5, 10],
    note: [10, 13],
    control: [13, 19],
    networks: [19, 25],
    close: [25, 30],
  },
};

/** The 15-second cuts: the slips, the swap, the end card. */
const SHORT_SCENES = { leak: [0, 4], swap: [4, 10], close: [10, 15] } as const;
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

/** How long the swap scene's moments below need at the trailer's pace, in seconds. */
const SWAP_SECONDS = 8;

/** The swap scene's moments, in seconds from its start in the trailer. */
const SWAP_MOMENTS = { subtract: 0.8, after: 1.4, sub: 3.4 } as const;

/** How long `flownIn` and `slammedIn` take to land, in seconds (`tools/promo-stage.ts`). */
const FLY_IN_SECONDS = 0.5;
const SLAM_SECONDS = 0.15;

/** How close together a cut plays the swap scene's moments: as in the trailer, which moves on to the note, or closer. */
function swapPaceOf(cut: Cut): number {
  const [startSeconds, endSeconds] = cut.sceneSeconds.swap ?? [0, SWAP_SECONDS];
  return cut.sceneSeconds.note === undefined ? (endSeconds - startSeconds) / SWAP_SECONDS : 1;
}

/** The music: A major, its parts on the trailer's cuts; F-sharp minor under the slips. */
function musicPlanOf(cut: Cut): MusicPlan {
  const swap = cut.sceneSeconds.swap ?? [0, 0];
  const close = cut.sceneSeconds.close ?? [cut.totalSeconds, cut.totalSeconds];
  const pace = swapPaceOf(cut);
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
  /** The order page's window. */
  readonly page: { left: number; top: number; width: number };
  /** The slips' column: its left, its first top, the step between slips and its width. */
  readonly slips: { left: number; top: number; step: number; width: number };
  /** The popup's cards in the swap scene: their top, how much they are enlarged, and the gap between the pairs. */
  readonly cards: { top: number; scale: number; gap: number };
  /** Where the line under the picture goes. */
  readonly subTop: number;
}

const WIDE_LAYOUT: Layout = {
  width: stageSize.width,
  height: stageSize.height,
  captionTop: 56,
  page: { left: 60, top: 170, width: 640 },
  slips: { left: 740, top: 176, step: 98, width: 480 },
  cards: { top: 156, scale: 1.6, gap: 28 },
  subTop: 610,
};
const UPRIGHT_LAYOUT: Layout = {
  width: uprightStageSize.width,
  height: uprightStageSize.height,
  captionTop: 150,
  page: { left: 40, top: 312, width: 640 },
  slips: { left: 60, top: 740, step: 96, width: 600 },
  cards: { top: 320, scale: 1.5, gap: 0 },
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

/** The box the swap scene's cards fill: the pairs side by side on a wide stage, stacked upright. */
function cardsBox(
  layout: Layout,
  upright: boolean,
): Record<"left" | "top" | "width" | "height", number> {
  const { top, scale, gap } = layout.cards;
  const [first, second] = POPUP_CARD_PAIRS;
  const width = upright ? first.width * scale : (first.width + second.width) * scale + gap;
  const height = upright ? (first.height + second.height) * scale : first.height * scale;
  return { left: (layout.width - width) / 2, top, width, height };
}

/** The popup's four cards, from a picture of the real popup, as one element the blade can cut. */
function popupCardsHtml(id: string, popup: Buffer, layout: Layout, upright: boolean): string {
  const { scale, gap } = layout.cards;
  const box = cardsBox(layout, upright);
  const pairs = POPUP_CARD_PAIRS.map(
    (
      crop,
    ) => `<div${upright ? "" : ' class="window"'} style="position:relative;overflow:hidden;flex:none;width:${crop.width * scale}px;height:${crop.height * scale}px">
    <img alt="" src="${dataAddressOf(popup, "image/png")}" style="position:absolute;left:${-crop.x * scale}px;top:${-crop.y * scale}px;width:${cssSizeOf(popup).width * scale}px"></div>`,
  ).join("");
  return `<div class="at${upright ? " window" : ""}" id="${id}" style="left:${box.left}px;top:${box.top}px;width:${box.width}px;display:flex;align-items:flex-start;gap:${gap}px;flex-direction:${upright ? "column" : "row"}">${pairs}</div>`;
}

/** The part of the order page the opening shows: the thanks, the two items and the total. */
const ORDER_CROP = { x: 26, y: 152, width: 548, height: 344 } as const;

/** The part of the past receipt the control scene shows: the order and what Meta was told. */
const RECEIPT_CROP = { width: 592, height: 248 } as const;
const RECEIPT_SCALE = 1.6;

/** How large the trailer shows the note, against its size on the page, and where its button is in it. */
const NOTE_SCALE = 2.6;
const NOTE_BUTTON = { right: 16.4, bottom: 12.4, width: 97, height: 32 } as const;

/** The stage for a layout: every scene, the corner icon. */
function stageHtmlOf(layout: Layout, upright: boolean): string {
  const caption = (id: string, text: string, extraStyle = ""): string =>
    `<div class="at centered caption pop" id="${id}" style="top:${layout.captionTop}px;${extraStyle}">${text}</div>`;
  const pageScale = layout.page.width / ORDER_CROP.width;
  const strokeBox = cardsBox(layout, upright);
  const noteSize = cssSizeOf(shots.note);
  const noteWidth = (noteSize.width / NOTE_ZOOM) * NOTE_SCALE;
  const noteHeight = (noteSize.height / NOTE_ZOOM) * NOTE_SCALE;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><style>
  ${familyFontFaceCss(REPOSITORY_ROOT)}
  ${familyStageCss(layout.width, layout.height)}
  /* The blade's clip cuts a shadow off square, so the receipt it cuts has none. */
  #swap-sent, #swap-sent .window, #swap-sent-slice-b, #swap-sent-slice-b .window { box-shadow: none; }
  .slip { background: #fff; border-radius: 14px; border-left: 8px solid ${ACCENT_COLOR}; padding: 14px 20px; box-shadow: 0 14px 34px rgba(40, 36, 28, .16); }
  .slip-network { display: block; font-size: 20px; font-weight: 700; color: ${MUTED_COLOR}; }
  .slip-line { display: block; font-size: 28px; font-weight: 700; }
</style></head><body>
  ${cornerIconHtml(BRAND)}

  <div class="scene" id="leak">
    ${caption("leak-question", "You just bought a mug.")}
    ${caption("leak-count", "Four ad networks heard about it.")}
    <div class="at window" style="left:${layout.page.left}px;top:${layout.page.top}px;width:${layout.page.width}px;height:${ORDER_CROP.height * pageScale}px"><img alt="" src="${dataAddressOf(shots.orderPage, "image/png")}" style="position:absolute;left:${-ORDER_CROP.x * pageScale}px;top:${-ORDER_CROP.y * pageScale}px;width:${cssSizeOf(shots.orderPage).width * pageScale}px"></div>
    ${SLIPS.map((slip, slipIndex) => slipHtml(`slip-${slipIndex}`, slip, layout.slips.left, layout.slips.top + slipIndex * layout.slips.step, layout.slips.width)).join("")}
    <div class="at centered sub pop" id="leak-sub" style="top:${layout.subTop}px">The total, the items, the order number, your email.</div>
  </div>

  <div class="scene" id="swap">
    ${popupCardsHtml("swap-sent", shots.popupSent, layout, upright)}
    <div class="at" id="swap-camera" style="inset:0">${popupCardsHtml("swap-stopped", shots.popupStopped, layout, upright)}</div>
    ${subtractStrokeHtml("swap-stroke", BRAND, strokeBox)}
    ${caption("swap-caption", BRAND.tagline)}
    <div class="at centered sub pop" id="swap-sub" style="top:${layout.subTop}px">Stopped before it leaves your browser.</div>
  </div>

  ${
    upright
      ? ""
      : `<div class="scene" id="note">
    ${caption("note-caption", "A small note tells you.")}
    <div class="at pop" id="note-card" style="left:${(layout.width - noteWidth) / 2}px;top:210px;width:${noteWidth}px;height:${noteHeight}px;border-radius:${10 * NOTE_SCALE}px;overflow:hidden;box-shadow:0 24px 60px rgba(40, 36, 28, .2)"><img alt="" src="${dataAddressOf(shots.note, "image/png")}" style="width:${noteWidth}px">
      <div class="at pop" id="note-press" style="right:${NOTE_BUTTON.right * NOTE_SCALE - 8}px;bottom:${NOTE_BUTTON.bottom * NOTE_SCALE - 8}px;width:${NOTE_BUTTON.width * NOTE_SCALE}px;height:${NOTE_BUTTON.height * NOTE_SCALE}px;box-sizing:content-box;border:8px solid ${BRIGHT_ACCENT_COLOR};border-radius:999px"></div></div>
  </div>

  <div class="scene" id="control">
    ${caption("control-caption", "Look back for thirty days.")}
    <div class="at window pop" id="control-receipt" style="left:${(layout.width - RECEIPT_CROP.width * RECEIPT_SCALE) / 2}px;top:176px;width:${RECEIPT_CROP.width * RECEIPT_SCALE}px;height:${RECEIPT_CROP.height * RECEIPT_SCALE}px"><img id="control-receipt-picture" alt="" src="${dataAddressOf(shots.pastReceipt, "image/png")}" style="position:absolute;left:0;top:0;width:${RECEIPT_CROP.width * RECEIPT_SCALE}px"></div>
    <div class="at centered sub pop" id="control-sub" style="top:${layout.subTop}px">Past receipts stay in your browser. Forget any of them.</div>
  </div>

  <div class="scene" id="networks">
    ${caption("networks-caption", "Eight trackers, stopped.")}
    <div class="at centered" style="top:200px;padding:0 100px">
      ${Object.values(NETWORK_NAMES)
        .map(
          (networkName, networkIndex) =>
            `<span class="place pop" id="net-${networkIndex}">${networkName}</span>`,
        )
        .join("")}
    </div>
    <div class="at centered sub pop" id="networks-sub" style="top:480px">Checkout stuck? Let that shop send with one switch.</div>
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
    const pace =
      sceneName === "swap"
        ? swapPaceOf(cut)
        : (endSeconds - startSeconds) / (trailerTimes[1] - trailerTimes[0]);
    const at = (trailerOffsetSeconds: number): number => startSeconds + trailerOffsetSeconds * pace;
    animations.push(sceneShown(`#${sceneName}`, startSeconds, endSeconds, cut.totalSeconds));
    if (sceneName === "leak") {
      // Each slip at least eight frames after the last, so they read as a sequence.
      const slipGap = Math.max(8 / 30, 0.45 * pace);
      const slipAt = (slipIndex: number): number => at(0.5) + slipIndex * slipGap;
      const countAt = slipAt(SLIPS.length) + 0.1 * pace;
      animations.push(shownUntil("#leak-question", startSeconds, countAt));
      SLIPS.forEach((_slip, slipIndex) => {
        animations.push(
          poppedIn(`#slip-${slipIndex}`, slipAt(slipIndex), "translateX(-120px) scale(.9)"),
        );
      });
      animations.push(slammedIn("#leak-count", countAt));
      animations.push(poppedIn("#leak-sub", countAt + 0.6 * pace));
    }
    if (sceneName === "swap") {
      const subtractAt = at(SWAP_MOMENTS.subtract);
      animations.push(...subtractAnimations("swap-stroke", subtractAt, ["#swap-sent"]));
      animations.push(flownIn("#swap-stopped", at(SWAP_MOMENTS.after)));
      // The caption slams down in the frame the stopped receipt lands.
      const landsAt = at(SWAP_MOMENTS.after) + FLY_IN_SECONDS;
      animations.push(slammedIn("#swap-caption", landsAt - SLAM_SECONDS));
      animations.push(poppedIn("#swap-sub", at(SWAP_MOMENTS.sub)));
      // Then the camera goes in a little, so the picture keeps moving while it is read.
      const cameraStarts = at(SWAP_MOMENTS.sub) + (cut.sceneSeconds.note === undefined ? 1 : 0);
      animations.push(
        cameraMovedIn("#swap-camera", cameraStarts, cameraStarts + 1.6, { x: 50, y: 22 }, 1.06),
      );
    }
    if (sceneName === "note") {
      animations.push(shownOnCut("#note-caption", startSeconds));
      animations.push(poppedIn("#note-card", at(0.3), "translateY(80px) scale(.94)"));
      // The button is pressed just before the cut to the receipt it opens.
      animations.push(poppedIn("#note-press", at(2.3), "scale(1.25)"));
    }
    if (sceneName === "control") {
      animations.push(shownOnCut("#control-caption", startSeconds));
      animations.push(poppedIn("#control-receipt", at(0.4), "translateY(60px) scale(.94)"));
      animations.push(poppedIn("#control-sub", at(1.8)));
      animations.push(
        cameraMovedIn("#control-receipt-picture", at(2.6), at(4.2), { x: 0, y: 55 }, 1.35),
      );
    }
    if (sceneName === "networks") {
      animations.push(shownOnCut("#networks-caption", startSeconds));
      Object.keys(NETWORK_NAMES).forEach((_networkId, networkIndex) => {
        animations.push(poppedIn(`#net-${networkIndex}`, at(0.5 + networkIndex * 0.25)));
      });
      animations.push(poppedIn("#networks-sub", at(3.2)));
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
