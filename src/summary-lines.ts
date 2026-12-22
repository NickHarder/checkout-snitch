/**
 * The lines of one network's summary, as elements, shared by the popup's cards and the receipts
 * page.
 */
import type { NetworkSummary } from "./receipt.ts";

/** Return the class name that colours a summary's status: stopped, sent, or neither. */
export function statusClassName(summary: NetworkSummary): string {
  return summary.isAllStopped ? "stopped" : summary.statusLabel === "Sent" ? "sent" : "";
}

/** Build one line. */
function lineElement(text: string, className: string): HTMLSpanElement {
  const line = document.createElement("span");
  line.className = className;
  line.textContent = text;
  return line;
}

/** Build the lines of one part of a summary: its headline, then the details. */
function partElements(lines: readonly string[]): HTMLSpanElement[] {
  return lines.map((text, lineIndex) =>
    lineElement(
      text,
      lineIndex === 0 ? "line headline" : text.startsWith("Your ") ? "line personal" : "line",
    ),
  );
}

/** Build a summary's lines; a partly stopped network says first what was stopped, then what was sent. */
export function summaryLineElements(summary: NetworkSummary): HTMLSpanElement[] {
  return summary.sentLines === undefined
    ? partElements(summary.lines)
    : [
        lineElement("Stopped", "line part"),
        ...partElements(summary.lines),
        lineElement(summary.isSentWhileBrowsing ? "Sent while you browsed" : "Sent", "line part"),
        ...partElements(summary.sentLines),
      ];
}
