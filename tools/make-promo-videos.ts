/**
 * Make Checkout Snitch's promo videos into `store/`, in the family's slower, plainer style: one
 * story, one mug and one company, for someone who has never heard of the problem.
 *
 * - `promo-trailer.mp4`: 30 seconds, 1920x1080, with music (`tools/promo-music.ts`, in A major),
 *   for the listing's YouTube video: you buy a mug, the shop's message slides into
 *   Facebook's box, Checkout Snitch cuts it before it gets there, the note on the order page says so, and the end card.
 * - `promo-video.mp4`: 15 seconds, 1280x720, with music, for X and LinkedIn: what shops tell
 *   Facebook, the cut, the end card. The note is left out: its words need nine seconds to read.
 * - `promo-short.mp4`: the same 15 seconds upright, 1080x1920, for Shorts, Reels and TikTok.
 *
 * The message's words are true of Meta's own tag (`src/readers/`): the items, the price and a
 * scrambled copy of the email, sent to facebook.com. The note is a picture of the real, built
 * extension (`tools/promo-shots.ts`). Every scene lasts at least `readingSeconds` of its words.
 * Run after `npm run build`:
 *
 *     node tools/make-promo-videos.ts [--stills <directory>]
 *
 * --stills saves stills of every step of every cut and encodes nothing, to check the framing.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { beatSeconds, type MusicPlan, promoMusicWav } from "./promo-music.ts";
import { NOTE_ZOOM, takeNoteShot } from "./promo-shots.ts";
import {
  cornerIconHtml,
  cornerIconShown,
  easings,
  endCardAnimations,
  endCardHtml,
  type FamilyBrand,
  type Filming,
  familyStageCss,
  film,
  pointerPath,
  pointerPresses,
  pointerSvg,
  readingSeconds,
  type StageAnimation,
  shownPlainly,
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

/** Checkout Snitch's raspberry and pink (`src/icons/icon.svg`). */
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
  detail: "Stops eight ad trackers at checkout.",
};

/** The scenes, in order; the 15-second cuts leave out the buying and the note. */
const SCENE_NAMES = ["buy", "tell", "stop", "note", "close"] as const;
type SceneName = (typeof SCENE_NAMES)[number];

/** The words on screen. The 15-second cuts have no shop yet, so they speak of many. */
const WORDS = {
  buy: "You buy a mug.",
  tell: "The shop tells Facebook what you bought.",
  tellAlone: "Many shops tell Facebook what you buy.",
  item: "Blue mug, $18",
  email: "Your email, scrambled",
  stop: "Checkout Snitch stops it.",
  receiver: "Facebook",
  result: "It never leaves your browser.",
  note: "And tells you it did.",
} as const;

/** The note's own words, its two buttons included, as the extension writes them. */
const NOTE_WORDS =
  "Checkout Snitch Stopped your browser telling 1 ad network about this order. Close See receipt";

/** A cut of the video: when each scene starts and ends, its stage, its size and its file. */
interface Cut {
  readonly fileName: string;
  readonly totalSeconds: number;
  readonly upright: boolean;
  readonly scale: number;
  /** Each scene's start and end, in seconds; a scene a cut leaves out is absent. */
  readonly sceneSeconds: Partial<Record<SceneName, readonly [number, number]>> &
    Record<"tell" | "stop" | "close", readonly [number, number]>;
}

const TRAILER_CUT: Cut = {
  fileName: "promo-trailer.mp4",
  totalSeconds: 30,
  upright: false,
  scale: 1.5,
  sceneSeconds: {
    buy: [0, 4.2],
    tell: [4.2, 10.8],
    stop: [10.8, 16],
    note: [16, 25],
    close: [25, 30],
  },
};

/** The 15-second cuts: what shops tell Facebook, the cut, the end card. */
const SHORT_SCENES = { tell: [0, 5.4], stop: [5.4, 10], close: [10, 15] } as const;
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

/** Whether a cut opens on the buying: the trailer, which also has time for the email and the note. */
function isWholeStory(cut: Cut): boolean {
  return cut.sceneSeconds.buy !== undefined;
}

/** When the blade starts, in seconds: once the caption naming Checkout Snitch has been read. */
function bladeSecondsOf(cut: Cut): number {
  return cut.sceneSeconds.stop[0] + (isWholeStory(cut) ? 1.8 : 1.4);
}

