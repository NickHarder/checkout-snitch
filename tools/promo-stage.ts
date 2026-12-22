/**
 * Films a promo video from one HTML page, its "stage" (1280x720 CSS pixels): every animation on
 * the stage is a Web Animation laid out in absolute seconds from the start, all paused, and each
 * frame sets them all to that moment and takes a JPEG of the page, which ffmpeg encodes with the
 * music, if any. So every run shows the same moment in each frame. The family's promo videos are
 * all made this way.
 */
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { chromium, type Page } from "playwright";

import {
  familyCallToAction,
  familyClosingLine,
  familyColors,
  familyEndorser,
  familyLine,
} from "./store-frames.ts";

/** The stage's size, in CSS pixels; a video is the stage at a scale. */
export const stageSize = { width: 1280, height: 720 } as const;

/** The upright stage, for 9:16 shorts (Shorts, Reels, TikTok): 1080x1920 at scale 1.5. */
export const uprightStageSize = { width: 720, height: 1280 } as const;

/** One keyframe: a time in seconds from the start, and the CSS properties at that time. */
export type StageKeyframe = { readonly at: number } & Readonly<Record<string, string | number>>;

/** An element of the stage (a CSS selector) and its keyframes, in time order. */
export interface StageAnimation {
  readonly selector: string;
  readonly keyframes: readonly StageKeyframe[];
}

/** What to film: the stage, its animations, its length, the output and its scale. */
export interface Filming {
  readonly stageHtml: string;
  readonly animations: readonly StageAnimation[];
  readonly totalSeconds: number;
  readonly framesPerSecond: number;
  /** Device pixels per stage pixel: 1.5 gives 1920x1080, 1 gives 1280x720. */
  readonly scale: number;
  readonly outputPath: string;
  /** A WAV file to put under the pictures, or none for a silent video. */
  readonly musicWav?: Buffer;
  /** The stage's size, if not the wide `stageSize`: `uprightStageSize` for a short. */
  readonly stage?: { readonly width: number; readonly height: number };
}

/** The easings the scenes use. */
export const easings = {
  settle: "cubic-bezier(.2,.8,.2,1)",
  overshoot: "cubic-bezier(.3,1.45,.5,1)",
  slam: "cubic-bezier(.55,0,.85,.35)",
  glide: "cubic-bezier(.45,0,.2,1)",
} as const;

/** Shows a scene from its cut to the next, settling from a slight zoom. */
export function sceneShown(
  selector: string,
  startSeconds: number,
  endSeconds: number,
  totalSeconds: number,
): StageAnimation {
  const opening: StageKeyframe[] =
    startSeconds > 0 ? [{ at: startSeconds - 0.001, opacity: 0, transform: "scale(1.04)" }] : [];
  const closing: StageKeyframe[] =
    endSeconds < totalSeconds
      ? [
          { at: endSeconds - 0.001, opacity: 1, transform: "scale(1)" },
          { at: endSeconds, opacity: 0, transform: "scale(1)" },
        ]
      : [];
  return {
    selector,
    keyframes: [
      ...opening,
      { at: startSeconds, opacity: 1, transform: "scale(1.04)", easing: easings.settle },
      { at: startSeconds + 0.4, opacity: 1, transform: "scale(1)" },
      ...closing,
    ],
  };
}

/** Shows a scene or a line from one time to another by plain cuts, with nothing else moving. */
export function shownPlainly(
  selector: string,
  startSeconds: number,
  endSeconds: number,
  totalSeconds: number,
): StageAnimation {
  return {
    selector,
    keyframes: [
      ...(startSeconds > 0 ? [{ at: startSeconds - 0.001, opacity: 0 }] : []),
      { at: startSeconds, opacity: 1 },
      ...(endSeconds < totalSeconds
        ? [
            { at: endSeconds - 0.001, opacity: 1 },
            { at: endSeconds, opacity: 0 },
          ]
        : []),
    ],
  };
}

/** Pops an element in at a time, from a transform to none. */
export function poppedIn(
  selector: string,
  atSeconds: number,
  fromTransform = "translateY(24px) scale(.96)",
): StageAnimation {
  return {
    selector,
    keyframes: [
      { at: atSeconds, opacity: 0, transform: fromTransform, easing: easings.overshoot },
      { at: atSeconds + 0.3, opacity: 1, transform: "none" },
    ],
  };
}

