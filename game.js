// Merge Drop - A Suika-style merge game with numbered circles
const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');

// Layout
const GAME_W = 360;
const GAME_H = 600;
const WALL = 12;
const CONTAINER_TOP = 120;
const DANGER_Y = CONTAINER_TOP + 40;
const DROP_Y = 60;

// Physics
const GRAVITY = 0.4;
const FRICTION = 0.99;
const BOUNCE = 0.4;
const DAMPING = 0.98;
const MERGE_DIST_TOLERANCE = 4;
const SETTLE_SPEED = 0.15;

// Colors per value
const COLORS = {
  2: '#FFE0B2', 4: '#FFCC80', 8: '#FFB74D', 16: '#FFA726',
  32: '#FF9800', 64: '#FB8C00', 128: '#F57C00', 256: '#EF6C00',
  512: '#E65100', 1024: '#BF360C', 2048: '#FFD700'
};

// Radius per value
const RADIUS = {
  2: 18, 4: 22, 8: 26, 16: 30, 32: 34, 64: 38,
  128: 42, 256: 46, 512: 50, 1024: 54, 2048: 60
};

// Drop weights: 2 is most common, 4 less, 8 rare
const DROP_VALUES = [2, 2, 2, 2, 2, 4, 4, 4, 8];

// State
let state = 'start'; // start, playing, gameover
let score = 0;
let highScore = parseInt(localStorage.getItem('mergeDropHigh') || '0');
let highestNum = 2;
let circles = [];
let currentVal = 2;
let nextVal = 2;
let aimX = GAME_W / 2;
let isDragging = false;
let canDrop = true;
let dropCooldown = 0;
let dangerFlash = 0;
let dangerActive = false;
let mergeAnimations = [];
let gameOverTimer = 0;

// Scale canvas for device
let scale = 1;
function resize() {
  const maxW = window.innerWidth;
  const maxH = window.innerHeight;
  scale = Math.min(maxW / GAME_W, maxH / GAME_H, 2);
  canvas.width = GAME_W * scale;
  canvas.height = GAME_H * scale;
  ctx.setTransform(scale, 0, 0, scale, 0, 0);
}
window.addEventListener('resize', resize);
resize();

function pickDrop() {
  return DROP_VALUES[Math.floor(Math.random() * DROP_VALUES.length)];
}

function newGame() {
  circles = [];
  score = 0;
  highestNum = 2;
  currentVal = pickDrop();
  nextVal = pickDrop();
  aimX = GAME_W / 2;
  canDrop = true;
  dropCooldown = 0;
  dangerActive = false;
  gameOverTimer = 0;
  mergeAnimations = [];
  state = 'playing';
}

// Circle object
function createCircle(x, y, val) {
  return { x, y, vx: 0, vy: 0, val, r: RADIUS[val] || 20, mergeFlash: 0, settled: false };
}

// Drop the current circle
function drop() {
  if (!canDrop || state !== 'playing') return;
  const r = RADIUS[currentVal];
  const cx = Math.max(WALL + r + 2, Math.min(GAME_W - WALL - r - 2, aimX));
  circles.push(createCircle(cx, CONTAINER_TOP + 2, currentVal));
  currentVal = nextVal;
  nextVal = pickDrop();
  canDrop = false;
  dropCooldown = 30; // frames before next drop
}

// Physics step
function physics() {
  const left = WALL;
  const right = GAME_W - WALL;
  const bottom = GAME_H - WALL;

  for (let c of circles) {
    // Gravity
    c.vy += GRAVITY;
    // Friction
    c.vx *= FRICTION;
    c.vy *= DAMPING;
    // Move
    c.x += c.vx;
    c.y += c.vy;

    // Wall collisions
    if (c.x - c.r < left) { c.x = left + c.r; c.vx = Math.abs(c.vx) * BOUNCE; }
    if (c.x + c.r > right) { c.x = right - c.r; c.vx = -Math.abs(c.vx) * BOUNCE; }
    if (c.y + c.r > bottom) { c.y = bottom - c.r; c.vy = -Math.abs(c.vy) * BOUNCE; }

    // Decay merge flash
    if (c.mergeFlash > 0) c.mergeFlash -= 0.05;
  }

  // Circle-circle collisions
  for (let i = 0; i < circles.length; i++) {
    for (let j = i + 1; j < circles.length; j++) {
      const a = circles[i], b = circles[j];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const dist = Math.sqrt(dx * dx + dy * dy);
      const minDist = a.r + b.r;
      if (dist < minDist && dist > 0.01) {
        const nx = dx / dist;
        const ny = dy / dist;
        const overlap = minDist - dist;
        // Push apart
        a.x -= nx * overlap * 0.5;
        a.y -= ny * overlap * 0.5;
        b.x += nx * overlap * 0.5;
        b.y += ny * overlap * 0.5;
        // Velocity exchange with bounce
        const relVx = a.vx - b.vx;
        const relVy = a.vy - b.vy;
        const dot = relVx * nx + relVy * ny;
        if (dot > 0) {
          const impulse = dot * (1 + BOUNCE * 0.5);
          a.vx -= impulse * nx * 0.5;
          a.vy -= impulse * ny * 0.5;
          b.vx += impulse * nx * 0.5;
          b.vy += impulse * ny * 0.5;
        }
      }
    }
  }
}

