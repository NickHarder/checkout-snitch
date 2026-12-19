/**
 * Draw the Chrome Web Store images into `store/images/` from the real, built extension, in the
 * family's shared frames (`tools/store-frames.ts`, the same file in every extension of the family)
 * and in the brand guide's order: (1) the effect, a made-up shop's order page with the popup open
 * and every network stopped; (2) the order page's corner without and with Checkout Snitch's note;
 * (3) the popup, close up; (4) control, past receipts with one order unfolded; (5) privacy, the
 * closing line over the welcome page. Then the 440x280 small promo tile and the 1400x560 marquee.
 *
 * Run after `npm run build`: `node tools/make-store-images.ts` (needs Playwright's Chromium).
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { chromium, type Page } from "playwright";

import { takeShots } from "./promo-shots.ts";
import {
  cardPicture,
  croppedPicture,
  type FamilyMember,
  familyClosingLine,
  familyColors,
  familyFontFaceCss,
  marqueeTilePage,
  marqueeTileSizeInPixels,
  pictureAreaHeightInPixels,
  screenshotPage,
  screenshotSizeInPixels,
  smallTilePage,
  smallTileSizeInPixels,
} from "./store-frames.ts";

/** The repository's root, one folder above this tool. */
const REPOSITORY_ROOT = join(import.meta.dirname, "..");

/** Where the images go. */
const STORE_IMAGES_FOLDER = join(REPOSITORY_ROOT, "store", "images");

/** Checkout Snitch's deep accent, as in `src/icons/icon.svg`. */
const ACCENT_COLOR = "#8e1f57";

/** A PNG as a data address. */
function dataAddressOf(png: Buffer): string {
  return `data:image/png;base64,${png.toString("base64")}`;
}

/** Draw one page of HTML at a size and return it as a PNG, once its pinned font has loaded. */
async function drawImage(
  page: Page,
  size: { width: number; height: number },
  pageHtml: string,
): Promise<Buffer> {
  await page.setViewportSize(size);
  await page.setContent(pageHtml);
  await page.evaluate(() => document.fonts.ready);
  return page.screenshot();
}

/** Write one image into `store/images/`. */
function writeStoreImage(fileName: string, image: Buffer): void {
  writeFileSync(join(STORE_IMAGES_FOLDER, fileName), image);
  console.log(`store/images/${fileName}`);
}

/**
 * The order page with the popup open over its top-right corner, as Chrome shows it. The popup is
 * cut below its last card, so it ends above the note in the page's lower corner.
 */
function pageWithPopupPicture(pagePng: Buffer, popupPng: Buffer, areaHeight: number): string {
  const popupScale = 0.9;
  const popupCrop = { x: 0, y: 0, width: 320, height: 470 };
  const pageWidth = 900;
  return `<div style="position:relative;width:${pageWidth + 150}px;height:${areaHeight}px">
    <div style="position:absolute;left:0;top:40px">${cardPicture(dataAddressOf(pagePng), pageWidth, areaHeight - 40)}</div>
    <div style="position:absolute;right:0;top:0">${croppedPicture(dataAddressOf(popupPng), 320, popupCrop, popupScale)}</div>
  </div>`;
}

/** The top of the popup, stopping off and on, side by side and enlarged, so Sent and Stopped read at half size. */
function stoppingOffOnPicture(member: FamilyMember, offPng: Buffer, onPng: Buffer): string {
  const crop = { x: 0, y: 0, width: 320, height: 272 };
  const label = (text: string, background: string): string =>
    `<span style="display:inline-block;margin:0 0 12px;padding:6px 14px;border-radius:8px;
      background:${background};color:#fff;font-size:18px;font-weight:700">${text}</span>`;
  return `<div style="display:flex;gap:40px;align-items:flex-start">
    <div>${label("Stopping off", familyColors.muted)}${croppedPicture(dataAddressOf(offPng), 320, crop, 1.6)}</div>
    <div>${label("Stopping on", member.deepAccent)}${croppedPicture(dataAddressOf(onPng), 320, crop, 1.6)}</div>
  </div>`;
}

