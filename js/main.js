// Game flow: menu -> countdown -> race -> (fight) -> results. Connects every part.
import { createWorld } from './scene.js';
import { createSplash } from './boat.js';
import { Race } from './race.js';
import { Fight } from './fight.js';
import { Input } from './input.js';
import { createUI } from './ui.js';
import { sfx, setMuted, unlockAudio } from './audio.js';
import { DISTANCES, PADDLE, addRecord, cleanName, clamp, sanitizeRecords } from './rules.js';

const STORE_KEY = 'rowing.v1';
const STEP = 1 / 60;

// A touch device can have a gyroscope. A desktop browser asks for nothing and uses the keyboard.
const coarse = (window.matchMedia?.('(any-pointer: coarse)').matches ?? false) || navigator.maxTouchPoints > 0;

// ---------------------------------------------------------------- saved data
function load() {
  let raw = null;
  try {
    raw = JSON.parse(localStorage.getItem(STORE_KEY));
  } catch {
    /* no saved data, or it is broken: use the defaults */
  }
  const s = raw?.settings ?? {};
  return {
    settings: {
      control: s.control === 'buttons' || s.control === 'motion' ? s.control : coarse ? 'motion' : 'buttons',
      distance: DISTANCES.includes(s.distance) ? s.distance : 100,
      side: s.side === 'R' ? 'R' : 'L',
      cm: Number.isFinite(s.cm) ? clamp(Math.round(s.cm / 5) * 5, PADDLE.min, PADDLE.max) : PADDLE.base,
      name: typeof s.name === 'string' && s.name.trim() ? cleanName(s.name) : '',
    },
    muted: raw?.muted === true,
    records: sanitizeRecords(raw?.records),
  };
}

const saved = load();
let settings = saved.settings;
let muted = saved.muted;
let records = saved.records;

function save() {
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify({ settings, muted, records }));
    return true;
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------- parts
let world;
let race;
let fight;
const input = new Input();
let mode = 'menu'; // menu | play | results
let paused = false;
let fighting = false;
let clock = 0;


const ui = createUI({
  settings(s) {
    settings = s;
    save();
    showControlNote();
    if (mode === 'menu') race.showcase(settings.distance, settings.side, settings.cm);
  },
  start: onStart,
  openRecords: () => ui.showRecords(records, settings.distance),
  recordsTab: (d) => ui.showRecords(records, d),
  closeRecords() {
    ui.showOverlay(null);
    ui.focusStart();
  },
  mute() {
    muted = !muted;
    setMuted(muted);
    ui.setMuted(muted);
    save();
  },
  stroke: () => input.emit({ type: 'stroke', power: 0.85 }),
  block: (down) => input.emit({ type: 'block', down }),
  pause,
  resume,
  quit: () => showMenu(),
  again: () => startRace(),
  toMenu: () => showMenu(),
});

try {
  world = createWorld(document.getElementById('stage'));
} catch (err) {
  console.error('WebGL setup failed', err);
  ui.fatal('無法顯示 3D 畫面', '這個瀏覽器或裝置不支援 WebGL。請改用最新版的 Chrome、Safari 或 Edge 再試一次。');
  throw err;
}

const splash = createSplash(world.scene);
race = new Race(world, splash);
fight = new Fight(world);
setMuted(muted);
ui.applySettings(settings, muted);

// ---------------------------------------------------------------- flow
function showMenu() {
  keepAwake(false);
  mode = 'menu';
  paused = false;
  fighting = false;
  input.enabled = false;
  ui.hideBanner();
  ui.showOverlay(null);
  race.showcase(settings.distance, settings.side, settings.cm);
  ui.showScreen('menu');
  ui.focusStart();
}

async function onStart() {
  unlockAudio();
  settings = ui.readSettings();
  save();
  // Ask for the gyroscope inside this tap. iOS only shows its prompt after a tap.
  let motion;
  if (coarse && settings.control === 'motion') {
    motion = input.enableMotion();
  } else {
    input.disableMotion(); // the button mode: a swing must not count as a stroke
    motion = 'off';
  }
  startRace();
  reflectMotion(await motion);
}

