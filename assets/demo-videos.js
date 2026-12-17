// Demo videos play while on screen and pause off screen. They keep the
// browser's own controls: a video the visitor pauses stays paused, and playing
// it again hands it back to the page. With reduced motion nothing starts by
// itself.
(() => {
	const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

	// Marks the page's own pause, so its event isn't taken for the visitor's.
	const pause = (video) => {
		if (video.paused) return;
		video.dataset.pausedByPage = "true";
		video.pause();
	};

	const update = (video) => {
		const { visible, pausedByVisitor } = video.dataset;
		if (!visible || document.hidden) {
			pause(video);
		} else if (!pausedByVisitor && !reducedMotion.matches) {
			video.play().catch(() => {});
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
				}
				update(target);
			});
		},
		{ threshold: 0.5 },
	);

	videos.forEach((video) => {
		video.addEventListener("pause", () => {
			if (video.dataset.pausedByPage) {
				delete video.dataset.pausedByPage;
			} else {
				video.dataset.pausedByVisitor = "true";
			}
		});
		video.addEventListener("play", () => {
			delete video.dataset.pausedByVisitor;
		});
		observer.observe(video);
	});

	reducedMotion.addEventListener("change", () => {
		videos.forEach(reducedMotion.matches ? pause : update);
	});
	document.addEventListener("visibilitychange", () => videos.forEach(update));
})();