/** The words each scene asks a viewer to read. The message was read in the scene before the cut. */
function wordsOf(cut: Cut, sceneName: SceneName): string {
  const wholeStory = isWholeStory(cut);
  const words: Record<SceneName, string> = {
    buy: `${WORDS.buy} Blue mug $18 Buy`,
    tell: wholeStory
      ? `${WORDS.tell} ${WORDS.item} ${WORDS.email} ${WORDS.receiver}`
      : `${WORDS.tellAlone} ${WORDS.item} ${WORDS.receiver}`,
    stop: `${WORDS.stop} ${WORDS.result}`,
    note: `${WORDS.note} ${NOTE_WORDS}`,
    close: "",
  };
  return words[sceneName];
}

/** Fail a cut with a scene too short for its words. */
function requireReadingTime(cut: Cut): void {
  for (const sceneName of SCENE_NAMES) {
    const sceneTimes = cut.sceneSeconds[sceneName];
    if (sceneTimes === undefined || sceneName === "close") {
      continue;
    }
    const needed = readingSeconds(wordsOf(cut, sceneName).split(" ").length);
    const lasts = sceneTimes[1] - sceneTimes[0];
    if (lasts < needed - 0.001) {
      throw new Error(`${cut.fileName}: ${sceneName} lasts ${lasts} s and needs ${needed} s`);
    }
  }
}