// Merge same-value touching circles
function mergeStep() {
  let merged = false;
  for (let i = 0; i < circles.length; i++) {
    for (let j = i + 1; j < circles.length; j++) {
      const a = circles[i], b = circles[j];
      if (a.val !== b.val) continue;
      if (a.val >= 2048) continue;
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const dist = Math.sqrt(dx * dx + dy * dy);
      if (dist < a.r + b.r + MERGE_DIST_TOLERANCE) {
        const newVal = a.val * 2;
        const newR = RADIUS[newVal] || 60;
        const mx = (a.x + b.x) / 2;
        const my = (a.y + b.y) / 2;
        const nc = createCircle(mx, my, newVal);
        nc.r = newR;
        nc.vx = (a.vx + b.vx) * 0.3;
        nc.vy = (a.vy + b.vy) * 0.3;
        nc.mergeFlash = 1.0;
        // Merge animation
        mergeAnimations.push({ x: mx, y: my, r: newR, t: 1.0 });
        // Score
        score += newVal;
        if (newVal > highestNum) highestNum = newVal;
        // Remove old, add new
        circles.splice(j, 1);
        circles.splice(i, 1);
        circles.push(nc);
        merged = true;
        break;
      }
    }
    if (merged) break;
  }
  return merged;
}

// Check game over: any settled circle above danger line
function checkGameOver() {
  dangerActive = false;
  for (let c of circles) {
    const speed = Math.abs(c.vx) + Math.abs(c.vy);
    if (c.y - c.r < DANGER_Y + 10) {
      dangerActive = true;
      if (c.y - c.r < DANGER_Y && speed < SETTLE_SPEED) {
        gameOverTimer++;
        if (gameOverTimer > 60) {
          state = 'gameover';
          if (score > highScore) {
            highScore = score;
            localStorage.setItem('mergeDropHigh', String(highScore));
          }
          return;
        }
      }
    }
  }
  if (!dangerActive) gameOverTimer = 0;
}

// Drawing
function drawContainer() {
  ctx.fillStyle = '#333';
  // Left wall
  ctx.fillRect(0, CONTAINER_TOP, WALL, GAME_H - CONTAINER_TOP);
  // Right wall
  ctx.fillRect(GAME_W - WALL, CONTAINER_TOP, WALL, GAME_H - CONTAINER_TOP);
  // Bottom
  ctx.fillRect(0, GAME_H - WALL, GAME_W, WALL);
}

function drawDangerLine() {
  dangerFlash += 0.06;
  const alpha = dangerActive ? 0.4 + Math.sin(dangerFlash * 4) * 0.3 : 0.15;
  ctx.strokeStyle = `rgba(255, 60, 60, ${alpha})`;
  ctx.lineWidth = 2;
  ctx.setLineDash([8, 6]);
  ctx.beginPath();
  ctx.moveTo(WALL, DANGER_Y);
  ctx.lineTo(GAME_W - WALL, DANGER_Y);
  ctx.stroke();
  ctx.setLineDash([]);
}

function drawCircle(c) {
  const color = COLORS[c.val] || '#FFF';
  ctx.save();
  // Shadow
  ctx.shadowColor = 'rgba(0,0,0,0.3)';
  ctx.shadowBlur = 6;
  ctx.shadowOffsetY = 2;

  // Merge flash scale
  let s = 1;
  if (c.mergeFlash > 0) {
    s = 1 + c.mergeFlash * 0.25;
  }

  ctx.beginPath();
  ctx.arc(c.x, c.y, c.r * s, 0, Math.PI * 2);
  // Fill with flash brightness
  if (c.mergeFlash > 0) {
    ctx.fillStyle = '#FFF';
    ctx.fill();
    ctx.globalAlpha = 1 - c.mergeFlash * 0.6;
  }
  ctx.fillStyle = color;
  ctx.fill();
  ctx.globalAlpha = 1;
  ctx.shadowColor = 'transparent';

  // Border
  ctx.strokeStyle = 'rgba(0,0,0,0.15)';
  ctx.lineWidth = 2;
  ctx.stroke();

  // Number text
  ctx.fillStyle = c.val >= 512 ? '#FFF' : '#333';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const fontSize = c.r * (c.val >= 1024 ? 0.55 : 0.7);
  ctx.font = `bold ${fontSize}px 'Segoe UI', sans-serif`;
  ctx.fillText(c.val, c.x, c.y + 1);
  ctx.restore();
}

