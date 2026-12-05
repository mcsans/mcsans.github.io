const bgm = document.getElementById("bgm");
bgm.volume = 0.30;
document.addEventListener("click", function () {
	if (bgm.paused) {
		bgm.play().catch(console.error);
	}
});

document.addEventListener('contextmenu', function (e) {
	e.preventDefault();
});

document.addEventListener('selectstart', function (e) {
	if (!['INPUT', 'TEXTAREA'].includes(e.target.tagName)) {
		e.preventDefault();
	}
});