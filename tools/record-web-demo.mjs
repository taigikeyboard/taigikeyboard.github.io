// Records the website's desktop demo videos from the live web keyboard.
//
//   node tools/record-web-demo.mjs [scene...]
//
// Playwright comes from the TaigiKeyboard checkout's web package (set
// PLAYWRIGHT_FROM to another package.json that depends on @playwright/test).
// Set BROWSER_CHANNEL=chrome to record with the installed Chrome instead of
// Playwright's own Chromium.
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

// The three candidate display modes type one passage, shown side by side on the
// page, so their crop is narrower and all three share it.
// 自在: 人生所追求的就是幸福自在的生活。
const MODE_PASSAGE = {
  title: "自在",
  area: { x: 280, y: 40, width: 460, height: 450 },
  lines: [["jinsing", "soo", "tuikiu", "e", "tosi"], ["hinghok", "tsutsai", "e", "singuah"]],
};

/**
 * Each scene types one whole example sentence (例句) from the Ministry of
 * Education's 臺灣台語常用詞辭典 (sutian.moe.edu.tw), under the headword it
 * illustrates; pick upbeat ones of about this length.
 *
 * Each scene: stored settings, a title, lines of words, the paragraphs they must
 * produce, an optional word after which the candidate window unfolds
 * (PageDown) and stays open a moment before the commit, and an optional crop
 * other than TYPING_AREA. `picks` maps a word to the key of the candidate to
 * commit when it isn't the first; a lone " ", "," or "." types as is. Every
 * scene is recorded in dark mode. A word (one or two
 * syllables in every scene, so all videos type at the same pace) is typed key by
 * key and committed with Enter (the first candidate); a ranking change on the
 * live page fails the recording instead of filming the wrong Hanji.
 */
const SCENES = {
  tl: {
    // The Hanji and the romanization are both listed, so tī comes before 佇.
    settings: { inputMode: "tl", hanLoMixedEnabled: true },
    // 會合: 我約伊今仔日中晝佇公園會合，做伙去看櫻花。
    title: "會合",
    lines: [
      [
        "gua2", "iok", "i", "kinajit", "tiongtau", "ti7", "konghng", "huehap", ",",
        "tsohue", "khi3", "khuann", "inghue", ".",
      ],
    ],
    picks: { ti7: "w" },
    expected: ["我約伊今仔日中晝佇公園會合，做伙去看櫻花。"],
  },
  poj: {
    settings: { inputMode: "poj" },
    // 清彩: 天氣清彩，兩人相招去行春。
    title: "清彩",
    lines: [["thinnkhi", "chhengchhai"], ["nng", "lang", "siochio", "khi", "kiannchhun"]],
    expected: ["天氣清彩", "兩人相招去行春"],
  },
  tps: {
    settings: { inputMode: "tps", tpsKeyboardShown: true },
    // 奮鬥: 若是肯奮鬥，一定會出頭。
    title: "奮鬥",
    // Tall enough for the mini keyboard at the bottom of the page.
    area: { ...TYPING_AREA, height: 660 },
    // trace: tps_layout.rs s→ㄋ 8→ㄚ v→ㄒ u→ㄧ d→ㄎ ?→ㄥ c→ㄏ j→ㄨ p→ㄣ 2→ㄉ
    // l→ㄠ g→ㆵ o→ㆤ h→ㄘ w→ㄊ; tones 4→ˋ (2nd) 3→˪ (3rd) 5→˫ (7th) 6→ˊ (5th).
    // A syllable without a tone mark at the end of a word stays as glyphs, and
    // Shift+letter keys don't reach the page, so the sentence needs neither.
    // Checked against the live page.
    lines: [["s85vu5", "du?4", "cjp32l3"], ["ug2u?5", "o5", "hjgwl6"]],
    expected: ["若是肯奮鬥", "一定會出頭"],
  },
  look: {
    // Colour and candidate display only; font and size stay the defaults.
    settings: {
      candidateLayout: "expandable",
      candidateDisplayMode: "combined",
    },
    unfold: "tsiah",
    // 食好料: 禮拜時仔，朋友相招出去食好料。
    title: "食好料",
    lines: [["lepai", "si5a2"], ["pingiu", "siotsio", "tshutkhi", "tsiah", "holiau7"]],
    expected: ["禮拜時仔", "朋友相招出去食好料"],
  },
  pairing: {
    ...MODE_PASSAGE,
    settings: { candidateDisplayMode: "sideBySide" },
    expected: ["人生所追求的就是", "幸福自在的生活"],
  },
  mixed: {
    ...MODE_PASSAGE,
    settings: { candidateDisplayMode: "combined", autoSpaceEnabled: true },
    lines: [
      ["jinsing", "soo", "tuikiu", " ", "e", "tosi"],
      ["hinghok", "tsutsai", " ", "e", "singuah"],
    ],
    picks: { e: "w" },
    expected: ["人生所追求 ê 就是", "幸福自在 ê 生活"],
  },
  roman: {
    ...MODE_PASSAGE,
    settings: { candidateDisplayMode: "romanOnly", autoSpaceEnabled: true },
    expected: ["jîn-sing sóo tui-kiû ê tō sī", "hīng-hok tsū-tsāi ê sing-ua̍h"],
  },
};

const pause = (ms) => new Promise((done) => setTimeout(done, ms));

async function record(browser, name, scene) {
  const context = await browser.newContext({
    viewport: VIEWPORT,
    colorScheme: "dark",
    recordVideo: {
      dir: OUT,
      size: { width: VIEWPORT.width * SCALE, height: VIEWPORT.height * SCALE },
    },
  });
  await context.addInitScript((values) => {
    localStorage.setItem("taigi.settings", JSON.stringify({ values }));
    localStorage.setItem("taigi.sidebar", "closed");
  }, { candidateAppearanceMode: "dark", ...scene.settings });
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
      if (/^[ ,.]$/.test(word)) {
        await editor.pressSequentially(word);
        continue;
      }
      await editor.pressSequentially(word, { delay: 140 });
      await pause(700);
      if (word === scene.unfold) {
        await editor.press("PageDown");
        await pause(2000);
      }
      await editor.press(scene.picks?.[word] ?? "Enter");
      await pause(350);
    }
  }
  await pause(1500);
  const typed = await editor.evaluate((element) =>
    element.taigiEditor
      .markdown()
      .split(/\n+/)
      .map((line) => line.trim())
      .filter(Boolean),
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
  channel: process.env.BROWSER_CHANNEL,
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
