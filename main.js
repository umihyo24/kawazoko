'use strict';

const ASSETS = {
  images: {
    background: 'assets/images/river-bg.png',
    crayfish: 'assets/images/crayfish.png',
    food: 'assets/images/food.png',
    fish: 'assets/images/fish.png',
    trash: 'assets/images/trash.png',
  },
};

const CONFIG = {
  canvas: { width: 960, height: 540 },
  timeLimit: 60,
  targetScore: 20,
  startHP: 3,
  player: { width: 84, height: 56, speed: 320 },
  food: { size: 30, spawnInterval: 0.7, speedMin: 30, speedMax: 90, score: 1 },
  fish: { width: 86, height: 44, spawnInterval: 1.6, speedMin: 160, speedMax: 240 },
  trash: { width: 48, height: 48, spawnInterval: 2.1, speedMin: 100, speedMax: 180 },
  hazardDamageCooldown: 0.8,
};

const dom = createDOM();
const ctx = dom.canvas.getContext('2d');
const images = loadImages(ASSETS.images);

const gameState = {
  phase: 'start',
  score: 0,
  hp: CONFIG.startHP,
  timeLeft: CONFIG.timeLimit,
  targetScore: CONFIG.targetScore,
  elapsed: 0,
  player: {
    x: CONFIG.canvas.width / 2 - CONFIG.player.width / 2,
    y: CONFIG.canvas.height - CONFIG.player.height - 30,
    w: CONFIG.player.width,
    h: CONFIG.player.height,
  },
  foods: [],
  fish: [],
  trash: [],
  keys: {},
  spawnTimers: { food: 0, fish: 0, trash: 0 },
  lastHazardHit: -999,
  result: { win: false, message: '' },
};

bindEvents();
setHUD();
requestAnimationFrame(loop);

function createDOM() {
  return {
    canvas: document.getElementById('gameCanvas'),
    startScreen: document.getElementById('startScreen'),
    gameOverScreen: document.getElementById('gameOverScreen'),
    startBtn: document.getElementById('startBtn'),
    restartBtn: document.getElementById('restartBtn'),
    scoreValue: document.getElementById('scoreValue'),
    hpValue: document.getElementById('hpValue'),
    timeValue: document.getElementById('timeValue'),
    targetValue: document.getElementById('targetValue'),
    resultTitle: document.getElementById('resultTitle'),
    resultMessage: document.getElementById('resultMessage'),
    finalScore: document.getElementById('finalScore'),
  };
}

function createImageRecord(src) {
  const img = new Image();
  const record = { img, loaded: false, failed: false, src };
  img.onload = () => { record.loaded = true; };
  img.onerror = () => { record.failed = true; };
  img.src = src;
  return record;
}

function loadImages(map) {
  return Object.fromEntries(Object.entries(map).map(([key, src]) => [key, createImageRecord(src)]));
}

function bindEvents() {
  dom.startBtn.addEventListener('click', startGame);
  dom.restartBtn.addEventListener('click', startGame);
  window.addEventListener('keydown', (e) => { gameState.keys[e.key.toLowerCase()] = true; });
  window.addEventListener('keyup', (e) => { gameState.keys[e.key.toLowerCase()] = false; });
}

function startGame() {
  gameState.phase = 'playing';
  gameState.score = 0;
  gameState.hp = CONFIG.startHP;
  gameState.timeLeft = CONFIG.timeLimit;
  gameState.elapsed = 0;
  gameState.foods = [];
  gameState.fish = [];
  gameState.trash = [];
  gameState.spawnTimers = { food: 0, fish: 0, trash: 0 };
  gameState.lastHazardHit = -999;
  gameState.result = { win: false, message: '' };
  gameState.player.x = CONFIG.canvas.width / 2 - CONFIG.player.width / 2;
  gameState.player.y = CONFIG.canvas.height - CONFIG.player.height - 30;
  showStart(false);
  showGameOver(false);
  setHUD();
}