/** Slams an element down at a time, from large to its size. */
export function slammedIn(selector: string, atSeconds: number): StageAnimation {
  return {
    selector,
    keyframes: [
      { at: atSeconds, opacity: 0, transform: "scale(1.8)", easing: easings.slam },
      { at: atSeconds + 0.15, opacity: 1, transform: "scale(1)" },
    ],
  };
}

/**
 * Shows an element at once, on a frame: for what arrives with its scene's cut, so it is all there
 * on the cut's first frame with the rest of the scene, never fading in a moment behind it.
 */
export function shownOnCut(selector: string, atSeconds: number): StageAnimation {
  return {
    selector,
    keyframes: [
      { at: atSeconds - 0.001, opacity: 0 },
      { at: atSeconds, opacity: 1 },
    ],
  };
}

/** Shows an element from one time to another, with a short fade each way. */
export function shownBetween(
  selector: string,
  startSeconds: number,
  endSeconds: number,
  fadeSeconds = 0.15,
): StageAnimation {
  return {
    selector,
    keyframes: [
      { at: startSeconds, opacity: 0 },
      { at: startSeconds + fadeSeconds, opacity: 1 },
      { at: endSeconds - fadeSeconds, opacity: 1 },
      { at: endSeconds, opacity: 0 },
    ],
  };
}

/**
 * Moves the camera in on the part of a picture that matters, so product text can be read on a
 * phone with the sound off. Name a wrapper of the picture, not an element that another animation
 * moves, since each animation sets the whole transform.
 *
 * @param focus - The point that stays put, in percent of the element's width and height.
 * @param scale - How far to go in; 1.4 or more makes a popup's 13px text readable.
 */
export function cameraMovedIn(
  selector: string,
  startSeconds: number,
  endSeconds: number,
  focus: { readonly x: number; readonly y: number },
  scale: number,
): StageAnimation {
  const transformOrigin = `${focus.x}% ${focus.y}%`;
  return {
    selector,
    keyframes: [
      { at: startSeconds, transform: "scale(1)", transformOrigin, easing: easings.glide },
      { at: endSeconds, transform: `scale(${scale})`, transformOrigin },
    ],
  };
}

/** The pointer, drawn as a vector so it is sharp at any scale. */
export const pointerSvg = `<svg viewBox="0 0 20 28" width="30" height="42" xmlns="http://www.w3.org/2000/svg">
  <path d="M2 2v21l5.5-5.2 3.6 8.2 3.6-1.6-3.6-8.1H18Z" fill="#fff" stroke="#111" stroke-width="1.6" stroke-linejoin="round"/>
</svg>`;

/** A pointer's stop: where its tip is, from a time, and whether it is shown. */
export interface PointerStop {
  readonly at: number;
  readonly x: number;
  readonly y: number;
  readonly shown: boolean;
}

/** Moves the pointer (an element whose top left is its tip) through its stops. */
export function pointerPath(selector: string, stops: readonly PointerStop[]): StageAnimation {
  return {
    selector,
    keyframes: stops.map((stop) => ({
      at: stop.at,
      opacity: stop.shown ? 1 : 0,
      transform: `translate(${stop.x}px, ${stop.y}px)`,
      easing: easings.glide,
    })),
  };
}

/** Presses the pointer (shrinks and restores it) at each time. */
export function pointerPresses(selector: string, pressSeconds: readonly number[]): StageAnimation {
  return {
    selector,
    keyframes: pressSeconds.flatMap((atSeconds) => [
      { at: atSeconds - 0.06, transform: "scale(1)" },
      { at: atSeconds, transform: "scale(.78)" },
      { at: atSeconds + 0.12, transform: "scale(1)" },
    ]),
  };
}

/**
 * The family's brand codes, the same in every trailer and short (the brand guide's "Promo
 * videos"): the icon in the top-left corner from the first frame, the subtract stroke that sweeps
 * the unwanted thing away, and the end card. A viewer who has seen one of the family's videos
 * should know the next one by these before reading a word.
 */
