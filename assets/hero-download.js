// Points the hero's download button at the visitor's own system's installer or store page.
(() => {
	const button = document.querySelector("[data-hero-download]");
	const tryWeb = document.querySelector("[data-hero-try]");
	const details = document.querySelector("[data-hero-details]");
	const detailsText = document.querySelector("[data-hero-details-text]");
	if (!button || !tryWeb || !details || !detailsText) {
		return;
	}
	const targets = JSON.parse(button.dataset.targets);
	const agent = navigator.userAgent;
	const platform = navigator.userAgentData?.platform || navigator.platform || "";
	// iPadOS Safari reports itself as a Mac; only the touch screen gives it away.
	const isTouchMac = /mac/i.test(platform) && navigator.maxTouchPoints > 1;
	const system = /android/i.test(agent)
		? "android"
		: /iphone|ipad|ipod/i.test(agent) || isTouchMac
			? "ios"
			: /cros/i.test(agent) || /chrome ?os/i.test(platform)
				? "chromeos"
				: /mac/i.test(platform)
					? "macos"
					: /win/i.test(platform)
						? "windows"
						: null;
	// Linux keeps the jump to the download center: the browser can't tell which
	// package (deb, rpm, Arch) or CPU the visitor needs. So does an Android tablet
	// asking for the desktop site, whose user agent no longer says Android.
	const target = targets[system];
	if (!target) {
		return;
	}
	button.href = target.href;
	if (target.external) {
		button.target = "_blank";
		button.rel = "noopener noreferrer";
		button.querySelector(".hero-download-external").hidden = false;
	}
	button.querySelector("[data-label]").textContent = target.label;
	detailsText.replaceChildren(
		...target.details.flatMap((line, index) =>
			index ? [document.createElement("br"), line] : [line],
		),
	);
	details.hidden = false;
	// The web version types with a hardware keyboard: no use on a phone.
	tryWeb.hidden = system === "ios" || system === "android";
})();