function drawMergeAnimations() {
  for (let i = mergeAnimations.length - 1; i >= 0; i--) {
    const a = mergeAnimations[i];
    a.t -= 0.04;
    if (a.t <= 0) { mergeAnimations.splice(i, 1); continue; }
    ctx.beginPath();
    ctx.arc(a.x, a.y, a.r * (1 + (1 - a.t) * 0.5), 0, Math.PI * 2);
    ctx.strokeStyle = `rgba(255, 255, 255, ${a.t * 0.5})`;
    ctx.lineWidth = 3;
    ctx.stroke();
  }
}

function drawAimGuide() {
  if (!canDrop) return;
  const r = RADIUS[currentVal];
  const cx = Math.max(WALL + r + 2, Math.min(GAME_W - WALL - r - 2, aimX));
  // Guide line
  ctx.strokeStyle = 'rgba(255,255,255,0.12)';
  ctx.lineWidth = 1;
  ctx.setLineDash([4, 4]);
  ctx.beginPath();
  ctx.moveTo(cx, DROP_Y + r);
  ctx.lineTo(cx, GAME_H - WALL);
  ctx.stroke();
  ctx.setLineDash([]);
  // Preview circle at aim position
  const previewCircle = { x: cx, y: DROP_Y, val: currentVal, r, mergeFlash: 0 };
  drawCircle(previewCircle);
}

function drawNextPreview() {
  const nx = GAME_W - 50;
  const ny = 30;
  ctx.fillStyle = 'rgba(255,255,255,0.4)';
  ctx.font = '12px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('NEXT', nx, ny - 16);
  const pc = { x: nx, y: ny + 4, val: nextVal, r: RADIUS[nextVal] * 0.6, mergeFlash: 0 };
  drawCircle(pc);
}

function drawScore() {
  ctx.fillStyle = '#FFF';
  ctx.font = 'bold 20px sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText(score, WALL + 8, 28);
  ctx.fillStyle = 'rgba(255,255,255,0.35)';
  ctx.font = '12px sans-serif';
  ctx.fillText('BEST: ' + highScore, WALL + 8, 48);
}

function drawStartScreen() {
  ctx.fillStyle = '#1a1a2e';
  ctx.fillRect(0, 0, GAME_W, GAME_H);

  // Title
  ctx.fillStyle = '#FF9800';
  ctx.font = 'bold 48px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('MERGE', GAME_W / 2, GAME_H / 2 - 60);
  ctx.fillStyle = '#FFD700';
  ctx.fillText('DROP', GAME_W / 2, GAME_H / 2 - 10);

  // Decorative circles
  const decor = [
    { x: 80, y: 200, val: 2 }, { x: 280, y: 180, val: 4 },
    { x: 160, y: 160, val: 8 }, { x: 220, y: 420, val: 16 },
    { x: 100, y: 440, val: 32 }, { x: 300, y: 400, val: 64 },
  ];
  for (const d of decor) {
    ctx.globalAlpha = 0.25;
    drawCircle({ x: d.x, y: d.y, val: d.val, r: RADIUS[d.val] * 0.7, mergeFlash: 0 });
    ctx.globalAlpha = 1;
  }

  // Play button
  const bx = GAME_W / 2 - 70, by = GAME_H / 2 + 40, bw = 140, bh = 50;
  ctx.fillStyle = '#FF9800';
  ctx.beginPath();
  ctx.roundRect(bx, by, bw, bh, 12);
  ctx.fill();
  ctx.fillStyle = '#1a1a2e';
  ctx.font = 'bold 22px sans-serif';
  ctx.fillText('PLAY', GAME_W / 2, by + 32);

  // High score
  if (highScore > 0) {
    ctx.fillStyle = 'rgba(255,255,255,0.4)';
    ctx.font = '14px sans-serif';
    ctx.fillText('High Score: ' + highScore, GAME_W / 2, by + 80);
  }
}