export interface FamilyBrand {
  /** The extension's name. */
  readonly name: string;
  /** Its icon, as a data address. */
  readonly iconAddress: string;
  /** Its deep and bright accents. */
  readonly deepAccent: string;
  readonly brightAccent: string;
  /** Its tagline, the single-minded proposition in a few words. */
  readonly tagline: string;
  /** One more short line for the end card (where it works), or null. */
  readonly detail: string | null;
  /**
   * The closing line, only when the family's own ("Nothing leaves your browser.") is not exact:
   * an extension that makes any request of its own passes `familyClosingLineWithRequests`.
   */
  readonly closingLine?: string;
}

const FAMILY_LINE = familyLine;
const CALL_TO_ACTION = familyCallToAction;
const CLOSING_LINE = familyClosingLine;
const INK = familyColors.ink;
const MUTED = familyColors.muted;
const CREAM = familyColors.cream;

/** The icon in the top-left corner, over every scene but the end card. */
export function cornerIconHtml(brand: FamilyBrand): string {
  return `<img id="corner-icon" alt="" src="${brand.iconAddress}" style="position:absolute;left:18px;top:14px;
    width:64px;height:64px;z-index:30;opacity:0">`;
}

/** Shows the corner icon from the first frame until the end card. */
export function cornerIconShown(endSeconds: number): StageAnimation {
  return {
    selector: "#corner-icon",
    keyframes: [
      { at: 0, opacity: 1 },
      { at: endSeconds - 0.2, opacity: 1 },
      { at: endSeconds, opacity: 0 },
    ],
  };
}

/**
 * The subtract stroke: a thin blade of light in the bright accent, tilted 4 degrees, that slashes
 * left to right across a box on the stage. Put it inside the scene, over what it cuts.
 */
export function subtractStrokeHtml(
  id: string,
  brand: FamilyBrand,
  box: { left: number; top: number; width: number; height: number },
): string {
  const bladeHeight = Math.max(6, Math.round(box.height * 0.06));
  return `<div id="${id}" style="position:absolute;left:${box.left}px;top:${box.top}px;width:${box.width}px;
    height:${box.height}px;pointer-events:none;z-index:15;overflow:visible">
    <div id="${id}-bar" style="position:absolute;left:-8%;top:${(box.height - bladeHeight) / 2}px;width:116%;
      height:${bladeHeight}px;border-radius:${bladeHeight}px;background:linear-gradient(90deg,transparent,#fff 12%,${brand.brightAccent} 40%,#fff 92%,transparent);
      box-shadow:0 0 18px ${brand.brightAccent},0 0 42px ${brand.brightAccent};transform-origin:left center;transform:rotate(4deg) scaleX(0);opacity:0"></div>
  </div>`;
}

/**
 * How long the subtract takes, in seconds: the blade slashes across, what it cuts splits along the
 * cut and its halves fall away, and the new thing can fly in at the end.
 */
export const subtractSeconds = 0.6;

/** How long the blade takes to cross, in seconds. */
const BLADE_SECONDS = 0.24;

/** The selector of the lower half's copy that the stage makes for a cut element. */
export function lowerHalfOf(selector: string): string {
  return `${selector}-slice-b`;
}

/**
 * The subtract at a time: the blade slashes across, and each element it reaches is cut in two
 * along the blade's line, the two halves parting and falling away, one each side. The stage makes
 * each lower half from a copy of its element (`lowerHalfOf`), so an element to cut must be named
 * by its id.
 *
 * @param id - The stroke's id, as given to `subtractStrokeHtml`.
 * @param atSeconds - When the blade starts.
 * @param removedSelectors - What it cuts, by id, in the order the blade reaches it.
 */