/** The music: A major, its parts on the trailer's cuts; F-sharp minor before the blade. */
function musicPlanOf(cut: Cut): MusicPlan {
  const closeSeconds = cut.sceneSeconds.close[0];
  const subtractAt = bladeSecondsOf(cut);
  return {
    totalSeconds: cut.totalSeconds,
    problemSeconds: 0,
    fixSeconds: Math.ceil((subtractAt + 0.6) / beatSeconds) * beatSeconds,
    closeSeconds,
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

const notePicture = await takeNoteShot();

/** A box on the stage, in stage pixels. */
interface Box {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

/** Where things sit on a stage, wide or upright. */
interface Layout {
  readonly width: number;
  readonly height: number;
  readonly captionTop: number;
  /** The message to Facebook, which the blade cuts. */
  readonly message: Box;
  /** Facebook's box, which the message reaches in the "tell" scene and never in the "stop" one. */
  readonly receiver: Box;
  /** How far the message goes to land in Facebook's box, and how far it gets before the blade. */
  readonly landsAfter: { readonly x: number; readonly y: number };
  readonly cutAfter: { readonly x: number; readonly y: number };
}

const WIDE_LAYOUT: Layout = {
  ...stageSize,
  captionTop: 84,
  message: { left: 80, top: 280, width: 460, height: 310 },
  receiver: { left: 700, top: 190, width: 520, height: 430 },
  landsAfter: { x: 650, y: 0 },
  cutAfter: { x: 120, y: 0 },
};
const UPRIGHT_LAYOUT: Layout = {
  ...uprightStageSize,
  captionTop: 220,
  message: { left: 130, top: 430, width: 460, height: 250 },
  receiver: { left: 80, top: 770, width: 560, height: 370 },
  landsAfter: { x: 0, y: 430 },
  cutAfter: { x: 0, y: 60 },
};

/** The shop's card in the opening, and its button, which the pointer presses. */
const SHOP_CARD: Box = { left: 390, top: 190, width: 500, height: 460 };
const BUY_BUTTON: Box = { left: 40, top: 356, width: 420, height: 72 };

/** How large the trailer shows the note, against its size on the page, and where. */
const NOTE_SCALE = 3;
const NOTE_TOP = 230;

/** The middle of the note's "See receipt" button, in CSS pixels from its right and bottom edges. */
const NOTE_BUTTON_MIDDLE = { right: 65, bottom: 28 } as const;

/** The note's box on the stage. */
function noteBox(): Box {
  const size = cssSizeOf(notePicture);
  const width = (size.width / NOTE_ZOOM) * NOTE_SCALE;
  const height = (size.height / NOTE_ZOOM) * NOTE_SCALE;
  return { left: (stageSize.width - width) / 2, top: NOTE_TOP, width, height };
}

/** A box as inline CSS. */
function styleOf(box: Box): string {
  return `left:${box.left}px;top:${box.top}px;width:${box.width}px;height:${box.height}px`;
}

/** A plain blue mug, drawn at a width. */
function mugSvg(width: number): string {
  return `<svg viewBox="0 0 120 100" width="${width}" height="${(width * 100) / 120}" style="flex:none" aria-hidden="true">
    <path d="M80 34h12a16 16 0 0 1 0 36H80" fill="none" stroke="#55779f" stroke-width="10"/>
    <path d="M18 14h66v62a14 14 0 0 1-14 14H32a14 14 0 0 1-14-14z" fill="#6f8fb3"/>
    <ellipse cx="51" cy="14" rx="33" ry="7" fill="#55779f"/></svg>`;
}

/**
 * The message, on its way, and Facebook's box: the mug and its price, and in the trailer the email.
 * The message sits in a full-stage layer that travels, so the blade can still cut the message.
 */
function messageHtml(sceneName: "tell" | "stop", layout: Layout, wholeStory: boolean): string {
  const emailHtml = wholeStory ? `<div id="${sceneName}-email">${WORDS.email}</div>` : "";
  return `<div class="at receiver" style="${styleOf(layout.receiver)}">${WORDS.receiver}</div>
    <div class="at" id="${sceneName}-travel" style="inset:0">
      <div class="at message" id="${sceneName}-message" style="${styleOf(layout.message)}">${mugSvg(150)}
        <div style="margin-top:14px">${WORDS.item}</div>${emailHtml}</div></div>`;
}

/** The stage for a cut: every scene, the corner icon. */
function stageHtmlOf(cut: Cut, layout: Layout): string {
  const wholeStory = isWholeStory(cut);
  const caption = (text: string): string =>
    `<div class="at centered caption" style="top:${layout.captionTop}px">${text.replace(BRAND.name, BRAND.name.replace(" ", "&nbsp;"))}</div>`;
  const note = noteBox();
  const cutBox: Box = {
    ...layout.message,
    left: layout.message.left + layout.cutAfter.x,
    top: layout.message.top + layout.cutAfter.y,
  };
  const pointer = (id: string): string =>
    `<div class="at pointer" id="${id}-pointer"><div id="${id}-press">${pointerSvg}</div></div>`;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><style>
  ${familyFontFaceCss(REPOSITORY_ROOT)}
  ${familyStageCss(layout.width, layout.height)}
  .message { display: flex; flex-direction: column; align-items: center; justify-content: center; background: #fff; border: 2px solid #e4ded1; border-radius: 24px; font-size: 38px; font-weight: 700; line-height: 1.4; letter-spacing: -0.01em; }
  .receiver { border: 4px dashed #a9adb8; border-radius: 28px; padding-top: 18px; text-align: center; font-size: 42px; font-weight: 800; }
  .shop { background: #fff; border-radius: 24px; box-shadow: 0 24px 60px rgba(40, 36, 28, .2); text-align: center; padding-top: 36px; font-size: 42px; font-weight: 700; }
  .buy { background: #3d5a3a; color: #fff; border-radius: 14px; font-size: 34px; line-height: 72px; }
  .result { font-size: 50px; font-weight: 800; letter-spacing: -0.02em; color: ${ACCENT_COLOR}; display: flex; align-items: center; text-align: center; text-wrap: balance; opacity: 0; }
  .pointer { left: 0; top: 0; opacity: 0; z-index: 10; }
  .pointer svg { display: block; width: 48px; height: 66px; filter: drop-shadow(0 3px 4px rgba(0, 0, 0, .35)); }
</style></head><body>
  ${cornerIconHtml(BRAND)}

  ${
    wholeStory
      ? `<div class="scene" id="buy">
    ${caption(WORDS.buy)}
    <div class="at shop" style="${styleOf(SHOP_CARD)}">${mugSvg(210)}
      <div style="margin-top:18px">Blue mug, $18</div>
      <div class="at buy" style="${styleOf(BUY_BUTTON)}">Buy</div>
      <div class="at buy" id="buy-done" style="${styleOf(BUY_BUTTON)};opacity:0">Bought</div></div>
    ${pointer("buy")}
  </div>
  <div class="scene" id="note">
    ${caption(WORDS.note)}
    <div class="at" id="note-card" style="${styleOf(note)};opacity:0;border-radius:${10 * NOTE_SCALE}px;overflow:hidden;box-shadow:0 24px 60px rgba(40, 36, 28, .2)"><img alt="" src="${dataAddressOf(notePicture, "image/png")}" style="display:block;width:${note.width}px"></div>
    ${pointer("note")}
  </div>`
      : ""
  }

  <div class="scene" id="tell">
    ${caption(wholeStory ? WORDS.tell : WORDS.tellAlone)}
    ${messageHtml("tell", layout, wholeStory)}
  </div>

  <div class="scene" id="stop">
    ${caption(WORDS.stop)}
    ${messageHtml("stop", layout, wholeStory)}
    ${subtractStrokeHtml("stop-stroke", BRAND, cutBox)}
    <div class="at result" id="stop-result" style="${styleOf({ ...layout.message, left: layout.message.left - 40, width: layout.message.width + 80 })}">${WORDS.result}</div>
  </div>

  ${endCardHtml(BRAND, cut.upright)}

  <div class="at" style="left:0;right:0;bottom:0;height:10px;background:${ACCENT_COLOR};z-index:20"></div>
</body></html>`;
}

/** Brings an element in at a time, from a small way off, and lets it rest. */
function settledIn(selector: string, atSeconds: number, fromTransform: string): StageAnimation {
  return {
    selector,
    keyframes: [
      { at: atSeconds, opacity: 0, transform: fromTransform, easing: easings.settle },
      { at: atSeconds + 0.5, opacity: 1, transform: "none" },
    ],
  };
}

/** Moves the message's layer towards Facebook's box and leaves it there. */
function travelled(
  selector: string,
  atSeconds: number,
  lastsSeconds: number,
  distance: { readonly x: number; readonly y: number },
): StageAnimation {
  return {
    selector,
    keyframes: [
      { at: atSeconds, transform: "translate(0px, 0px)", easing: easings.glide },
      { at: atSeconds + lastsSeconds, transform: `translate(${distance.x}px, ${distance.y}px)` },
    ],
  };
}

/** Every animation of a cut: one thing moves at a time, then rests. */
function animationsOf(cut: Cut, layout: Layout): StageAnimation[] {
  const { buy, tell, note, close } = cut.sceneSeconds;
  const bladeAt = bladeSecondsOf(cut);
  const animations: StageAnimation[] = [
    cornerIconShown(close[0]),
    travelled("#tell-travel", tell[0] + (buy === undefined ? 2.4 : 3.4), 1, layout.landsAfter),
    travelled("#stop-travel", bladeAt - 0.8, 0.7, layout.cutAfter),
    ...subtractAnimations("stop-stroke", bladeAt, ["#stop-message"]),
    settledIn("#stop-result", bladeAt + 0.8, "translateY(20px)"),
    ...endCardAnimations(close[0], BRAND.detail !== null),
  ];
  for (const sceneName of SCENE_NAMES) {
    const sceneTimes = cut.sceneSeconds[sceneName];
    if (sceneTimes !== undefined) {
      animations.push(shownPlainly(`#${sceneName}`, ...sceneTimes, cut.totalSeconds));
    }
  }
  if (buy === undefined) {
    // The 15-second cuts open here, so the message comes in; in the trailer it is there on the cut.
    animations.push(settledIn("#tell-message", 0.4, `translateX(-${layout.width / 2}px)`));
  } else {
    const button = {
      x: SHOP_CARD.left + BUY_BUTTON.left + BUY_BUTTON.width * 0.62,
      y: SHOP_CARD.top + BUY_BUTTON.top + BUY_BUTTON.height * 0.5,
    };
    animations.push(
      pointerPath("#buy-pointer", [
        { at: 0.6, x: 1060, y: 600, shown: true },
        { at: 1.8, ...button, shown: true },
        { at: buy[1], ...button, shown: true },
      ]),
      pointerPresses("#buy-press", [2.4]),
      shownPlainly("#buy-done", 2.5, cut.totalSeconds, cut.totalSeconds),
      settledIn("#tell-email", tell[0] + 1.6, "translateY(16px)"),
    );
  }
  if (note !== undefined) {
    const box = noteBox();
    const button = {
      x: box.left + box.width - NOTE_BUTTON_MIDDLE.right * NOTE_SCALE,
      y: box.top + box.height - NOTE_BUTTON_MIDDLE.bottom * NOTE_SCALE,
    };
    animations.push(
      settledIn("#note-card", note[0] + 0.5, "translateY(60px)"),
      pointerPath("#note-pointer", [
        { at: note[0] + 5, x: 1140, y: 730, shown: true },
        { at: note[0] + 6.4, ...button, shown: true },
        { at: note[1], ...button, shown: true },
      ]),
    );
  }
  return animations;
}

/** Save stills of a cut: each scene near its start, its middle and its end. */
async function saveStills(cut: Cut, filming: Filming, stillsFolder: string): Promise<void> {
  mkdirSync(stillsFolder, { recursive: true });
  const moments = SCENE_NAMES.flatMap((sceneName) => {
    const sceneTimes = cut.sceneSeconds[sceneName];
    if (sceneTimes === undefined) {
      return [];
    }
    const [startSeconds, endSeconds] = sceneTimes;
    return [0.1, 0.5, 0.97].map((share) => ({
      name: `${sceneName}-${share}`,
      seconds: startSeconds + (endSeconds - startSeconds) * share,
    }));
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
  requireReadingTime(cut);
  const layout = cut.upright ? UPRIGHT_LAYOUT : WIDE_LAYOUT;
  const filming: Filming = {
    stageHtml: stageHtmlOf(cut, layout),
    animations: animationsOf(cut, layout),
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
