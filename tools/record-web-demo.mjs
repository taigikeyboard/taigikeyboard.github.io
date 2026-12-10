// Records the website's desktop demo videos from the live web keyboard.
//
//   node tools/record-web-demo.mjs [scene...]
//
// Playwright comes from the TaigiKeyboard checkout's web package (set
// PLAYWRIGHT_FROM to another package.json that depends on @playwright/test).
// Raw WebM recordings land in tools/.demo-raw/<scene>.webm (git-ignored), then
// tools/encode-demo.sh turns each into the published assets/demo/ files,
// trimmed to start where the typing starts.

import { execFileSync } from "node:child_process";
import { mkdir, rename } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const playwrightFrom =
  process.env.PLAYWRIGHT_FROM ??
  resolve(root, "../taigikeyboard/web/package.json");
const { chromium } = createRequire(playwrightFrom)("@playwright/test");

const URL = process.env.DEMO_URL ?? "https://taigikeyboard.tw/web/";
const OUT = join(root, "tools/.demo-raw");
// The page lays out at 1280x720 CSS pixels and is drawn at 2x (the recorder
// ignores the context's deviceScaleFactor, so Chromium is launched with it),
// then the video is cropped to the text and candidate window so they stay
// legible on a phone.
const VIEWPORT = { width: 1280, height: 720 };
const SCALE = 2;
const TYPING_AREA = { x: 280, y: 40, width: 720, height: 405 };

/**
 * Each scene types a passage from an article in the taigi_typing practice site
 * (github.com/taigikeyboard/taigi_typing, articles.js), under that article's
 * title; pick upbeat or neutral ones.
 *
 * Each scene: stored settings, a title, lines of words, the paragraphs they must
 * produce, an optional word after which the candidate window unfolds
 * (PageDown) and stays open a moment before the commit, and an optional crop
 * other than TYPING_AREA. A word (one or two
 * syllables in every scene, so all videos type at the same pace) is typed key by
 * key and committed with Enter (the first candidate); a ranking change on the
 * live page fails the recording instead of filming the wrong Hanji.
 */
const SCENES = {
  poj: {
    settings: { inputMode: "poj", candidateAppearanceMode: "dark" },
    dark: true,
    // 心窗開開: 只要心窗開開，四界攏是驚喜，攏是幸福。
    title: "心窗開開",
    lines: [["sikoe", "long", "si", "kiannhi"], ["long", "si", "henghok"]],
    expected: ["四界攏是驚喜", "攏是幸福"],
  },
  tps: {
    settings: { inputMode: "tps", tpsKeyboardShown: true },
    // 大自然食甲飽: 享受秋凊的涼風，走揣樹林的祕密。
    title: "大自然食甲飽",
    // Tall enough for the mini keyboard at the bottom of the page.
    area: { ...TYPING_AREA, height: 660 },
    // trace: tps_layout.rs c→ㄏ u→ㄧ ;→ㄤ v→ㄒ j→ㄨ h→ㄘ p→ㄣ y→ㄗ l→ㄠ
    // o→ㆤ s→ㄋ 8→ㄚ 1→ㄅ !→ㆠ g→ㆵ; tones 4→ˋ (2nd) 3→˪ (3rd) 5→˫ (7th)
    // 6→ˊ (5th) 7→˙ (8th). A syllable without a tone mark at the end of a
    // word stays as glyphs (涼風 does), and Shift+letter keys don't reach the
    // page, so the passage skips both. Checked against the live page.
    lines: [["cu;4vuj5", "hujhup3"], ["yl4hjo5", "huj5s86", "o6", "1u3!ug7"]],
    expected: ["享受秋凊", "走揣樹林的祕密"],
  },
  look: {
    // Colour and candidate display only; font and size stay the defaults.
    settings: {
      candidateAppearanceMode: "dark",
      candidateLayout: "expandable",
      candidateDisplayMode: "combined",
    },
    dark: true,
    unfold: "si",
    // 阿媽兜的好食物 - 甜粿: 過年時仔，挨米的機器真無閒。
    title: "阿媽兜的好食物 - 甜粿",
    lines: [["kueni", "si", "a"], ["ebi", "e", "kikhi", "tsin", "boing"]],
    expected: ["過年時仔", "挨米的機器真無閒"],
  },
};

const pause = (ms) => new Promise((done) => setTimeout(done, ms));

async function record(browser, name, scene) {
  const context = await browser.newContext({
    viewport: VIEWPORT,
    colorScheme: scene.dark ? "dark" : "light",
    recordVideo: {
      dir: OUT,
      size: { width: VIEWPORT.width * SCALE, height: VIEWPORT.height * SCALE },
    },
  });
  await context.addInitScript((values) => {
    localStorage.setItem("taigi.settings", JSON.stringify({ values }));
    localStorage.setItem("taigi.sidebar", "closed");
  }, scene.settings);
  const page = await context.newPage();
  // The video starts with the page, a moment before this: the trim lands just
  // before the typing, which the pause below absorbs.
  const recordingStart = Date.now();
  await page.goto(URL);
  const editor = page.locator("#text");
  await editor.waitFor();
  await page
    .locator('#message[data-state="ready"]')
    .waitFor({ state: "attached", timeout: 60_000 });
  await editor.evaluate((element) => element.taigiEditor.setMarkdown(""));
  await editor.focus();
  await page.locator("#title").fill(scene.title);
  await editor.focus();
  const typingStart = (Date.now() - recordingStart) / 1000;
  await pause(800);
  for (const [index, line] of scene.lines.entries()) {
    if (index > 0) {
      await editor.press("Enter");
    }
    for (const word of line) {
      await editor.pressSequentially(word, { delay: 140 });
      await pause(700);
      if (word === scene.unfold) {
        await editor.press("PageDown");
        await pause(2000);
      }
      await editor.press("Enter");
      await pause(350);
    }
  }
  await pause(1500);
  const typed = await editor.evaluate((element) =>
    element.taigiEditor.markdown().split(/\n+/).filter(Boolean),
  );
  if (typed.join("\n") !== scene.expected.join("\n")) {
    throw new Error(
      `Scene ${name} typed ${JSON.stringify(typed)}, expected ${JSON.stringify(scene.expected)}: update its words.`,
    );
  }
  const video = page.video();
  await context.close();
  const raw = join(OUT, `${name}.webm`);
  await rename(await video.path(), raw);
  const { area = TYPING_AREA } = scene;
  const crop = [area.width, area.height, area.x, area.y]
    .map((pixels) => pixels * SCALE)
    .join(":");
  execFileSync(
    join(root, "tools/encode-demo.sh"),
    [raw, `web-${name}`, typingStart.toFixed(2), area.width * SCALE, crop],
    { stdio: "inherit" },
  );
}

const requested = process.argv.slice(2);
const names = requested.length ? requested : Object.keys(SCENES);
const unknown = names.filter((name) => !(name in SCENES));
if (unknown.length) {
  console.error(
    `Unknown scene: ${unknown.join(", ")}. Scenes: ${Object.keys(SCENES).join(", ")}.`,
  );
  process.exit(1);
}
await mkdir(OUT, { recursive: true });
const browser = await chromium.launch({
  args: [`--force-device-scale-factor=${SCALE}`],
});
try {
  for (const name of names) {
    await record(browser, name, SCENES[name]);
    console.log(`recorded ${name}`);
  }
} finally {
  await browser.close();
}