export function subtractAnimations(
  id: string,
  atSeconds: number,
  removedSelectors: readonly string[],
): StageAnimation[] {
  const crossed = atSeconds + BLADE_SECONDS;
  const stroke: StageAnimation = {
    selector: `#${id}-bar`,
    keyframes: [
      {
        at: atSeconds,
        opacity: 1,
        transform: "rotate(4deg) scaleX(0) scaleY(1)",
        easing: "cubic-bezier(.7,0,.3,1)",
      },
      { at: crossed, opacity: 1, transform: "rotate(4deg) scaleX(1) scaleY(1)" },
      {
        at: crossed + 0.06,
        opacity: 1,
        transform: "rotate(4deg) scaleX(1) scaleY(1.6)",
        easing: "ease-in",
      },
      { at: crossed + 0.34, opacity: 0, transform: "rotate(4deg) scaleX(1) scaleY(0)" },
    ],
  };
  const whole = "polygon(0% 0%, 100% 0%, 100% 100%, 0% 100%)";
  const upperCut = "polygon(0% 0%, 100% 0%, 100% 57%, 0% 43%)";
  const lowerCut = "polygon(0% 43%, 100% 57%, 100% 100%, 0% 100%)";
  const halves = removedSelectors.flatMap((selector, index): StageAnimation[] => {
    const cutSeconds = atSeconds + (BLADE_SECONDS * (index + 1)) / (removedSelectors.length + 1);
    return [
      {
        selector,
        keyframes: [
          { at: cutSeconds - 0.001, opacity: 1, clipPath: whole, transform: "none" },
          { at: cutSeconds, opacity: 1, clipPath: upperCut, transform: "none", easing: "ease-out" },
          {
            at: cutSeconds + 0.14,
            opacity: 1,
            clipPath: upperCut,
            transform: "translate(-26px, -12px) rotate(-5deg)",
            easing: "cubic-bezier(.5,0,.9,.5)",
          },
          {
            at: cutSeconds + 0.7,
            opacity: 0,
            clipPath: upperCut,
            transform: "translate(-70px, 190px) rotate(-16deg)",
          },
        ],
      },
      {
        selector: lowerHalfOf(selector),
        keyframes: [
          { at: cutSeconds - 0.001, opacity: 0, clipPath: lowerCut, transform: "none" },
          { at: cutSeconds, opacity: 1, clipPath: lowerCut, transform: "none", easing: "ease-out" },
          {
            at: cutSeconds + 0.12,
            opacity: 1,
            clipPath: lowerCut,
            transform: "translate(24px, 10px) rotate(4deg)",
            easing: "cubic-bezier(.5,0,.9,.5)",
          },
          {
            at: cutSeconds + 0.6,
            opacity: 0,
            clipPath: lowerCut,
            transform: "translate(80px, 240px) rotate(18deg)",
          },
        ],
      },
    ];
  });
  return [stroke, ...halves];
}

/** The new thing flying onto the stage after a subtract: from above, a little large, to its place. */
export function flownIn(
  selector: string,
  atSeconds: number,
  fromTransform = "translate(40px, -160px) scale(1.18) rotate(-5deg)",
): StageAnimation {
  return {
    selector,
    keyframes: [
      {
        at: atSeconds,
        opacity: 0,
        transform: fromTransform,
        easing: "cubic-bezier(.25,1.35,.5,1)",
      },
      { at: atSeconds + 0.5, opacity: 1, transform: "none" },
    ],
  };
}

/**
 * The end card, the same layout in every video of the family: icon, name, tagline, the closing
 * line, an optional detail, the call to action and the endorser line. It sizes itself to the
 * stage, wide or upright.
 */
export function endCardHtml(brand: FamilyBrand, upright = false): string {
  const scale = upright ? 0.92 : 1;
  const size = (pixels: number): string => `${Math.round(pixels * scale)}px`;
  const detailHtml =
    brand.detail === null
      ? ""
      : `<div class="end-pop" id="end-detail" style="margin-top:${size(14)};font-size:${size(25)};font-weight:500;color:${MUTED}">${brand.detail}</div>`;
  return `<div class="scene" id="close" style="background:${CREAM};display:flex;flex-direction:column;
    align-items:center;justify-content:center;text-align:center;padding:0 48px">
    <img class="end-pop" id="end-icon" alt="" src="${brand.iconAddress}" style="width:${size(140)};height:${size(140)}">
    <div class="end-pop" id="end-name" style="font-size:${size(84)};font-weight:800;letter-spacing:-0.03em;line-height:1.05;color:${INK}">${brand.name}</div>
    <div class="end-pop" id="end-tagline" style="margin-top:${size(18)};font-size:${size(upright ? 44 : 40)};font-weight:700;letter-spacing:-0.01em;line-height:1.15;text-wrap:balance;color:${INK}">${brand.tagline}</div>
    <div class="end-pop" id="end-line" style="margin-top:${size(14)};font-size:${size(28)};font-weight:700;color:${brand.deepAccent}">${brand.closingLine ?? CLOSING_LINE}</div>
    ${detailHtml}
    <div class="end-pop" id="end-cta" style="margin-top:${size(30)}"><span style="display:inline-block;background:${brand.deepAccent};color:#fff;border-radius:999px;padding:${size(14)} ${size(34)};font-size:${size(28)};font-weight:700">${CALL_TO_ACTION}</span></div>
    <div class="end-pop" id="end-family" style="margin-top:${size(26)};font-size:${size(22)};font-weight:600;color:${MUTED}">${familyEndorser} \u00b7 ${FAMILY_LINE}</div>
  </div>`;
}