/**
 * The popup's four network cards, enlarged in two columns, so every line reads at half size:
 * the cards' top and bottom halves of the popup, side by side, with the popup's header above.
 */
function popupCardsPicture(popupPng: Buffer): string {
  const columnScale = 1.55;
  const firstColumn = { x: 0, y: 128, width: 320, height: 286 };
  const secondColumn = { x: 0, y: 404, width: 320, height: 286 };
  return `<div style="display:flex;gap:28px;align-items:flex-start">
    ${croppedPicture(dataAddressOf(popupPng), 320, firstColumn, columnScale)}
    ${croppedPicture(dataAddressOf(popupPng), 320, secondColumn, columnScale)}
  </div>`;
}

/** Draw every store image. */
async function main(): Promise<void> {
  mkdirSync(STORE_IMAGES_FOLDER, { recursive: true });
  const shots = await takeShots();
  const browser = await chromium.launch();
  const page = await browser.newPage({ deviceScaleFactor: 1 });
  const iconSvg = readFileSync(join(REPOSITORY_ROOT, "src/icons/icon.svg"), "utf8");
  const checkoutSnitch: FamilyMember = {
    name: "Checkout Snitch",
    deepAccent: ACCENT_COLOR,
    iconDataUrl: `data:image/svg+xml;base64,${Buffer.from(iconSvg).toString("base64")}`,
  };
  const fontFaceCss = familyFontFaceCss(REPOSITORY_ROOT);
  const screenshot = (
    headline: string,
    subline: string | null,
    pictureHtml: string,
  ): Promise<Buffer> =>
    drawImage(
      page,
      screenshotSizeInPixels,
      screenshotPage(fontFaceCss, headline, subline, pictureHtml),
    );
  const areaHeight = pictureAreaHeightInPixels.withSubline;
  try {
    writeStoreImage(
      "screenshot-1-effect.png",
      await screenshot(
        "See what your order tells advertisers.",
        "Then Checkout Snitch stops your browser sending it.",
        pageWithPopupPicture(shots.orderPageWithNote, shots.popupStopped, areaHeight),
      ),
    );
    writeStoreImage(
      "screenshot-2-before-after.png",
      await screenshot(
        "Stop the purchase before it leaves.",
        "The same order, with stopping off and on.",
        stoppingOffOnPicture(checkoutSnitch, shots.popupSent, shots.popupStopped),
      ),
    );
    writeStoreImage(
      "screenshot-3-popup.png",
      await screenshot(
        "Read the receipt, network by network.",
        "The total, the items, the order number and your scrambled email.",
        popupCardsPicture(shots.popupStopped),
      ),
    );
    writeStoreImage(
      "screenshot-4-control.png",
      await screenshot(
        "Keep a receipt of every order.",
        "Thirty days in your browser. Forget them in one click.",
        cardPicture(dataAddressOf(shots.pastReceipts), 1000, areaHeight),
      ),
    );
    writeStoreImage(
      "screenshot-5-privacy.png",
      await screenshot(
        familyClosingLine,
        "No account, no server. Receipts stay in your browser.",
        cardPicture(dataAddressOf(shots.welcome), 1000, areaHeight),
      ),
    );
    writeStoreImage(
      "promo-tile-440x280.png",
      await drawImage(
        page,
        smallTileSizeInPixels,
        // The name on two lines, broken by hand, so the tile's row is only as wide as its longer word.
        smallTilePage(fontFaceCss, { ...checkoutSnitch, name: "Checkout<br>Snitch" }).replace(
          "letter-spacing:-1px}",
          "letter-spacing:-1px;line-height:1.05}",
        ),
      ),
    );
    writeStoreImage(
      "marquee-tile-1400x560.png",
      await drawImage(
        page,
        marqueeTileSizeInPixels,
        marqueeTilePage(
          fontFaceCss,
          checkoutSnitch,
          croppedPicture(
            dataAddressOf(shots.popupStopped),
            320,
            { x: 0, y: 128, width: 320, height: 160 },
            2.2,
          ),
        ),
      ),
    );
  } finally {
    await browser.close();
  }
}

await main();