/** What to tell the player about the controls. It follows the chosen mode and the sensor result. */
function hints() {
  const swing = coarse && settings.control === 'motion' && input.motion !== 'denied' && input.motion !== 'unsupported';
  if (swing) return { stroke: '前後揮動手機划槳', fight: '揮動手機攻擊 · 按住「防禦」減傷' };
  if (coarse) return { stroke: '點「划」按鈕划槳', fight: '點「攻擊」鈕 · 按住「防禦」減傷' };
  return { stroke: '按空白鍵划槳', fight: '空白鍵攻擊 · 按住 Shift 防禦' };
}

/** The note in the menu, for the chosen mode. */
function showControlNote() {
  ui.showControlGroup(coarse);
  if (!coarse) {
    ui.setMotionNote('電腦玩家：空白鍵或 Enter 划槳 / 攻擊，Shift 或 B 防禦，Esc 暫停。');
    return;
  }
  const motion = settings.control === 'motion';
  ui.setControlHint(motion ? '前後揮動手機划槳。需要允許「動作與方向」。' : '點畫面上的「划」按鈕划槳。');
  ui.setMotionNote(motion ? '建議橫向握持手機。' : '建議橫向握持手機，用拇指點「划」。');
}

function reflectMotion(state) {
  ui.setPadVisible(state !== 'active');
  ui.setFightHint(hints().fight);
  if (state === 'active') {
    ui.setMotionNote('手機感應器已啟用。前後揮動手機就能划槳。');
  } else if (!coarse || state === 'off') {
    return; // the keyboard or the button is the choice, so there is nothing to report
  } else if (state === 'denied') {
    ui.alertBox('無法使用手機感應器：沒有取得「動作與方向」權限。請在瀏覽器設定允許後重新整理頁面。現在可以點「划」按鈕划槳。');
  } else if (!window.isSecureContext) {
    ui.alertBox('這個網址不是 https，手機瀏覽器會封鎖感應器。請改用 https:// 開啟，或先點「划」按鈕划槳。', 'info');
  } else {
    ui.alertBox('沒有偵測到手機感應器，這台裝置可能沒有陀螺儀。請點「划」按鈕划槳。', 'info');
  }
}

function startRace() {
  mode = 'play';
  paused = false;
  fighting = false;
  clock = 0;
  race.start({ distance: settings.distance, side: settings.side, cm: settings.cm, partnerCm: 100 + Math.round(Math.random() * 3) * 5 });
  ui.buildDots(race.hud().dots);
  ui.showScreen('hud');
  ui.showOverlay(null);
  ui.setPadVisible(input.motion !== 'active');
  input.enabled = true;
  keepAwake(true);
}

// Swinging a phone means no touches, so the screen could sleep. Ask the browser to keep it on.
let wakeLock = null;
async function keepAwake(on) {
  try {
    if (on && !wakeLock && navigator.wakeLock) {
      wakeLock = await navigator.wakeLock.request('screen');
      wakeLock.addEventListener('release', () => (wakeLock = null));
    } else if (!on && wakeLock) {
      await wakeLock.release();
    }
  } catch {
    /* not allowed here (for example, low battery): the game still works */
  }
}

function pause() {
  if (mode !== 'play' || paused) return;
  paused = true;
  input.enabled = false;
  ui.showOverlay('pause');
}

function resume() {
  if (!paused) return;
  paused = false;
  input.enabled = true;
  ui.showOverlay(null);
}

document.addEventListener('visibilitychange', () => {
  if (document.hidden) pause();
  else if (mode === 'play') keepAwake(true);
});
window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && mode === 'play' && !paused) pause();
});

input.subscribe((action) => {
  if (paused || mode !== 'play') return;
  if (fighting) fight.input(action);
  else if (action.type === 'stroke') race.stroke(action.power);
});

// ---------------------------------------------------------------- race events
const vibrate = (pattern) => navigator.vibrate?.(pattern);

race.on = (type, data) => {
  switch (type) {
    case 'count':
      ui.banner({ main: String(data), sub: hints().stroke, kind: 'count' });
      sfx.tick();
      break;
    case 'go':
      ui.banner({ main: '划！', kind: 'count' });
      sfx.go();
      setTimeout(() => race.phase === 'run' && ui.hideBanner(), 700);
      break;
    case 'stroke':
      sfx.splash(data.strength);
      ui.pulsePad();
      vibrate(10);
      break;
    case 'wall':
      sfx.block();
      world.shake(0.12);
      break;
    case 'collision':
      startFight(data);
      break;
    case 'playerFinish':
      ui.banner({ main: '終點！', sub: '衝線完成' });
      sfx.win();
      break;
    case 'finish':
      finishRace(data);
      break;
  }
};