/**
 * The end card's elements arriving, one after another, from a time: all there within two seconds,
 * so the whole card can be read for the last three.
 */
export function endCardAnimations(startSeconds: number, hasDetail: boolean): StageAnimation[] {
  const order = ["#end-icon", "#end-name", "#end-tagline", "#end-line"];
  if (hasDetail) order.push("#end-detail");
  order.push("#end-cta", "#end-family");
  return order.map((selector, index) =>
    index === 1
      ? slammedIn(selector, startSeconds + 0.2)
      : poppedIn(selector, startSeconds + (index === 0 ? 0 : 0.2 + (index - 1) * 0.25)),
  );
}

/**
 * The CSS every family stage shares: scenes, the type of captions and the line under them, picture
 * frames, name pills and the end card's hidden start. Do not set these sizes again in a video script.
 */
export function familyStageCss(width: number, height: number): string {
  return `* { box-sizing: border-box; }
  body { margin: 0; width: ${width}px; height: ${height}px; overflow: hidden; background: ${CREAM};
    color: ${INK}; font-family: "Family Inter", sans-serif; }
  .scene { position: absolute; inset: 0; opacity: 0; overflow: hidden; background: ${CREAM}; }
  .at { position: absolute; }
  .centered { left: 0; right: 0; text-align: center; }
  .pop, .end-pop { opacity: 0; }
  .caption { font-size: ${width > height ? 60 : 56}px; font-weight: 800; letter-spacing: -0.025em; line-height: 1.08; padding: 0 40px; text-wrap: balance; }
  .sub { font-size: 30px; font-weight: 500; color: ${MUTED}; line-height: 1.35; padding: 0 40px; text-wrap: balance; }
  .window { border-radius: 14px; overflow: hidden; box-shadow: 0 24px 60px rgba(40, 36, 28, .22); }
  .place { display: inline-block; margin: 10px 12px; padding: 16px 28px; border-radius: 999px; background: #fff; font-size: 34px; font-weight: 700; box-shadow: 0 10px 30px rgba(40, 36, 28, .14); }`;
}

/**
 * The shortest gap, in frames, between two things arriving that reads as meant: closer than this
 * (but not on the same frame) they look like one arrival that missed, a frame or two out.
 */
const NEAR_MISS_FRAMES = 6;

/** A time in seconds on the film's frame grid, so every change lands on a whole frame. */
function onFrame(seconds: number, framesPerSecond: number): number {
  return Math.round(seconds * framesPerSecond) / framesPerSecond;
}

/** The animations with every keyframe moved to its nearest whole frame. */
function snappedToFrames(
  animations: readonly StageAnimation[],
  framesPerSecond: number,
): StageAnimation[] {
  return animations.map(({ selector, keyframes }) => ({
    selector,
    keyframes: keyframes.map((keyframe) => ({
      ...keyframe,
      at: onFrame(keyframe.at, framesPerSecond),
    })),
  }));
}

/**
 * The frame on which each element starts to appear: the last keyframe at opacity 0 before its
 * opacity first rises. A subtract's halves, the pointer and a countdown's ticks are left out:
 * they appear by design mid-move, or on a clock of their own.
 */
function entranceFrames(
  animations: readonly StageAnimation[],
  framesPerSecond: number,
): { selector: string; frame: number }[] {
  const entrances: { selector: string; frame: number }[] = [];
  for (const { selector, keyframes } of animations) {
    if (selector.endsWith("-slice-b") || /pointer|tick/.test(selector)) continue;
    const sortedKeyframes = [...keyframes].sort((first, second) => first.at - second.at);
    const firstShownIndex = sortedKeyframes.findIndex(
      (keyframe) => keyframe.opacity !== undefined && Number(keyframe.opacity) > 0,
    );
    const hiddenBefore = sortedKeyframes[firstShownIndex - 1];
    if (firstShownIndex <= 0 || hiddenBefore === undefined || Number(hiddenBefore.opacity) !== 0) {
      continue;
    }
    entrances.push({ selector, frame: Math.round(hiddenBefore.at * framesPerSecond) });
  }
  return entrances;
}

