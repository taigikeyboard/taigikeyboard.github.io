# Demo videos — 2026-12-10

- User approved (auto mode): hero = mozkey-style (1.04fr/0.96fr, 1180px) copy — one-line title, subtitle, two-line lead — beside the first demo video (caption below it); new untitled `#demo` section (aria-label) between hero and download for the rest, mozkey-style rows (label/title/description beside video, sides alternating; one column, caption first, at ≤768px), autoplay while ≥50% on screen, corner pause button, muted loop, poster, no autoplay with reduced motion; native controls without JavaScript. Hero download button picks the visitor's system (macOS/Windows installer, App Store/Google Play/Chrome Web Store); Linux and unknown jump to #download.
- Videos: user's `web.mp4` (TL, cropped to typing area) and `android.mp4`; POJ dark, TPS mini keyboard and candidate-window appearance scenes recorded by `tools/record-web-demo.mjs` from the live web keyboard (2x via `--force-device-scale-factor`, cropped). `tools/encode-demo.sh` → H.264 MP4 + JPG poster; WebP poster from `make webp-all`. WebM dropped (VP9 larger than H.264 here).
- Not yet: macOS / Windows native and mobile custom theme / custom layout recordings — user records; add an entry to `_data/demo_videos.yml` + `demo.videos.<id>` in each locale.
- Best practices: code-review rules §1–5; reuse existing section/title styles, Apple media-control sizing from install viewer, data-driven Liquid loop like install screenshots.

# Installation screenshots — 2026-10-26

- Fix reviewed composition: CSS focus windows on macOS Input Sources and Windows language/keyboard controls, with locale-specific bounds and original-image links. Full-width stage centers with progress dots;360px/240px stage improves proportions. Shared caption/image/command rows via subgrid reserve actual text height rather than fixed oversized caption minimums. Restore normal print flow. Independent pre-review approved; verify every locale focus plus fixed-arrow and noJS/print cases.

- Apple control reference verified against live apple.com/mac IconControl:36px circle, #e8e8ed, icon black56%, hover #ececf0, disabled42%. Adapt with preserved44px targets/fixed layout,18px thinner chevrons; no animation. User requested actual Apple website feel.

- Fix arrow position shifts: reproduced Linux disclosure-height jump and final-step spacing delta. Reserve tallest enhanced step using shared CSS grid area/inactive visibility; normalize margins; restore flow for print. Independent diagnosis confirmed. Verify forward/backward positions across locales/widths and expanded commands.

- Refine navigation after user rejected visible Previous/Step fraction/Next: decorative centered progress dots, right-aligned circular chevrons, localized accessible names and hidden live status, 44px targets. No animation or additional interaction.

- User approved compact revision: manual previous/next viewer, one screenshot per step, 3–4 steps per desktop platform. Gray stage with fine border, fixed 420px desktop / 300px mobile image area; no autoplay. Retain mobile instructions and no-JS/print full guide.
- Consolidate copy; move Linux package commands into native disclosure. Reuse existing script with independent viewer initialization, localized live counter, disabled end controls and retained platform progress. Independent pre-review passed; verify all step transitions, locale mapping, no-JS, print, responsive bounds and download gates.

- Add selected macOS, Windows and Ubuntu/Fcitx5 screenshots to existing steps; omit progress/completion duplicates. Preserve platform tabs and mobile instructions.
- Store optional stable screenshot keys beside localized steps, shared dimensions/accessible captions in data. Taiwanese uses zh-TW captures; English/Japanese use corresponding captures.
- Match current Apple-inspired typography and white space; native image links, lazy loading, generated WebP, no new script/dependency. Best practices: code-review rules §1–5, semantic links and responsive intrinsic image sizing.
- Independent pre-review passed with Linux scope label and Windows confirmation-copy corrections. Verify production/baseurl builds, locales and desktop/mobile image layout. User owns preview servers; merge remains user-gated.

# Social links — 2026-10-25

- Separate contact icons (Email, LINE, Discord, Facebook group, GitHub Issues) from footer icons (Facebook page, Instagram, Threads, GitHub repository), without a heading. Remove LinkedIn.
- Reuse inline Font Awesome SVG and monochrome hover styling; use icons only, with localized accessible names and title hints for Facebook destinations. Wrap on mobile, retain focus outlines and 44px targets.
- Grounded in `_includes/footer.html`, `_sass/_landing.scss`, `_config.yml`; aligns with code-review rules §1–5. No dependency or JavaScript added.
- Verify production/baseurl builds, locale checker, exact destinations and server-free desktop/mobile Chrome rendering. Independent pre/post review; Codex simplification checklist. Merge remains user-gated.

# Accepted website refinements