function loop(timestamp) {
  loop.lastTime = loop.lastTime || timestamp;
  const dt = Math.min((timestamp - loop.lastTime) / 1000, 0.033);
  loop.lastTime = timestamp;
  update(dt);
  render();
  requestAnimationFrame(loop);
}

function update(dt) {
  if (gameState.phase !== 'playing') return;
  gameState.elapsed += dt;
  gameState.timeLeft = Math.max(0, CONFIG.timeLimit - gameState.elapsed);

  updatePlayer(dt);
  updateSpawns(dt);
  updateEntities(dt);
  handleCollisions();
  cleanupArrays();
  checkGameEnd();
  setHUD();
}

function updatePlayer(dt) {
  const moveX = (isDown('arrowright') || isDown('d')) - (isDown('arrowleft') || isDown('a'));
  const moveY = (isDown('arrowdown') || isDown('s')) - (isDown('arrowup') || isDown('w'));
  const p = gameState.player;
  p.x += moveX * CONFIG.player.speed * dt;
  p.y += moveY * CONFIG.player.speed * dt;
  p.x = clamp(p.x, 0, CONFIG.canvas.width - p.w);
  p.y = clamp(p.y, 0, CONFIG.canvas.height - p.h);
}

function updateSpawns(dt) {
  gameState.spawnTimers.food += dt;
  gameState.spawnTimers.fish += dt;
  gameState.spawnTimers.trash += dt;

  if (gameState.spawnTimers.food >= CONFIG.food.spawnInterval) {
    gameState.spawnTimers.food = 0;
    gameState.foods.push(spawnFood());
  }
  if (gameState.spawnTimers.fish >= CONFIG.fish.spawnInterval) {
    gameState.spawnTimers.fish = 0;
    gameState.fish.push(spawnHazard('fish'));
  }
  if (gameState.spawnTimers.trash >= CONFIG.trash.spawnInterval) {
    gameState.spawnTimers.trash = 0;
    gameState.trash.push(spawnHazard('trash'));
  }
}

function updateEntities(dt) {
  gameState.foods.forEach((f) => { f.y += f.vy * dt; });
  gameState.fish.forEach((h) => { h.x += h.vx * dt; });
  gameState.trash.forEach((h) => { h.x += h.vx * dt; h.y += h.vy * dt; });
}

function handleCollisions() {
  const player = rectFrom(gameState.player);

  gameState.foods.forEach((f) => {
    if (!f.collected && overlaps(player, rectFrom(f))) {
      f.collected = true;
      gameState.score += CONFIG.food.score;
    }
  });

  const hitFish = gameState.fish.some((h) => overlaps(player, rectFrom(h)));
  const hitTrash = gameState.trash.some((h) => overlaps(player, rectFrom(h)));
  const hitHazard = hitFish || hitTrash;
  const canDamage = gameState.elapsed - gameState.lastHazardHit >= CONFIG.hazardDamageCooldown;

  if (hitHazard && canDamage) {
    gameState.hp = Math.max(0, gameState.hp - 1);
    gameState.lastHazardHit = gameState.elapsed;
  }
}

function cleanupArrays() {
  gameState.foods = gameState.foods.filter((f) => !f.collected && f.y <= CONFIG.canvas.height + f.h);
  gameState.fish = gameState.fish.filter((h) => h.x + h.w >= 0 && h.x <= CONFIG.canvas.width + h.w);
  gameState.trash = gameState.trash.filter((h) => h.x + h.w >= 0 && h.x <= CONFIG.canvas.width + h.w && h.y <= CONFIG.canvas.height + h.h);
}

function checkGameEnd() {
  if (gameState.score >= gameState.targetScore) {
    endGame(true, '目標達成！川の底で大成功！');
    return;
  }
  if (gameState.hp <= 0) {
    endGame(false, 'HPがなくなりました…');
    return;
  }
  if (gameState.timeLeft <= 0) {
    endGame(false, '時間切れ。次はもっと集めよう！');
  }
}

