(() => {
	'use strict';

	const DATA = window.PORTFOLIO_DATA || {};
	const $ = (id) => document.getElementById(id);
	const canvas = $('game');
	const ctx = canvas.getContext('2d', { alpha: false });
	const mini = $('minimap');
	const mctx = mini.getContext('2d');
	const shell = $('game-shell');
	const WORLD = { width: 2600, height: 1850 };
	const TAU = Math.PI * 2;
	const clamp = (v, min, max) => Math.max(min, Math.min(max, v));

	let viewW = 1, viewH = 1, dpr = 1;
	let camera = { x: 0, y: 0 };
	let lastFrame = 0, frameNo = 0;
	let started = false, modalOpen = false, helpOpen = false, soundOn = true;
	let audioContext = null, toastTimer = 0;

	const walkAudio = new Audio('assets/audio/walk.mp3');
	walkAudio.loop = true;
	walkAudio.volume = 0.03;
	let walkAudioUnavailable = false;
	walkAudio.addEventListener('error', () => {
		walkAudioUnavailable = true;
	});

	function syncWalkAudio(isMoving) {
		const shouldPlay =
			isMoving && soundOn && started && !modalOpen && !helpOpen;

		if (!shouldPlay) {
			walkAudio.pause();

			if (walkAudio.readyState > 0) {
				walkAudio.currentTime = 0;
			}
			return;
		}

		if (walkAudio.paused && !walkAudioUnavailable) {
			walkAudio.play().catch(() => {
				walkAudioUnavailable = true;
			});
		}
	}

	const levelUpAudio = new Audio('assets/audio/level-up.mp3');
	levelUpAudio.volume = 0.075;
	const congratsAudio = new Audio('assets/audio/congrats.mp3');
	congratsAudio.volume = 1;
	let congratsPlayed = false;
	let resumeBgmAfterCongrats = false;
	function checkCongratsMilestone() {
		const shardCount = fragments.filter(f => f.got).length;

		if (congratsPlayed || (shardCount < 8 && visited.size < 5)) {
			return false;
		}

		congratsPlayed = true;
		showToast('CONGRATULATIONS! MILESTONE UNLOCKED!', 21000);

		if (soundOn) {
			resumeBgmAfterCongrats = !bgm.paused;

			bgm.pause();

			congratsAudio.currentTime = 0;
			congratsAudio.play().catch(() => {
				if (resumeBgmAfterCongrats && soundOn) {
					bgm.play().catch(() => { });
				}

				resumeBgmAfterCongrats = false;
			});
		}

		return true;
	}

	const keyboard = new Set();
	const touchPointers = { up: new Set(), down: new Set(), left: new Set(), right: new Set() };
	const visited = new Set();
	let moveTarget = null;

	const nodes = [
		{ id: 'about', x: 455, y: 420, title: 'PROFILE STATION', short: 'ABOUT', sub: 'Meet the developer', color: '#9a91ff', number: '01', zone: 'IDENTITY DISTRICT', icon: '◈', promptY: 565 },
		{ id: 'skills', x: 1300, y: 330, title: 'SKILL LAB', short: 'SKILLS', sub: 'Tools & technologies', color: '#68ddd5', number: '02', zone: 'TECH LAB', icon: '⌘', promptY: 475 },
		{ id: 'resume', x: 2180, y: 520, title: 'CAREER ARCHIVE', short: 'RESUME', sub: 'Education & experience', color: '#8eafff', number: '03', zone: 'CAREER QUARTER', icon: '▤', promptY: 665 },
		{ id: 'projects', x: 1640, y: 1390, title: 'PROJECT ARCADE', short: 'PROJECTS', sub: 'Explore things I built', color: '#bd91ff', number: '04', zone: 'BUILDERS BAY', icon: '▣', promptY: 1535 },
		{ id: 'contact', x: 455, y: 1390, title: 'CONNECTION PORTAL', short: 'CONTACT', sub: 'Start a conversation', color: '#72e4b7', number: '05', zone: 'COMMUNITY GARDEN', icon: '⌁', promptY: 1535 }
	];

	// The interaction point sits just outside each building, so it is reachable without clipping into the building.
	const obstacles = nodes.map(n => ({ x: n.x - 91, y: n.y - 76, w: 182, h: 154 }));
	const player = { x: 1300, y: 900, dir: Math.PI, speed: 300, walk: 0 };
	const fragments = [
		[800, 265], [1720, 245], [2360, 900], [2180, 1585],
		[1120, 1620], [620, 1110], [235, 790], [1090, 690]
	].map(([x, y], i) => ({ x, y, got: false, phase: i * 1.71 }));

	const worldCanvas = document.createElement('canvas');
	worldCanvas.width = WORLD.width;
	worldCanvas.height = WORLD.height;
	const worldCtx = worldCanvas.getContext('2d');

	const imageViewer = document.createElement('div');
	imageViewer.className = 'image-viewer';
	imageViewer.hidden = true;
	imageViewer.innerHTML = '<button type="button" aria-label="Close image">×</button><img alt="Project screenshot"><p></p><div class="viewer-nav"><button type="button" data-view-prev aria-label="Previous image">‹</button><button type="button" data-view-next aria-label="Next image">›</button></div>';
	document.body.appendChild(imageViewer);
	const viewerImg = imageViewer.querySelector('img');
	const viewerCaption = imageViewer.querySelector('p');
	const viewerClose = imageViewer.querySelector('button[aria-label="Close image"]');
	let viewerImages = [], viewerIndex = 0, viewerTitle = '';

	function roundedRect(c, x, y, w, h, r, fill, stroke, line = 1) {
		const rr = Math.min(r, w / 2, h / 2);
		c.beginPath();
		c.moveTo(x + rr, y);
		c.arcTo(x + w, y, x + w, y + h, rr);
		c.arcTo(x + w, y + h, x, y + h, rr);
		c.arcTo(x, y + h, x, y, rr);
		c.arcTo(x, y, x + w, y, rr);
		c.closePath();
		if (fill) { c.fillStyle = fill; c.fill(); }
		if (stroke) { c.lineWidth = line; c.strokeStyle = stroke; c.stroke(); }
	}
	function glow(c, color, blur = 18) { c.shadowColor = color; c.shadowBlur = blur; }
	function noGlow(c) { c.shadowBlur = 0; }
	function seeded(i) { const n = Math.sin(i * 127.1 + 311.7) * 43758.5453; return n - Math.floor(n); }

	function resize() {
		const rect = shell.getBoundingClientRect();
		viewW = Math.max(1, rect.width || window.innerWidth);
		viewH = Math.max(1, rect.height || window.innerHeight);
		dpr = Math.min(window.devicePixelRatio || 1, 2);
		canvas.width = Math.round(viewW * dpr);
		canvas.height = Math.round(viewH * dpr);
		canvas.style.width = `${viewW}px`;
		canvas.style.height = `${viewH}px`;
		ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
	}
	window.addEventListener('resize', resize, { passive: true });
	if ('ResizeObserver' in window) new ResizeObserver(resize).observe(shell);
	resize();

	function drawWorldBase() {
		const c = worldCtx;
		const grad = c.createLinearGradient(0, 0, WORLD.width, WORLD.height);
		grad.addColorStop(0, '#0b1626');
		grad.addColorStop(.52, '#10162b');
		grad.addColorStop(1, '#101b2c');
		c.fillStyle = grad;
		c.fillRect(0, 0, WORLD.width, WORLD.height);

		const pools = [
			[455, 420, 'rgba(112,91,220,.16)', 520], [1300, 330, 'rgba(54,185,180,.13)', 490],
			[2180, 520, 'rgba(76,126,225,.14)', 520], [1640, 1390, 'rgba(153,93,225,.15)', 590],
			[455, 1390, 'rgba(58,178,137,.13)', 530]
		];
		pools.forEach(([x, y, color, r]) => {
			const g = c.createRadialGradient(x, y, 0, x, y, r);
			g.addColorStop(0, color); g.addColorStop(1, 'transparent');
			c.fillStyle = g; c.fillRect(x - r, y - r, r * 2, r * 2);
		});

		c.lineWidth = 1;
		c.strokeStyle = 'rgba(117,139,194,.075)';
		for (let x = 0; x <= WORLD.width; x += 64) { c.beginPath(); c.moveTo(x, 0); c.lineTo(x, WORLD.height); c.stroke(); }
		for (let y = 0; y <= WORLD.height; y += 64) { c.beginPath(); c.moveTo(0, y); c.lineTo(WORLD.width, y); c.stroke(); }

		// Broad, connected walkways lead to every portfolio station.
		const paths = [
			[[455, 565], [830, 690], [1300, 900], [1640, 1535]],
			[[1300, 475], [1300, 900], [1640, 1535]],
			[[2180, 665], [1980, 790], [1640, 1040], [1640, 1535]],
			[[455, 1535], [800, 1240], [1300, 900]],
			[[455, 565], [455, 950], [455, 1535]]
		];
		paths.forEach(path => {
			c.beginPath(); path.forEach((p, i) => i ? c.lineTo(p[0], p[1]) : c.moveTo(p[0], p[1]));
			c.lineCap = 'round'; c.lineJoin = 'round'; c.strokeStyle = 'rgba(27,42,70,.82)'; c.lineWidth = 56; c.stroke();
			c.setLineDash([4, 17]); c.lineWidth = 1.5; c.strokeStyle = 'rgba(142,157,211,.27)'; c.stroke(); c.setLineDash([]);
		});

		for (let i = 0; i < 110; i++) {
			const x = 75 + seeded(i + 7) * (WORLD.width - 150);
			const y = 90 + seeded(i + 81) * (WORLD.height - 180);
			if (nodes.some(n => Math.abs(x - n.x) < 180 && Math.abs(y - n.y) < 190)) continue;
			if (Math.abs(x - 1300) < 95 && y > 570 && y < 1130) continue;
			const s = 7 + seeded(i + 140) * 10;
			c.fillStyle = 'rgba(7,17,30,.85)'; c.beginPath(); c.ellipse(x, y + 8, s * 1.55, s * .8, 0, 0, TAU); c.fill();
			c.fillStyle = i % 3 === 0 ? 'rgba(75,170,158,.5)' : 'rgba(95,107,169,.43)';
			c.beginPath(); c.arc(x, y, s, 0, TAU); c.fill();
			c.strokeStyle = i % 3 === 0 ? 'rgba(116,231,209,.23)' : 'rgba(153,148,255,.2)';
			c.lineWidth = 1; c.beginPath(); c.arc(x, y, s + 3, 0, TAU); c.stroke();
		}

		for (let i = 0; i < 24; i++) {
			const x = 90 + i * 105;
			c.fillStyle = 'rgba(108,225,205,.5)'; c.beginPath(); c.arc(x, 58, 2.3, 0, TAU); c.fill();
			c.beginPath(); c.arc(x, WORLD.height - 58, 2.3, 0, TAU); c.fill();
		}

		// Small district labels give the map a sense of place.
		c.font = '11px monospace'; c.fillStyle = 'rgba(155,171,211,.32)'; c.textAlign = 'left';
		c.fillText('IDENTITY DISTRICT', 230, 220);
		c.fillText('TECH LAB // SYSTEMS', 1110, 180);
		c.fillText('CAREER QUARTER', 2030, 320);
		c.fillText('BUILDERS BAY', 1515, 1690);
		c.fillText('COMMUNITY GARDEN', 250, 1690);
	}
	drawWorldBase();

	function drawBuilding(n, time) {
		const pulse = .5 + .5 * Math.sin(time * 2.1 + Number(n.number));
		const c = ctx;
		c.save();
		c.fillStyle = 'rgba(0,0,0,.42)'; c.beginPath(); c.ellipse(n.x, n.y + 88, 136, 35, 0, 0, TAU); c.fill();
		c.strokeStyle = `${n.color}70`; c.lineWidth = 1.5; c.beginPath(); c.ellipse(n.x, n.y + 76, 130 + pulse * 4, 39 + pulse * 2, 0, 0, TAU); c.stroke();
		c.strokeStyle = `${n.color}2a`; c.beginPath(); c.ellipse(n.x, n.y + 76, 150, 49, 0, 0, TAU); c.stroke();
		glow(c, n.color, 18 + pulse * 8);
		roundedRect(c, n.x - 88, n.y - 72, 176, 145, 14, '#172139', `${n.color}9a`, 1.4);
		noGlow(c);
		roundedRect(c, n.x - 76, n.y - 60, 152, 123, 10, '#101a2d', 'rgba(190,204,255,.17)', 1);
		roundedRect(c, n.x - 66, n.y - 50, 132, 34, 7, '#26324f', `${n.color}80`, 1);
		c.fillStyle = n.color; glow(c, n.color, 13); c.fillRect(n.x - 50, n.y - 33, 100, 2); noGlow(c);
		// terminal entrance
		roundedRect(c, n.x - 25, n.y + 2, 50, 55, 6, '#202d4b', `${n.color}a0`, 1);
		roundedRect(c, n.x - 17, n.y + 10, 34, 36, 4, '#091324', 'rgba(170,182,240,.22)', 1);
		c.fillStyle = n.color; glow(c, n.color, 12); c.fillRect(n.x - 2, n.y + 20, 4, 15); noGlow(c);
		for (let k = 0; k < 3; k++) {
			c.fillStyle = `${n.color}${k === 1 ? 'bb' : '66'}`;
			c.fillRect(n.x - 59 + k * 17, n.y + 19, 7, 16);
			c.fillRect(n.x + 25 + k * 17, n.y + 19, 7, 16);
		}
		const markerY = n.y - 105 - Math.sin(time * 2 + n.x * .01) * 5;
		c.fillStyle = n.color; glow(c, n.color, 17); c.beginPath(); c.arc(n.x, markerY, 10 + pulse * 2, 0, TAU); c.fill(); noGlow(c);
		c.fillStyle = '#11182b'; c.font = 'bold 9px monospace'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(n.number, n.x, markerY);
		roundedRect(c, n.x - 83, n.y + 88, 166, 29, 6, 'rgba(8,13,26,.94)', 'rgba(167,180,230,.25)', 1);
		c.fillStyle = n.color; c.font = '10px monospace'; c.fillText(n.short, n.x, n.y + 102);
		// Approach marker on the walkway.
		c.strokeStyle = `${n.color}52`; c.lineWidth = 1.5; c.beginPath(); c.arc(n.x, n.promptY, 20 + pulse * 3, 0, TAU); c.stroke();
		c.fillStyle = `${n.color}18`; c.beginPath(); c.arc(n.x, n.promptY, 13, 0, TAU); c.fill();
		c.restore();
	}

	function drawShard(shard, time) {
		if (shard.got) return;
		const pulse = 1 + Math.sin(time * 4 + shard.phase) * .16;
		ctx.save(); ctx.translate(shard.x, shard.y + Math.sin(time * 2.4 + shard.phase) * 5); ctx.rotate(Math.PI / 4);
		glow(ctx, '#a59aff', 17); ctx.fillStyle = '#a99fff'; ctx.fillRect(-6 * pulse, -6 * pulse, 12 * pulse, 12 * pulse); noGlow(ctx);
		ctx.strokeStyle = 'rgba(225,220,255,.9)'; ctx.lineWidth = 1; ctx.strokeRect(-9, -9, 18, 18);
		ctx.restore();
		ctx.strokeStyle = 'rgba(167,155,255,.19)'; ctx.lineWidth = 1; ctx.beginPath(); ctx.arc(shard.x, shard.y, 20, 0, TAU); ctx.stroke();
	}

	function drawPlayer(time) {
		const moving = getInput().x !== 0 || getInput().y !== 0 || !!moveTarget;
		const step = moving ? Math.sin(time * 15) * 3 : 0;
		ctx.save(); ctx.translate(player.x, player.y);
		ctx.fillStyle = 'rgba(0,0,0,.45)'; ctx.beginPath(); ctx.ellipse(0, 16, 20, 8, 0, 0, TAU); ctx.fill();
		ctx.strokeStyle = 'rgba(114,225,213,.45)'; ctx.lineWidth = 1; ctx.beginPath(); ctx.arc(0, 6, 23 + (moving ? Math.sin(time * 15) * 2 : 0), 0, TAU); ctx.stroke();
		roundedRect(ctx, -13, -8, 26, 29, 7, '#26395b', '#718bc5', 1);
		roundedRect(ctx, -10, -9, 20, 25, 7, '#7474d5', '#b6adff', 1);
		ctx.fillStyle = '#7ee0d0'; ctx.fillRect(-8, 1, 16, 3);
		ctx.fillStyle = '#e8c09f'; ctx.beginPath(); ctx.arc(0, -17, 10, 0, TAU); ctx.fill();
		ctx.fillStyle = '#25223e'; ctx.beginPath(); ctx.arc(0, -20, 10, Math.PI, TAU); ctx.lineTo(9, -15); ctx.quadraticCurveTo(2, -22, -8, -14); ctx.closePath(); ctx.fill();
		const lookX = Math.sin(player.dir) * 4, lookY = Math.cos(player.dir) * -2;
		ctx.fillStyle = '#242542'; ctx.beginPath(); ctx.arc(lookX + 3, -15 + lookY, 1.5, 0, TAU); ctx.fill();
		roundedRect(ctx, -9, 12 + step, 7, 6, 2, '#c2cceb', null);
		roundedRect(ctx, 2, 12 - step, 7, 6, 2, '#c2cceb', null);
		ctx.restore();
	}

	function getInput() {
		const left = keyboard.has('left') || touchPointers.left.size > 0;
		const right = keyboard.has('right') || touchPointers.right.size > 0;
		const up = keyboard.has('up') || touchPointers.up.size > 0;
		const down = keyboard.has('down') || touchPointers.down.size > 0;
		return { x: (right ? 1 : 0) - (left ? 1 : 0), y: (down ? 1 : 0) - (up ? 1 : 0) };
	}

	function overlapsBuilding(x, y) {
		const r = 12;
		return obstacles.some(o => x + r > o.x && x - r < o.x + o.w && y + r > o.y && y - r < o.y + o.h);
	}

	function canStand(x, y) {
		if (x < 42 || y < 42 || x > WORLD.width - 42 || y > WORLD.height - 42) return false;
		return !overlapsBuilding(x, y);
	}

	function moveAxis(axis, amount) {
		const nx = axis === 'x' ? player.x + amount : player.x;
		const ny = axis === 'y' ? player.y + amount : player.y;
		if (canStand(nx, ny)) { player.x = nx; player.y = ny; }
	}

	function getCurrentNode() {
		let nearest = null;
		let best = Infinity;

		nodes.forEach(n => {
			// Batas area interaksi berbentuk persegi panjang
			const left = n.x - 158;
			const right = n.x + 158;
			const top = n.y - 135;
			const bottom = n.y + 182;

			const inside =
				player.x >= left &&
				player.x <= right &&
				player.y >= top &&
				player.y <= bottom;

			if (inside) {
				const centerY = (top + bottom) / 2;
				const distance = Math.hypot(
					player.x - n.x,
					player.y - centerY
				);

				if (distance < best) {
					nearest = n;
					best = distance;
				}
			}
		});

		return nearest;
	}

	function updateMission() {
		const shardCount = fragments.filter(f => f.got).length;
		const visitedCount = visited.size;
		$('fragment-count').textContent = `DATA SHARDS ${shardCount} / ${fragments.length}`;
		$('player-level').textContent = String(1 + Math.floor(shardCount / 3)).padStart(2, '0');
		$('mission-progress').style.width = `${visitedCount / nodes.length * 100}%`;
		if (visitedCount === nodes.length) {
			$('mission-title').textContent = 'All locations discovered!';
			$('mission-text').textContent = shardCount === fragments.length ? 'Quest completed. All data shards collected!' : 'All 5 locations explored. Find the remaining data shards.';
		} else {
			$('mission-title').textContent = `Discover ${nodes.length - visitedCount} more location${nodes.length - visitedCount === 1 ? '' : 's'}`;
			$('mission-text').textContent = 'Follow the glowing paths, approach a station, then press E / ACTION.';
		}
	}

	function showToast(message, timer = 2100) {
		const el = $('toast');
		el.textContent = message;
		el.classList.add('show');
		clearTimeout(toastTimer);
		toastTimer = setTimeout(() => el.classList.remove('show'), timer);
	}

	function collectShards() {
		let changed = false;
		fragments.forEach(shard => {
			if (!shard.got && Math.hypot(player.x - shard.x, player.y - shard.y) < 31) {
				shard.got = true;
				changed = true;
				showToast('DATA SHARD COLLECTED +100 XP');
			}
		});
		if (changed) {
			updateMission();
			const milestoneReached = checkCongratsMilestone();
			if (soundOn && !milestoneReached) {
				levelUpAudio.currentTime = 0;
				levelUpAudio.play().catch(() => { });
			}
		}
	}

	function movePlayer(dt) {
		if (!started || modalOpen || helpOpen) {
			syncWalkAudio(false);
			return;
		}

		const previousX = player.x;
		const previousY = player.y;

		const input = getInput();
		let dx = input.x, dy = input.y;

		if (dx || dy) {
			moveTarget = null;

			const length = Math.hypot(dx, dy) || 1;
			dx /= length;
			dy /= length;

			player.dir = Math.atan2(dx, -dy);
			player.walk += dt * 11;

			moveAxis('x', dx * player.speed * dt);
			moveAxis('y', dy * player.speed * dt);

		} else if (moveTarget) {
			const dxTarget = moveTarget.x - player.x;
			const dyTarget = moveTarget.y - player.y;
			const distance = Math.hypot(dxTarget, dyTarget);

			if (distance < 12) {
				moveTarget = null;
			} else {
				const step = Math.min(player.speed * dt, distance);
				const ndx = dxTarget / distance;
				const ndy = dyTarget / distance;

				player.dir = Math.atan2(ndx, -ndy);

				moveAxis('x', ndx * step);
				moveAxis('y', ndy * step);

				if (Math.hypot(moveTarget.x - player.x, moveTarget.y - player.y) < 14) {
					moveTarget = null;
				}
			}
		}

		collectShards();

		const moved = Math.hypot(
			player.x - previousX,
			player.y - previousY
		) > 0.1;

		syncWalkAudio(moved);
	}

	function updateHud() {
		const node = getCurrentNode();
		const hint = $('interaction-hint');
		hint.hidden = !node || !started || modalOpen || helpOpen;
		if (node) {
			$('hint-text').textContent = `OPEN ${node.short}`;
			$('zone-name').textContent = node.zone;
		} else {
			let nearest = nodes[0], distance = Infinity;
			nodes.forEach(n => { const d = Math.hypot(player.x - n.x, player.y - n.promptY); if (d < distance) { distance = d; nearest = n; } });
			$('zone-name').textContent = nearest.zone;
		}
		$('coords').textContent = `X: ${String(Math.round(player.x)).padStart(4, '0')} / Y: ${String(Math.round(player.y)).padStart(4, '0')}`;
	}

	function drawMinimap() {
		const w = mini.width, h = mini.height;
		mctx.clearRect(0, 0, w, h);
		mctx.fillStyle = '#0a1423'; mctx.fillRect(0, 0, w, h);
		const sx = w / WORLD.width, sy = h / WORLD.height;
		mctx.strokeStyle = 'rgba(135,155,208,.13)'; mctx.lineWidth = 1;
		for (let x = 0; x < w; x += 15) { mctx.beginPath(); mctx.moveTo(x, 0); mctx.lineTo(x, h); mctx.stroke(); }
		for (let y = 0; y < h; y += 15) { mctx.beginPath(); mctx.moveTo(0, y); mctx.lineTo(w, y); mctx.stroke(); }
		nodes.forEach(n => { mctx.fillStyle = n.color; mctx.beginPath(); mctx.arc(n.x * sx, n.promptY * sy, 3.6, 0, TAU); mctx.fill(); });
		fragments.forEach(f => { if (!f.got) { mctx.fillStyle = '#aaa0ff'; mctx.fillRect(f.x * sx - 1.2, f.y * sy - 1.2, 2.4, 2.4); } });
		mctx.fillStyle = '#7af2d8'; mctx.beginPath(); mctx.arc(player.x * sx, player.y * sy, 4, 0, TAU); mctx.fill();
		mctx.strokeStyle = 'rgba(122,242,216,.5)'; mctx.beginPath(); mctx.arc(player.x * sx, player.y * sy, 7, 0, TAU); mctx.stroke();
	}

	function render(time) {
		ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
		ctx.clearRect(0, 0, viewW, viewH);
		camera.x = clamp(player.x - viewW / 2, 0, Math.max(0, WORLD.width - viewW));
		camera.y = clamp(player.y - viewH / 2, 0, Math.max(0, WORLD.height - viewH));
		ctx.drawImage(worldCanvas, camera.x, camera.y, viewW, viewH, 0, 0, viewW, viewH);
		ctx.save(); ctx.translate(-camera.x, -camera.y);
		fragments.forEach(f => drawShard(f, time));
		nodes.forEach(n => drawBuilding(n, time));
		drawPlayer(time);
		// Small drifting particles add movement without obscuring the map.
		for (let i = 0; i < 22; i++) {
			const x = (i * 197 + Math.sin(time * .35 + i) * 18) % WORLD.width;
			const y = (i * 263 + Math.cos(time * .3 + i) * 22) % WORLD.height;
			ctx.fillStyle = `rgba(193,204,255,${.12 + .1 * Math.sin(time * 2 + i)})`;
			ctx.fillRect(x, y, 2, 2);
		}
		ctx.restore();
		if (frameNo % 8 === 0) drawMinimap();
		updateHud();
	}

	function safe(value) {
		return String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
	}

	function contentFor(id) {
		if (id === 'about') {
			return `<div class="profile-modal-grid"><img class="profile-modal-photo" src="assets/img/PasFoto2.jpg" alt="${safe(DATA.fullName)}"><div class="profile-modal-copy"><h3>${safe(DATA.fullName)}</h3><div class="profile-role" style="margin-bottom: 12px !important">${(DATA.role || []).map(safe).join(' · ').toUpperCase()}</div>${String(DATA.bio || '').split(/\n\s*\n/).map(p => `<p class="bio-text">${safe(p.trim())}</p>`).join('')}<div class="data-facts"><div><span>LOCATION</span><b>${safe(DATA.location)}</b></div><div><span>WEBSITE</span><b>${safe(DATA.website)}</b></div><div><span>EMAIL</span><b>${safe(DATA.email)}</b></div><div><span>PHONE</span><b>${safe(DATA.phone)}</b></div><div><span>BIRTH DATE</span><b>${safe(DATA.birthDate)}</b></div><div><span>PROGRAMMER LEVEL</span><b>${safe(DATA.level)}</b></div></div></div></div><div class="social-row">${(DATA.socials || []).map(s => `<a href="${safe(s.url)}" target="_blank" rel="noopener">${safe(s.icon)} &nbsp;${safe(s.label)} ↗</a>`).join('')}</div>`;
		}
		if (id === 'skills') {
			return `<p class="modal-count">${(DATA.skills || []).length} SKILLS / ${(DATA.skillGroups || []).length} CATEGORIES · TOOLKIT DATABASE</p><div class="skill-modal-grid">${(DATA.skillGroups || []).map(group => `<section class="skill-group"><h3>${safe(group.name)}</h3><div class="skill-tags">${group.items.map(item => `<span>${safe(item)}</span>`).join('')}</div></section>`).join('')}</div>`;
		}
		if (id === 'resume') {
			return `<div class="skill-modal-grid"><section><p class="modal-count">EDUCATION / ${(DATA.education || []).length}</p><div class="timeline-list">${(DATA.education || []).map(item => `<article class="timeline-entry"><span class="timeline-period">${safe(item.period)}</span><h3>${safe(item.org)}</h3><p>${safe(item.detail)}</p></article>`).join('')}</div></section><section><p class="modal-count">EXPERIENCE / ${(DATA.experience || []).length}</p><div class="timeline-list">${(DATA.experience || []).map(item => `<article class="timeline-entry"><span class="timeline-period">${safe(item.period)}</span><h3>${safe(item.role)}</h3><p>${safe(item.org)}<br>${safe(item.place)}</p><small>${safe(item.type)} · ${safe(item.mode)}</small></article>`).join('')}</div></section></div>`;
		}
		if (id === 'projects') {
			return `<p class="modal-count">${(DATA.projects || []).length} PROJECTS / SELECTED WORK FROM THE ARCHIVE</p><div class="projects-modal-grid">${(DATA.projects || []).map((project, i) => `<article class="project-card"><img class="project-thumb" data-project-image="${i}" src="assets/img/portfolio/${encodeURIComponent(project.cover)}" alt="${safe(project.title)} screenshot" loading="lazy"><div class="project-info"><div class="project-info-top"><h3>${safe(project.title)}</h3><span class="project-category">${safe(String(project.category).toUpperCase())}</span></div><p>${safe(project.description)}</p><div class="project-actions"><button type="button" data-gallery="${i}">VIEW GALLERY (${(project.gallery || []).length})</button>${project.url ? `<a href="${safe(project.url)}" target="_blank" rel="noopener">OPEN PROJECT ↗</a>` : ''}</div></div></article>`).join('')}</div>`;
		}
		if (id === 'contact') {
			return `<div class="contact-modal-grid"><div class="contact-tile"><span>EMAIL</span><a href="mailto:${safe(DATA.email)}">${safe(DATA.email)} ↗</a></div><div class="contact-tile"><span>PHONE / WHATSAPP</span><a href="https://wa.me/${safe(DATA.phoneRaw)}" target="_blank" rel="noopener">${safe(DATA.phone)} ↗</a></div><div class="contact-tile"><span>WEBSITE</span><a href="https://${safe(DATA.website)}" target="_blank" rel="noopener">${safe(DATA.website)} ↗</a></div><div class="contact-tile"><span>LOCATION</span><strong>${safe(DATA.location)}</strong></div></div><p class="contact-note">Interested in discussing web development, backend engineering, APIs, or collaborating on a project? Feel free to reach out via email or social media.</p><div class="contact-socials">${(DATA.socials || []).map(s => `<a class="external-link" href="${safe(s.url)}" target="_blank" rel="noopener">${safe(s.label)} ↗</a>`).join('')}</div>`;
		}
		return '';
	}

	function openModal(node) {
		if (!node) return;
		modalOpen = true; moveTarget = null; keyboard.clear();
		visited.add(node.id); updateMission(); checkCongratsMilestone();
		$('modal-eyebrow').textContent = `LOCATION / ${node.number} · ${node.zone}`;
		$('modal-title').textContent = node.title;
		$('modal-content').innerHTML = contentFor(node.id);
		$('modal-layer').hidden = false;
		beep(540, .07, 0, .3);
		setTimeout(() => $('modal-close').focus(), 20);
	}
	function closeModal() { modalOpen = false; $('modal-layer').hidden = true; beep(540, .07, 0, .3); }
	function interact() {
		if (!started || modalOpen || helpOpen || !imageViewer.hidden) return;
		const node = getCurrentNode();
		if (node) openModal(node);
		else showToast('GET CLOSER TO A GLOWING STATION');
	}
	function openHelp() { helpOpen = true; keyboard.clear(); moveTarget = null; $('help-layer').hidden = false; }
	function closeHelp() { helpOpen = false; $('help-layer').hidden = true; }

	function openViewer(index) {
		const project = (DATA.projects || [])[index];
		if (!project || !Array.isArray(project.gallery) || !project.gallery.length) return;
		viewerImages = project.gallery.map(file => `assets/img/portfolio/${encodeURIComponent(file)}`);
		viewerTitle = project.title; viewerIndex = 0; updateViewer();
	}
	function updateViewer() {
		viewerImg.src = viewerImages[viewerIndex];
		viewerCaption.textContent = `${viewerTitle} · ${viewerIndex + 1} / ${viewerImages.length}`;
		imageViewer.hidden = false;
	}
	function closeViewer() { imageViewer.hidden = true; }
	function viewerNext(direction) {
		if (!viewerImages.length) return;
		viewerIndex = (viewerIndex + direction + viewerImages.length) % viewerImages.length;
		updateViewer();
	}

	function beep(frequency = 440, duration = .07, delay = 0, volume = .06) {
		if (!soundOn) return;
		try {
			audioContext = audioContext || new (window.AudioContext || window.webkitAudioContext)();
			if (audioContext.state === 'suspended') audioContext.resume();
			const oscillator = audioContext.createOscillator(), gain = audioContext.createGain();
			const start = audioContext.currentTime + delay;
			oscillator.type = 'sine'; oscillator.frequency.value = frequency;
			gain.gain.setValueAtTime(.0001, start); gain.gain.exponentialRampToValueAtTime(volume, start + .012);
			gain.gain.exponentialRampToValueAtTime(.0001, start + duration);
			oscillator.connect(gain); gain.connect(audioContext.destination);
			oscillator.start(start); oscillator.stop(start + duration + .02);
		} catch (_) { /* Audio is optional. */ }
	}

	function startGame() {
		if (started) return;
		started = true;
		$('start-screen').style.display = 'none';
		$('touch-controls').style.display = '';
		updateMission();
		showToast('WELCOME TO MCSANS.DEV · USE ARROWS / WASD TO MOVE');
		beep(490, .08, 0, .12); beep(730, .1, .1, .12);
		canvas.focus?.();
	}

	// Desktop keyboard controls: use physical key codes so arrows and WASD work even when a button had focus.
	const keyMap = {
		ArrowUp: 'up', KeyW: 'up', ArrowDown: 'down', KeyS: 'down',
		ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right'
	};
	window.addEventListener('keydown', event => {
		if (!imageViewer.hidden && event.code === 'ArrowRight') { event.preventDefault(); viewerNext(1); return; }
		if (!imageViewer.hidden && event.code === 'ArrowLeft') { event.preventDefault(); viewerNext(-1); return; }
		const direction = keyMap[event.code];
		if (direction) {
			event.preventDefault();
			if (started && !modalOpen && !helpOpen) keyboard.add(direction);
			return;
		}
		if (event.code === 'KeyE' || event.code === 'Enter' || event.code === 'Space') {
			if (event.code === 'Space') event.preventDefault();
			if (!event.repeat) {
				if (!started) startGame();
				else if (!modalOpen && !helpOpen && imageViewer.hidden) interact();
			}
			return;
		}
		if (event.code === 'Escape') {
			if (!imageViewer.hidden) closeViewer();
			else if (modalOpen) closeModal();
			else if (helpOpen) closeHelp();
		}
		if (!imageViewer.hidden && event.code === 'ArrowRight') viewerNext(1);
		if (!imageViewer.hidden && event.code === 'ArrowLeft') viewerNext(-1);
	}, { capture: true });
	window.addEventListener('keyup', event => {
		const direction = keyMap[event.code];
		if (direction) { keyboard.delete(direction); event.preventDefault(); }
	}, { capture: true });
	function clearInputs() {
		keyboard.clear();
		Object.values(touchPointers).forEach(set => set.clear());
	}
	window.addEventListener('blur', clearInputs);
	document.addEventListener('visibilitychange', () => { if (document.hidden) clearInputs(); });

	// Pointer-based D-pad supports holding a direction, including simultaneous diagonal input.
	document.querySelectorAll('[data-dir]').forEach(button => {
		const direction = button.dataset.dir;
		button.addEventListener('pointerdown', event => {
			event.preventDefault();
			if (!started) startGame();
			if (modalOpen || helpOpen) return;
			touchPointers[direction].add(event.pointerId);
			button.classList.add('pressed');
			try { button.setPointerCapture(event.pointerId); } catch (_) { /* Some browsers do not support capture. */ }
		});
		const release = event => {
			touchPointers[direction].delete(event.pointerId);
			if (!touchPointers[direction].size) button.classList.remove('pressed');
		};
		['pointerup', 'pointercancel', 'lostpointercapture'].forEach(type => button.addEventListener(type, release));
	});

	const actionButton = $('touch-action');

	actionButton.addEventListener('click', event => {
		event.preventDefault();
		event.stopPropagation();

		if (!started) {
			startGame();
			return;
		}

		interact();
	});

	actionButton.addEventListener('pointerdown', () => {
		actionButton.classList.add('pressed');
	});

	['pointerup', 'pointercancel', 'pointerleave'].forEach(type => {
		actionButton.addEventListener(type, () => {
			actionButton.classList.remove('pressed');
		});
	});

	// Tap/click an open patch of the map to walk there; keyboard or D-pad takes over immediately.
	canvas.addEventListener('pointerdown', event => {
		if (!started || modalOpen || helpOpen || event.pointerType === 'mouse' && event.button !== 0) return;
		const rect = canvas.getBoundingClientRect();
		const target = { x: camera.x + event.clientX - rect.left, y: camera.y + event.clientY - rect.top };
		if (canStand(target.x, target.y)) { moveTarget = target; }
	});

	$('interaction-hint').addEventListener('click', (event) => {
		event.preventDefault();

		if (!started || modalOpen || helpOpen) return;

		interact();
	});
	$('start-button').addEventListener('click', startGame);
	$('modal-close').addEventListener('click', closeModal);
	$('modal-done').addEventListener('click', closeModal);
	$('modal-layer').addEventListener('click', event => { if (event.target.matches('[data-close-modal]')) closeModal(); });
	$('modal-content').addEventListener('click', event => {
		const galleryButton = event.target.closest('[data-gallery]');
		if (galleryButton) { openViewer(Number(galleryButton.dataset.gallery)); return; }
		const image = event.target.closest('[data-project-image]');
		if (image) openViewer(Number(image.dataset.projectImage));
	});
	viewerClose.addEventListener('click', closeViewer);
	imageViewer.addEventListener('click', event => {
		if (event.target === imageViewer) closeViewer();
		if (event.target.matches('[data-view-prev]')) viewerNext(-1);
		if (event.target.matches('[data-view-next]')) viewerNext(1);
	});
	$('help-open').addEventListener('click', openHelp);
	$('help-close').addEventListener('click', closeHelp);
	$('help-understood').addEventListener('click', closeHelp);
	$('help-layer').addEventListener('click', event => { if (event.target.matches('[data-close-help]')) closeHelp(); });

	const bgm = $('bgm');
	congratsAudio.addEventListener('ended', () => {
		if (resumeBgmAfterCongrats && soundOn) {
			bgm.play().catch(() => { });
		}

		resumeBgmAfterCongrats = false;
	});
	const soundButton = $('sound-toggle');
	bgm.volume = 0.30;
	soundButton.addEventListener('click', async () => {
		if (bgm.paused) {
			try {
				await bgm.play();
				soundButton.textContent = '♫';
				soundButton.style.color = '#9d96ff';
				soundOn = true;
			} catch (error) {
				console.error(error);
			}
		} else {
			bgm.pause();
			soundButton.textContent = '♩';
			soundButton.style.color = '#d4dcff';
			soundOn = false;
		}
	});

	function tick(timestamp) {
		const time = timestamp / 1000;
		const dt = Math.min(.04, Math.max(0, (timestamp - (lastFrame || timestamp)) / 1000));
		lastFrame = timestamp;
		frameNo++;
		movePlayer(dt);
		render(time);
		requestAnimationFrame(tick);
	}

	updateMission();
	drawMinimap();
	requestAnimationFrame(tick);

	// Minimal diagnostics help confirm the game is running without affecting gameplay.
	window.__MCSANS_GAME__ = {
		getState: () => ({ started, x: Math.round(player.x), y: Math.round(player.y), shards: fragments.filter(f => f.got).length, visited: [...visited] }),
		start: startGame,
		move: (direction, enabled = true) => enabled ? keyboard.add(direction) : keyboard.delete(direction),
		interact
	};
})();
