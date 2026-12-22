import { describe, expect, it } from "vitest";
import {
  endCardAnimations,
  entranceNearMisses,
  formatProblems,
  poppedIn,
  readingSeconds,
  type StageAnimation,
  sceneShown,
  shownPlainly,
  subtractAnimations,
} from "../tools/promo-stage.ts";

/** A 15-second cut with a moving hook, an early blade and the end card for the last five seconds. */
function cutWith(changes: { bladeSeconds?: number; closeSeconds?: number; hookSeconds?: number }) {
  const { bladeSeconds = 4, closeSeconds = 10, hookSeconds = 0.5 } = changes;
  const animations: StageAnimation[] = [
    sceneShown("#hook", 0, 3.5, 15),
    poppedIn("#problem", hookSeconds),
    poppedIn("#problem-more", hookSeconds + 1.5),
    sceneShown("#fix", 3.5, closeSeconds, 15),
    ...subtractAnimations("stroke", bladeSeconds, ["#old"]),
    poppedIn("#new", 6),
    poppedIn("#new-line", 8),
    sceneShown("#close", closeSeconds, 15, 15),
    ...endCardAnimations(closeSeconds, true),
  ];
  return { animations, totalSeconds: 15, framesPerSecond: 30 };
}

describe("the family's video format", () => {
  it("accepts a cut that keeps every beat", () => {
    expect(formatProblems(cutWith({}))).toEqual([]);
  });
  it("refuses a length the family does not use", () => {
    expect(formatProblems({ ...cutWith({}), totalSeconds: 40 })).toEqual([
      "it is 40 s long, not 30 or 15",
    ]);
  });
  it("refuses a late blade, a still hook and a late end card", () => {
    expect(formatProblems(cutWith({ bladeSeconds: 7.5 }))[0]).toContain("subtract blade");
    expect(formatProblems(cutWith({ hookSeconds: 1.5 })).join()).toContain("hook");
    expect(formatProblems(cutWith({ closeSeconds: 11 })).join()).toContain("end card starts at 11");
  });
  it("refuses a picture that stands still", () => {
    const cut = cutWith({});
    const animations = cut.animations.filter(({ selector }) => !selector.startsWith("#new"));
    expect(formatProblems({ ...cut, animations }).join()).toContain("stands still");
  });
  it("lets a line rest while it is read", () => {
    const cut = cutWith({});
    const animations = cut.animations.filter(({ selector }) => selector !== "#new-line");
    expect(formatProblems({ ...cut, animations })).toEqual([]);
    expect(readingSeconds(10)).toBe(5);
  });
  it("cuts a line in and out with nothing else moving", () => {
    expect(shownPlainly("#line", 0, 4, 15).keyframes.map(({ opacity }) => opacity)).toEqual([
      1, 1, 0,
    ]);
    expect(shownPlainly("#line", 4, 15, 15).keyframes.map(({ opacity }) => opacity)).toEqual([
      0, 1,
    ]);
  });
  it("brings the end card in cleanly, all of it within two seconds", () => {
    const endCard = endCardAnimations(10, true);
    expect(entranceNearMisses(endCard, 30)).toEqual([]);
    const lastArrival = Math.max(
      ...endCard.flatMap(({ keyframes }) => keyframes.map(({ at }) => at)),
    );
    expect(lastArrival).toBeLessThanOrEqual(12);
  });
});