function endGame(win, message) {
  gameState.phase = 'gameover';
  gameState.result = { win, message };
  showGameOver(true);
  dom.resultTitle.textContent = win ? '🎉 WIN' : '💀 LOSE';
  dom.resultMessage.textContent = message;
  dom.finalScore.textContent = String(gameState.score);
}

function render() {
  clearCanvas();
  drawBackground();
  drawFoods();
  drawHazards();
  drawPlayer();
  if (gameState.phase === 'start') drawCenterText('STARTボタンで開始');
}

function clearCanvas() { ctx.clearRect(0, 0, CONFIG.canvas.width, CONFIG.canvas.height); }
function drawBackground() { drawSprite('background', 0, 0, CONFIG.canvas.width, CONFIG.canvas.height, '#0a4e66', 'RIVER'); }
function drawPlayer() { const p = gameState.player; drawSprite('crayfish', p.x, p.y, p.w, p.h, '#db4a1c', 'CRAY'); }
function drawFoods() { gameState.foods.forEach((f) => drawSprite('food', f.x, f.y, f.w, f.h, '#f6c453', 'FOOD')); }
function drawHazards() {
  gameState.fish.forEach((h) => drawSprite('fish', h.x, h.y, h.w, h.h, '#748ea5', 'FISH'));
  gameState.trash.forEach((h) => drawSprite('trash', h.x, h.y, h.w, h.h, '#a7c3ca', 'TRASH'));
}

function drawSprite(key, x, y, w, h, fallbackColor, label) {
  const record = images[key];
  if (record && record.loaded && !record.failed) {
    ctx.drawImage(record.img, x, y, w, h);
    return;
  }
  ctx.fillStyle = fallbackColor;
  ctx.fillRect(x, y, w, h);
  ctx.strokeStyle = 'rgba(255,255,255,0.8)';
  ctx.strokeRect(x, y, w, h);
  ctx.fillStyle = '#041219';
  ctx.font = 'bold 12px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(label, x + w / 2, y + h / 2 + 4);
}

function drawCenterText(text) {
  ctx.fillStyle = 'rgba(0,0,0,0.45)';
  ctx.fillRect(260, 235, 440, 70);
  ctx.fillStyle = '#fff';
  ctx.font = 'bold 28px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(text, CONFIG.canvas.width / 2, CONFIG.canvas.height / 2 + 10);
}

function spawnFood() {
  const size = CONFIG.food.size;
  return {
    x: randomRange(20, CONFIG.canvas.width - size - 20),
    y: -size,
    w: size,
    h: size,
    vy: randomRange(CONFIG.food.speedMin, CONFIG.food.speedMax),
    collected: false,
  };
}

function spawnHazard(type) {
  const settings = CONFIG[type];
  const fromLeft = Math.random() < 0.5;
  const y = randomRange(70, CONFIG.canvas.height - settings.height - 20);
  const vxAbs = randomRange(settings.speedMin, settings.speedMax);
  return {
    x: fromLeft ? -settings.width : CONFIG.canvas.width + settings.width,
    y,
    w: settings.width,
    h: settings.height,
    vx: fromLeft ? vxAbs : -vxAbs,
    vy: type === 'trash' ? randomRange(-20, 25) : 0,
  };
}

function setHUD() {
  dom.scoreValue.textContent = String(gameState.score);
  dom.hpValue.textContent = String(gameState.hp);
  dom.timeValue.textContent = gameState.timeLeft.toFixed(1);
  dom.targetValue.textContent = String(gameState.targetScore);
}

function showStart(show) { dom.startScreen.classList.toggle('active', show); }
function showGameOver(show) { dom.gameOverScreen.classList.toggle('active', show); }
function isDown(key) { return !!gameState.keys[key]; }
function clamp(v, min, max) { return Math.max(min, Math.min(max, v)); }
function randomRange(min, max) { return Math.random() * (max - min) + min; }
function overlaps(a, b) { return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y; }
function rectFrom(entity) { return { x: entity.x, y: entity.y, w: entity.w, h: entity.h }; }