/**
 * Pairs of elements that start to appear one to five frames apart: two things meant to land
 * together that miss by a few milliseconds, which reads as a glitch. Things meant together go on
 * the same frame; a pop-in meant to follow comes at least `NEAR_MISS_FRAMES` later.
 */
export function entranceNearMisses(
  animations: readonly StageAnimation[],
  framesPerSecond: number,
): string[] {
  const entrances = entranceFrames(animations, framesPerSecond);
  const nearMisses: string[] = [];
  entrances.forEach((first, firstIndex) => {
    for (const second of entrances.slice(firstIndex + 1)) {
      const gapFrames = Math.abs(first.frame - second.frame);
      if (gapFrames > 0 && gapFrames < NEAR_MISS_FRAMES) {
        nearMisses.push(
          `${first.selector} (frame ${first.frame}) and ${second.selector} (frame ${second.frame})`,
        );
      }
    }
  });
  return nearMisses;
}

/**
 * The family's two video lengths and the beats each must keep, in seconds (the brand guide's
 * "Promo videos"). The trailer is the listing's; the 15-second cuts, wide and upright, share one.
 */
export const familyFormats = {
  trailer: { totalSeconds: 30, latestSubtractSeconds: 20, endCardSeconds: 5 },
  cut: { totalSeconds: 15, latestSubtractSeconds: 7, endCardSeconds: 5 },
} as const;

/** The hook must move by this time; a still opening frame reads as a slide. */
const HOOK_MOVES_BY_SECONDS = 1;

/** The longest the picture may stand still before the end card, in seconds: time to read and rest. */
const LONGEST_STILL_SECONDS = 4.5;

/**
 * How long some words need on screen for a first-time viewer who is also watching the picture:
 * a second to look, then a second for every two and a half words. Count the words in the picture
 * too, and hold the scene at least this long.
 */
export function readingSeconds(wordCount: number): number {
  return 1 + wordCount / 2.5;
}

/** The times, start and end in seconds, when something on the stage changes. */
function movingSpans(animations: readonly StageAnimation[]): [number, number][] {
  const spans: [number, number][] = [];
  for (const { selector, keyframes } of animations) {
    if (selector === "#corner-icon") continue;
    const sortedKeyframes = [...keyframes].sort((first, second) => first.at - second.at);
    sortedKeyframes.forEach((keyframe, index) => {
      const next = sortedKeyframes[index + 1];
      if (next === undefined) return;
      const changes = Object.keys(next).some(
        (property) =>
          property !== "at" && property !== "easing" && next[property] !== keyframe[property],
      );
      if (changes) spans.push([keyframe.at, next.at]);
    });
  }
  return spans.sort((first, second) => first[0] - second[0]);
}

/**
 * What a filming breaks of the family's format: its length, when the hook starts to move, when the
 * subtract blade comes, how long the picture stands still, and when the end card starts.
 */
export function formatProblems(
  filming: Pick<Filming, "animations" | "totalSeconds" | "framesPerSecond">,
): string[] {
  const { animations, totalSeconds } = filming;
  const format = Object.values(familyFormats).find(
    (candidate) => candidate.totalSeconds === totalSeconds,
  );
  if (format === undefined) return [`it is ${totalSeconds} s long, not 30 or 15`];
  const problems: string[] = [];
  const oneFrame = 1 / filming.framesPerSecond;
  const endCardStart = totalSeconds - format.endCardSeconds;
  const endCardShown = animations
    .find(({ selector }) => selector === "#close")
    ?.keyframes.find(({ opacity }) => Number(opacity) > 0)?.at;
  if (endCardShown === undefined || Math.abs(endCardShown - endCardStart) > oneFrame) {
    problems.push(`the end card starts at ${endCardShown ?? "no time"}, not ${endCardStart} s`);
  }
  const bladeStarts = animations
    .filter(({ selector }) => selector.endsWith("-bar"))
    .flatMap(({ keyframes }) => keyframes.map(({ at }) => at));
  const firstBlade = Math.min(...bladeStarts);
  if (firstBlade > format.latestSubtractSeconds) {
    problems.push(
      `the subtract blade comes at ${bladeStarts.length === 0 ? "no time" : `${firstBlade} s`}, after ${format.latestSubtractSeconds} s`,
    );
  }
  // The opening scene's own settle is on every video, so it does not count as the hook moving.
  const hookSpans = movingSpans(
    animations.filter(
      ({ keyframes }) =>
        !(
          keyframes[0]?.at === 0 &&
          "transform" in keyframes[0] &&
          keyframes[0].transform === "scale(1.04)"
        ),
    ),
  );
  if (!hookSpans.some(([start]) => start <= HOOK_MOVES_BY_SECONDS)) {
    problems.push(`nothing in the hook moves in the first ${HOOK_MOVES_BY_SECONDS} s`);
  }
  let stillSince = 0;
  for (const [start, end] of [...movingSpans(animations), [endCardStart, endCardStart] as const]) {
    if (start > endCardStart) break;
    if (start - stillSince > LONGEST_STILL_SECONDS + oneFrame) {
      problems.push(
        `the picture stands still from ${stillSince.toFixed(1)} to ${start.toFixed(1)} s`,
      );
    }
    stillSince = Math.max(stillSince, end);
  }
  return problems;
}

