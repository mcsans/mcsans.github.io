const bgm = document.getElementById("bgm");
bgm.volume = 0.30;
document.addEventListener("click", function () {
	bgm.play().catch(console.error);
}, { once: true });

document.addEventListener("contextmenu", e => {
	e.preventDefault();
});

document.addEventListener("selectstart", e => {
	if (!e.target.closest("input, textarea, [contenteditable='true']")) {
		e.preventDefault();
	}
});

document.addEventListener("selectionchange", () => {
	window.getSelection()?.removeAllRanges();
});