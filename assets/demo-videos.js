// Demo videos play while on screen and pause off screen; the corner button
// pauses one for good, or plays one even with reduced motion (until it leaves
// the screen). With reduced motion nothing starts by itself. Without this
// script each video keeps its native controls.
(() => {
	const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

	const sync = (video) => {
		const button = video.nextElementSibling;
		const playing = !video.paused;
		button.classList.toggle("is-playing", playing);
		button.setAttribute("aria-label", playing ? button.dataset.pause : button.dataset.play);
	};

	// dataset.intent: the button's last choice, "play" or "pause"; unset follows the page.
	const update = (video) => {
		const { visible, intent } = video.dataset;
		const autoplay = visible && !intent && !reducedMotion.matches && !document.hidden;
		if (intent === "play" || autoplay) {
			video.play().catch(() => {});
		} else if (!video.paused) {
			video.pause();
		}
	};

	const videos = Array.from(document.querySelectorAll(".demo-video"));
	const observer = new IntersectionObserver(
		(entries) => {
			// The ratio, not isIntersecting: engines may report any overlap as intersecting.
			entries.forEach(({ target, intersectionRatio }) => {
				if (intersectionRatio >= 0.5) {
					target.dataset.visible = "true";
				} else {
					delete target.dataset.visible;
					if (target.dataset.intent === "play") delete target.dataset.intent;
				}
				update(target);
			});
		},
		{ threshold: 0.5 },
	);

	videos.forEach((video) => {
		const button = video.nextElementSibling;
		video.controls = false;
		button.hidden = false;
		button.addEventListener("click", () => {
			video.dataset.intent = video.paused ? "play" : "pause";
			update(video);
		});
		video.addEventListener("play", () => sync(video));
		video.addEventListener("pause", () => sync(video));
		observer.observe(video);
	});

	const updateAll = () => videos.forEach(update);
	reducedMotion.addEventListener("change", updateAll);
	document.addEventListener("visibilitychange", updateAll);
})();