/** Fails a filming that breaks the family's format. */
function requireFamilyFormat(filming: Filming): void {
  const problems = formatProblems(filming);
  if (problems.length > 0) {
    throw new Error(
      `promo-stage: ${path.basename(filming.outputPath)} breaks the family format:\n  ${problems.join("\n  ")}`,
    );
  }
}

/** Fails a filming whose entrances miss each other by a few frames. */
function requireCleanEntrances(filming: Filming): void {
  const nearMisses = entranceNearMisses(filming.animations, filming.framesPerSecond);
  if (nearMisses.length > 0) {
    throw new Error(
      `promo-stage: ${path.basename(filming.outputPath)} has things arriving a few frames apart; put them on one frame or ${NEAR_MISS_FRAMES}+ frames apart:\n  ${nearMisses.join("\n  ")}`,
    );
  }
}

/** Lays the animations on the stage page, paused, each over the whole length. */
function layAnimations(animations: readonly StageAnimation[], totalSeconds: number): void {
  // A subtract's lower halves: a copy of each cut element, laid exactly over it.
  for (const { selector } of animations) {
    if (!selector.endsWith("-slice-b") || document.querySelector(selector) !== null) continue;
    const original = document.querySelector(selector.slice(0, -"-slice-b".length));
    if (!(original instanceof HTMLElement)) continue;
    const parent = original.offsetParent;
    if (!(parent instanceof HTMLElement)) continue;
    const copy = original.cloneNode(true) as HTMLElement;
    for (const inner of copy.querySelectorAll("[id]")) inner.removeAttribute("id");
    copy.id = selector.slice(1);
    copy.style.position = "absolute";
    copy.style.margin = "0";
    copy.style.left = `${original.offsetLeft}px`;
    copy.style.top = `${original.offsetTop}px`;
    copy.style.width = `${original.offsetWidth}px`;
    copy.style.height = `${original.offsetHeight}px`;
    copy.style.opacity = "0";
    parent.appendChild(copy);
  }
  for (const { selector, keyframes } of animations) {
    const elements = document.querySelectorAll(selector);
    if (elements.length === 0) throw new Error(`promo-stage: no ${selector} on the stage`);
    const sortedKeyframes = [...keyframes].sort((first, second) => first.at - second.at);
    const webKeyframes: Record<string, string | number>[] = sortedKeyframes.map(
      ({ at, ...properties }) => ({
        ...properties,
        offset: Math.min(1, Math.max(0, at / totalSeconds)),
      }),
    );
    const firstKeyframe = webKeyframes[0];
    const lastKeyframe = webKeyframes.at(-1);
    if (firstKeyframe === undefined || lastKeyframe === undefined) continue;
    const held = [
      ...(Number(firstKeyframe.offset) > 0
        ? [{ ...firstKeyframe, offset: 0, easing: "linear" }]
        : []),
      ...webKeyframes,
      ...(Number(lastKeyframe.offset) < 1 ? [{ ...lastKeyframe, offset: 1 }] : []),
    ];
    for (const element of elements) {
      element.animate(held as Keyframe[], { duration: totalSeconds * 1000, fill: "both" });
    }
  }
  for (const animation of document.getAnimations()) animation.pause();
}