function finishRace(res) {
  input.enabled = false;
  ui.hideBanner();
  const entry = { name: cleanName(settings.name), time: res.time, date: new Date().toISOString().slice(0, 10), cm: res.cm, side: res.side };
  const prevBest = records[res.distance][0]?.time ?? null;
  const out = addRecord(records, res.distance, entry);
  records = out.records;
  mode = 'results';
  ui.showResults(res, { prevBest, rank: out.rank, saved: save() });
}

// ---------------------------------------------------------------- fight events
function toScreen(point) {
  const p = point.clone().project(world.camera);
  return { x: (p.x * 0.5 + 0.5) * window.innerWidth, y: (-p.y * 0.5 + 0.5) * window.innerHeight };
}

function startFight(rival) {
  fighting = true;
  fight.start(race, rival, cleanName(settings.name) === '玩家' ? '你' : cleanName(settings.name));
}

fight.on = (type, data) => {
  switch (type) {
    case 'intro':
      ui.banner({ main: 'FIGHTING!', sub: '撞船了！', kind: 'red' });
      ui.buildFight(fight.hud());
      ui.showScreen('fight');
      sfx.bump();
      setTimeout(sfx.fight, 250);
      world.shake(0.45);
      vibrate([60, 40, 60]);
      break;
    case 'ready':
      ui.banner({ main: '戰鬥開始！', kind: 'red' });
      break;
    case 'active':
      ui.hideBanner();
      break;
    case 'swing':
      sfx.swing();
      break;
    case 'hit': {
      const { x, y } = toScreen(data.point);
      ui.floater(x, y, data.blocked ? `擋住 -${Math.round(data.dmg)}` : `-${Math.round(data.dmg)}`, data.blocked ? 'blocked' : '');
      (data.blocked ? sfx.block : sfx.hit)();
      if (data.target.human) vibrate(data.blocked ? 15 : 40);
      break;
    }
    case 'ko': {
      const { x, y } = toScreen(data.point);
      ui.floater(x, y, 'KO!', 'ko');
      sfx.ko();
      break;
    }
    case 'over':
      ui.banner({
        main: data.playerWon ? 'YOU WIN!' : 'YOU LOSE',
        sub: data.timeout ? '時間到，以剩餘血量判定' : data.playerWon ? '對手落水了！' : '你的船員落水了…',
        kind: 'red',
      });
      (data.playerWon ? sfx.win : sfx.lose)();
      break;
    case 'end':
      fighting = false;
      ui.hideBanner();
      race.endFight(fight.rival, data.playerWon);
      ui.showScreen('hud');
      break;
  }
};

// ---------------------------------------------------------------- loop
function step() {
  if (mode === 'results') {
    race.update(STEP); // the boats keep drifting behind the results
  } else if (mode === 'play' && !paused) {
    if (fighting) fight.update(STEP, clock);
    else race.update(STEP);
  } else if (mode === 'menu') {
    race.update(STEP);
  }
}

let last = performance.now();
let acc = 0;
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  clock += dt;
  if (!paused) {
    acc += dt;
    while (acc >= STEP) {
      step();
      acc -= STEP;
    }
    splash.update(dt);
  }

  race.place(clock);
  const cam = fighting ? fight.cameraFor() : mode === 'menu' ? race.cameraFor(dt, 'orbit', clock) : race.cameraFor(dt, 'chase');
  world.setCamera(cam.pos, cam.look, cam.opts);
  world.update(dt, clock);

  if (mode === 'play' && !paused) {
    if (fighting && fight.phase !== 'none') ui.updateFight(fight.hud());
    else ui.updateHud(race.hud());
  }
  world.render();
}

// ---------------------------------------------------------------- start
showControlNote();
showMenu();
requestAnimationFrame(frame);

// Exposed so a test can drive the game. Nothing in the page uses it.
export const game = { race, fight, ui, input, world, get mode() { return mode; } };