function drawGameOver() {
  ctx.fillStyle = 'rgba(0, 0, 0, 0.65)';
  ctx.fillRect(0, 0, GAME_W, GAME_H);

  ctx.fillStyle = '#FF5252';
  ctx.font = 'bold 36px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('GAME OVER', GAME_W / 2, GAME_H / 2 - 60);

  ctx.fillStyle = '#FFF';
  ctx.font = '20px sans-serif';
  ctx.fillText('Score: ' + score, GAME_W / 2, GAME_H / 2 - 15);

  ctx.fillStyle = '#FFD700';
  ctx.font = '16px sans-serif';
  ctx.fillText('Highest: ' + highestNum, GAME_W / 2, GAME_H / 2 + 15);

  if (score >= highScore && score > 0) {
    ctx.fillStyle = '#FFD700';
    ctx.font = 'bold 14px sans-serif';
    ctx.fillText('NEW HIGH SCORE!', GAME_W / 2, GAME_H / 2 + 42);
  }

  // Retry button
  const bx = GAME_W / 2 - 70, by = GAME_H / 2 + 60, bw = 140, bh = 50;
  ctx.fillStyle = '#FF9800';
  ctx.beginPath();
  ctx.roundRect(bx, by, bw, bh, 12);
  ctx.fill();
  ctx.fillStyle = '#1a1a2e';
  ctx.font = 'bold 20px sans-serif';
  ctx.fillText('RETRY', GAME_W / 2, by + 32);
}

// Input handling
function getPos(e) {
  const rect = canvas.getBoundingClientRect();
  const touch = e.touches ? e.touches[0] : e;
  return {
    x: (touch.clientX - rect.left) / scale,
    y: (touch.clientY - rect.top) / scale
  };
}

function handleStart(e) {
  e.preventDefault();
  const pos = getPos(e);
  if (state === 'start') {
    // Check play button
    const bx = GAME_W / 2 - 70, by = GAME_H / 2 + 40, bw = 140, bh = 50;
    if (pos.x >= bx && pos.x <= bx + bw && pos.y >= by && pos.y <= by + bh) {
      newGame();
    }
    return;
  }
  if (state === 'gameover') {
    const bx = GAME_W / 2 - 70, by = GAME_H / 2 + 60, bw = 140, bh = 50;
    if (pos.x >= bx && pos.x <= bx + bw && pos.y >= by && pos.y <= by + bh) {
      newGame();
    }
    return;
  }
  if (state === 'playing') {
    isDragging = true;
    aimX = pos.x;
  }
}

function handleMove(e) {
  e.preventDefault();
  if (!isDragging || state !== 'playing') return;
  const pos = getPos(e);
  aimX = pos.x;
}

function handleEnd(e) {
  e.preventDefault();
  if (isDragging && state === 'playing') {
    drop();
  }
  isDragging = false;
}

canvas.addEventListener('mousedown', handleStart);
canvas.addEventListener('mousemove', handleMove);
canvas.addEventListener('mouseup', handleEnd);
canvas.addEventListener('touchstart', handleStart, { passive: false });
canvas.addEventListener('touchmove', handleMove, { passive: false });
canvas.addEventListener('touchend', handleEnd, { passive: false });

// Main loop
function update() {
  if (state !== 'playing') return;

  // Drop cooldown
  if (!canDrop) {
    dropCooldown--;
    if (dropCooldown <= 0) canDrop = true;
  }

  // Physics
  physics();

  // Merges (chain)
  let merges = 0;
  while (mergeStep() && merges < 10) merges++;

  // Game over check
  checkGameOver();
}

function draw() {
  ctx.clearRect(0, 0, GAME_W, GAME_H);

  if (state === 'start') {
    drawStartScreen();
    return;
  }

  // Background
  ctx.fillStyle = '#1a1a2e';
  ctx.fillRect(0, 0, GAME_W, GAME_H);

  drawContainer();
  drawDangerLine();

  // Clip circles to container area
  ctx.save();
  ctx.beginPath();
  ctx.rect(WALL, CONTAINER_TOP - 60, GAME_W - WALL * 2, GAME_H - CONTAINER_TOP + 60 - WALL);
  ctx.clip();
  for (const c of circles) drawCircle(c);
  drawMergeAnimations();
  ctx.restore();

  drawAimGuide();
  drawNextPreview();
  drawScore();

  if (state === 'gameover') drawGameOver();
}

function loop() {
  update();
  draw();
  requestAnimationFrame(loop);
}

loop();