/** Loads the stage into a page, waits for its fonts, and lays its animations, paused. */
async function setUpStage(page: Page, filming: Filming): Promise<void> {
  await page.setContent(filming.stageHtml);
  await page.waitForLoadState("load");
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  await page.evaluate(
    ({ animations, totalSeconds, layAnimationsSource }) => {
      // The function is sent as its source, since a page cannot be handed a closure.
      const lay = new Function(`return (${layAnimationsSource})`)() as (
        animationsToLay: unknown,
        seconds: number,
      ) => void;
      lay(animations, totalSeconds);
    },
    {
      animations: snappedToFrames(filming.animations, filming.framesPerSecond),
      totalSeconds: filming.totalSeconds,
      layAnimationsSource: layAnimations.toString(),
    },
  );
}

/** Films the stage frame by frame and encodes the video, with its music if it has one. */
export async function film(filming: Filming): Promise<void> {
  requireFamilyFormat(filming);
  requireCleanEntrances(filming);
  const workDirectory = mkdtempSync(path.join(tmpdir(), "promo-stage-"));
  const musicPath = path.join(workDirectory, "music.wav");
  if (filming.musicWav !== undefined) writeFileSync(musicPath, filming.musicWav);
  const browser = await chromium.launch({ channel: "chromium" });
  try {
    const page = await browser.newPage({
      viewport: filming.stage ?? stageSize,
      deviceScaleFactor: filming.scale,
    });
    await setUpStage(page, filming);
    const audioArguments =
      filming.musicWav === undefined
        ? []
        : ["-i", musicPath, "-c:a", "aac", "-b:a", "192k", "-shortest"];
    const encoder = spawn(
      "ffmpeg",
      [
        "-y",
        "-loglevel",
        "error",
        "-f",
        "image2pipe",
        "-c:v",
        "mjpeg",
        "-framerate",
        String(filming.framesPerSecond),
        "-i",
        "-",
        ...audioArguments,
        "-c:v",
        "libx264",
        "-preset",
        "medium",
        "-crf",
        "18",
        "-pix_fmt",
        "yuv420p",
        "-movflags",
        "+faststart",
        filming.outputPath,
      ],
      { stdio: ["pipe", "inherit", "inherit"] },
    );
    const encoderFinished = new Promise<void>((resolve, reject) => {
      encoder.on("error", reject);
      encoder.on("close", (exitCode) =>
        exitCode === 0 ? resolve() : reject(new Error(`ffmpeg exited with ${exitCode}`)),
      );
    });
    const frameCount = Math.round(filming.totalSeconds * filming.framesPerSecond);
    for (let frameIndex = 0; frameIndex < frameCount; frameIndex += 1) {
      // The middle of each frame, so a change snapped to a frame's start is never caught half-way.
      const frameMilliseconds = ((frameIndex + 0.5) / filming.framesPerSecond) * 1000;
      await page.evaluate((milliseconds) => {
        for (const animation of document.getAnimations()) animation.currentTime = milliseconds;
      }, frameMilliseconds);
      const frame = await page.screenshot({ type: "jpeg", quality: 92 });
      if (!encoder.stdin.write(frame)) {
        await new Promise((resolve) => encoder.stdin.once("drain", resolve));
      }
    }
    encoder.stdin.end();
    await encoderFinished;
  } finally {
    await browser.close();
    rmSync(workDirectory, { recursive: true, force: true });
  }
}

/** Takes stills of the stage at some moments, as PNGs, to check a cut without encoding it. */
export async function stills(
  filming: Filming,
  momentsSeconds: readonly number[],
): Promise<Buffer[]> {
  requireFamilyFormat(filming);
  requireCleanEntrances(filming);
  const browser = await chromium.launch({ channel: "chromium" });
  try {
    const page = await browser.newPage({
      viewport: filming.stage ?? stageSize,
      deviceScaleFactor: 1,
    });
    await setUpStage(page, filming);
    const pictures: Buffer[] = [];
    for (const momentSeconds of momentsSeconds) {
      await page.evaluate((milliseconds) => {
        for (const animation of document.getAnimations()) animation.currentTime = milliseconds;
      }, momentSeconds * 1000);
      pictures.push(await page.screenshot());
    }
    return pictures;
  } finally {
    await browser.close();
  }
}