- Retain original all-platform download layout. Detected-device download experiment reverted; about typography and hero imagery skipped by user.
- Accepted: remove typing guide section/navigation, compact mobile navigation, consistent prose links, color-only download/social hover, compact footer/localized policy labels, Windows-only concise signing note, tighter install spacing, policy command wrapping.
- Include user's Taiwanese sponsor paragraph/Ko-fi copy edits. Locale checker permits differing counts of prose strings while preserving object-array structure/type checks.
- Validate final production/baseurl builds, locales, JS syntax, independent full-diff review and server-free desktop/mobile checks. User requested commit/push2026-10-24; update PR25 scope, merge still requires user instruction. Do not start/restart servers.

# Mobile navigation preview

- User approved2026-10-24: mobile one-row logo/language/menu; expand chapter links on demand, desktop and original downloads preserved; no sliding animation. User owns server starts/restarts.
- Reuse one navigation list, localized accessible toggle and native language disclosure. Progressive enhancement retains visible links without JavaScript. Escape/outside/link/focus-leave close; language/navigation mutually exclusive; reset at breakpoint.
- Best practices: shared code-review rules §1–5; standard button/disclosure semantics, no duplicate links/dependencies. Validate all locales, desktop/mobile widths, keyboard, language switching, no-JavaScript and legal pages using server-free Chrome.
- Keep local for user inspection/revert; preserve earlier typing-guide removal and user's Taiwanese copy edits.

# Donation chooser

- User approved (2026-10-24): one primary support button; choose payment in centered desktop dialog / mobile bottom sheet, quiet rows with separators and arrows.
- Reuse payment configuration and one translated link list. Native details provides no-JavaScript access; enhance same content into native modal dialog.
- Native dialog supplies focus containment and Escape; localize heading/close, restore trigger focus, dismiss backdrop safely, cap sheet height and respect safe areas.
- Best practices: code-review rules §1–5; existing shared template/data model, no payment SDK, no duplicated links. Independent approach review passed with accessibility and typography checks to validate.
- Validate production/locales, browser desktop/mobile/short landscape, keyboard/close/backdrop, no-JavaScript, payment URLs. Update existing PR #25; merge remains user-gated.

# Ko-fi donation link

- Scope: add the supplied Ko-fi URL alongside ECPay and PayPal in all three languages.
- Approach: extend existing payment configuration and locale entries; reuse template and responsive styles.
- Alignment: existing data-driven rendering; no new integration or abstraction (code-review rules §1–4).
- Validation: production Jekyll build, locale checks, rendered Ko-fi links in all three languages, whitespace check.
- Mechanical configuration/content addition: Codex simplification checklist; no design review sandwich needed.
- Publication: prepare PR; merge requires user instruction.

# Regional sponsorship links

- Scope: preserve ECPay for Taiwan only; add hosted PayPal link for overseas support in USD.
- Approach: configure two payment methods, render both in the sponsor section, wrap options on narrow screens.
- Integration: use ordinary links; no payment SDK or payment data handled by this site.
- Review: independent pre-implementation review found no blockers; check note specificity and narrow-screen sizing.
- Validation: production Jekyll build, rendered sponsor markup, independent diff review.
- Completed: `make build`, generated HTML inspection, `git diff --check`, and independent diff review passed. Browser preview unavailable because browser connection failed; no visual QA or live payment test claimed.
- Publication: prepare branch and PR; merge requires user instruction.

## English and Japanese website

- Keep Taiwanese at `/`; add `/en/` and `/ja/` with shared templates and explicit locale data.
- Translate homepage navigation, content, installation, sponsorship, metadata, and accessibility labels. Preserve shared release data, payment URLs, platform IDs, and feature switches.
- Keep existing typing reference artwork in Taiwanese with a localized caption. Existing English legal pages remain in English and are labeled accordingly; language switch links lead to localized homepages.
- Add native-language links, active language state, canonical and alternate-language metadata; no automatic redirection.
- Use a wrapping sticky navigation bar so longer translations remain accessible on mobile without covering content.
- Independent approach review passed. Validate locale completeness, production builds, generated metadata/internal links, baseurl handling, and download gating; request independent final review.
- This branch depends on pending sponsorship PR #23. Do not merge or publish without user instruction.
- Completed: three-locale production build/check, `/preview` baseurl build/check, desktop-download-disabled and features-enabled build/check. Open Graph locales corrected and independently re-reviewed: SHIP. Codex simplification checklist passed; browser visual QA unavailable because browser connection fails.
- Current design direction (user, 2026-10-21): restrained Apple style without generic AI decoration. Transparent globe/current-language/chevron disclosure, plain white language list with fine border, small corner radius and minimal shadow. Native details/summary and links work without JS; enhancement dismisses on Escape, outside click, and focus leaving. Preserve visible keyboard focus; no animations.
- Alignment correction approved: desktop logo stays left; navigation uses auto leading margin to group links with the language switch on the right, with 32px between those groups. Reset margins on mobile to retain icon/language first row and navigation second row.
- Actual Chrome alignment check found inline navigation text 1.2px lower than the language globe. Use 44px flex-centered navigation links with explicit line-height, matching language trigger geometry. Use deliberate two-row navigation through 1100px to prevent orphan language controls; keep mobile typography and hidden brand at 768px.
