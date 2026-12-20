// All DOM work: menu, race display, fight display, results, records, alerts.
// Text from storage or the player is always set with textContent, never as HTML.
import { PADDLE, formatTime, paddleStats } from './rules.js';

const $ = (id) => document.getElementById(id);
const NS = 'http://www.w3.org/2000/svg';
const MAX_KMH = 30;
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

function svg(tag, attrs, text) {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  if (text != null) e.textContent = text;
  return e;
}

function h(tag, className, text) {
  const e = document.createElement(tag);
  if (className) e.className = className;
  if (text != null) e.textContent = text;
  return e;
}

export function createUI(on) {
  const screens = { menu: $('menu'), hud: $('hud'), fight: $('fightHud'), results: $('results') };
  const overlays = { records: $('records'), pause: $('pause') };

  // ---------------------------------------------------------------- gauge and track (built once)
  const ticks = $('gaugeTicks');
  for (let i = 0; i <= 6; i++) {
    const a = ((-120 + 240 * (i / 6)) * Math.PI) / 180;
    const x = (r) => (100 + r * Math.sin(a)).toFixed(2);
    const y = (r) => (86 - r * Math.cos(a)).toFixed(2);
    ticks.append(svg('line', { class: 'g-tick', x1: x(56), y1: y(56), x2: x(63), y2: y(63) }));
    if (i % 2 === 0) ticks.append(svg('text', { class: 'g-label', x: x(45), y: y(45) }, String(i * 5)));
  }
  const dots = [];
  function buildDots(list) {
    for (const d of dots) d.remove();
    dots.length = 0;
    for (const b of list) {
      const d = h('span', b.isPlayer ? 'dot you' : 'dot');
      d.style.background = b.css;
      d.title = b.name;
      $('trackLine').after(d);
      dots.push(d);
    }
  }

  // ---------------------------------------------------------------- menu
  const radio = (name) => document.querySelector(`input[name="${name}"]:checked`)?.value;
  const setRadio = (name, value) => {
    const r = document.querySelector(`input[name="${name}"][value="${value}"]`);
    if (r) r.checked = true;
  };

  function readSettings() {
    return {
      control: radio('control') === 'buttons' ? 'buttons' : 'motion',
      distance: Number(radio('distance')) || 100,
      side: radio('side') === 'R' ? 'R' : 'L',
      cm: clamp(Number($('paddle').value) || PADDLE.base, PADDLE.min, PADDLE.max),
      name: $('nick').value,
    };
  }

  const kMin = paddleStats(PADDLE.min).k;
  const kMax = paddleStats(PADDLE.max).k;
  function refreshMenu() {
    const s = readSettings();
    $('paddleOut').textContent = `${s.cm} 公分`;
    const k = paddleStats(s.cm).k;
    $('barPower').style.setProperty('--v', (0.1 + 0.9 * ((k - kMin) / (kMax - kMin))).toFixed(3));
    $('barSpeed').style.setProperty('--v', (0.1 + 0.9 * ((1 / k - 1 / kMax) / (1 / kMin - 1 / kMax))).toFixed(3));
    for (const side of ['L', 'R']) {
      const li = $(`seat${side}`);
      const you = s.side === side;
      li.classList.toggle('you', you);
      li.querySelector('.seat-who').textContent = you ? '你' : 'NPC 隊友';
    }
  }

  function applySettings(s, muted) {
    setRadio('control', s.control);
    setRadio('distance', s.distance);
    setRadio('side', s.side);
    $('paddle').value = s.cm;
    $('nick').value = s.name;
    setMuted(muted);
    refreshMenu();
  }

  function setMuted(muted) {
    $('mute').textContent = muted ? '音效：關' : '音效：開';
    $('mute').setAttribute('aria-pressed', String(muted));
  }

  for (const input of document.querySelectorAll('#menu input')) {
    input.addEventListener('input', () => {
      refreshMenu();
      on.settings(readSettings());
    });
  }
  $('start').addEventListener('click', () => on.start());
  $('openRecords').addEventListener('click', () => on.openRecords());
  $('mute').addEventListener('click', () => on.mute());
  $('again').addEventListener('click', () => on.again());
  $('toMenu').addEventListener('click', () => on.toMenu());
  $('pauseBtn').addEventListener('click', () => on.pause());
  $('resume').addEventListener('click', () => on.resume());
  $('quit').addEventListener('click', () => on.quit());
  $('recClose').addEventListener('click', () => on.closeRecords());
  for (const input of document.querySelectorAll('#recTabs input')) input.addEventListener('change', () => on.recordsTab(Number(input.value)));
  for (const o of Object.values(overlays)) {
    o.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') (o === overlays.pause ? on.resume : on.closeRecords)();
    });
  }

  // Touch pads. A press is an action, the same as a key or a swing.
  function bindPad(el, { down, up }) {
    el.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      el.classList.add('down');
      if (up) el.setPointerCapture(e.pointerId);
      down();
    });
    if (up) {
      for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture']) {
        el.addEventListener(ev, () => {
          if (el.classList.contains('down')) up();
          el.classList.remove('down');
        });
      }
    } else {
      for (const ev of ['pointerup', 'pointercancel', 'pointerleave']) el.addEventListener(ev, () => el.classList.remove('down'));
    }
  }
  bindPad($('strokePad'), { down: () => on.stroke() });
  bindPad($('attackBtn'), { down: () => on.stroke() });
  bindPad($('blockBtn'), { down: () => on.block(true), up: () => on.block(false) });

  // ---------------------------------------------------------------- screens
  function showScreen(name) {
    for (const [k, el] of Object.entries(screens)) el.hidden = k !== name;
  }
  function showOverlay(name) {
    for (const [k, el] of Object.entries(overlays)) el.hidden = k !== name;
    for (const el of Object.values(screens)) el.inert = name != null; // keep Tab inside the dialog
    if (name) overlays[name].querySelector('button, input')?.focus();
  }

  // ---------------------------------------------------------------- race display
  const last = {};
  const setText = (key, el, value) => {
    if (last[key] !== value) {
      last[key] = value;
      el.textContent = value;
    }
  };

  function updateHud(d) {
    setText('rank', $('hudRank'), `${d.rank}/${d.total}`);
    setText('time', $('hudTime'), formatTime(d.time));
    const kmh = clamp(d.kmh, 0, MAX_KMH);
    setText('kmh', $('gaugeNum'), kmh.toFixed(1));
    $('gaugeArc').setAttribute('stroke-dasharray', `${((kmh / MAX_KMH) * 100).toFixed(1)} 100`);
    $('needle').setAttribute('transform', `rotate(${(-120 + 240 * (kmh / MAX_KMH)).toFixed(1)} 100 86)`);
    setText('track', $('trackText'), `${Math.floor(d.d)} / ${d.distance} m`);
    d.dots.forEach((b, i) => {
      if (dots[i]) dots[i].style.left = `${(b.p * 100).toFixed(1)}%`;
    });
    for (const s of ['L', 'R']) {
      const seat = $(`hudSeat${s}`);
      seat.firstElementChild.style.setProperty('--v', d.pulse[s].toFixed(2));
      seat.classList.toggle('you', d.side === s);
      setText(`seat${s}`, seat.lastElementChild, d.side === s ? '你' : s === 'L' ? '左' : '右');
    }
    const x = clamp(d.heading / 0.35, -1, 1);
    $('balanceDot').style.setProperty('--x', x.toFixed(2));
    document.querySelector('.balance').classList.toggle('warn', Math.abs(x) > 0.6);
    let text = '船頭穩定';
    if (Math.abs(d.heading) > 0.05) {
      const toRight = d.heading > 0;
      const yours = (toRight ? 'R' : 'L') === d.side;
      text = `船偏${toRight ? '右' : '左'} · ${yours ? '加力划' : '放輕一點'}`;
    }
    setText('balance', $('balanceText'), text);
    setText('status', $('hudStatus'), d.stun > 0 ? `落水了！${Math.ceil(d.stun)} 秒後回到船上` : d.boost > 0 ? '氣勢大振！加速中' : '');
  }

  function setPadVisible(visible) {
    $('strokePad').classList.toggle('hidden', !visible);
  }

  function pulsePad() {
    // A short flash on the stroke button, so a stroke from a swing or a key is seen too.
    const p = $('strokePad');
    p.classList.add('down');
    setTimeout(() => p.classList.remove('down'), 90);
  }

  // ---------------------------------------------------------------- banner and floaters
  function banner({ main, sub = '', kind = '' }) {
    const b = $('banner');
    b.hidden = false;
    b.className = `banner ${kind}`;
    const m = $('bannerMain');
    m.className = `banner-main ${kind === 'count' ? 'count' : ''}`;
    m.textContent = main;
    $('bannerSub').textContent = sub;
    m.style.animation = 'none';
    void m.offsetWidth; // restart the animation
    m.style.animation = '';
  }
  function hideBanner() {
    $('banner').hidden = true;
  }
  function floater(x, y, text, kind = '') {
    const f = h('div', `floater ${kind}`, text);
    f.style.setProperty('--x', `${x.toFixed(0)}px`);
    f.style.setProperty('--y', `${y.toFixed(0)}px`);
    $('floaters').append(f);
    setTimeout(() => f.remove(), 1000);
  }

  // ---------------------------------------------------------------- fight display
  let fighterEls = [];
  function buildFight(d) {
    fighterEls = [];
    for (const [host, team] of [[$('fhLeft'), d.left], [$('fhRight'), d.right]]) {
      host.replaceChildren();
      for (const f of team) {
        const box = h('div', f.human ? 'fighter you' : 'fighter');
        const name = h('div', 'name');
        const nm = h('span', '', f.name);
        const hpText = h('span');
        name.append(nm, hpText);
        const hp = h('div', 'hp');
        hp.append(h('i'));
        box.append(name, hp);
        let cd = null;
        if (f.human) {
          cd = h('div', 'cd');
          cd.append(h('i'));
          box.append(cd);
        }
        host.append(box);
        fighterEls.push({ box, hpText, hp: hp.firstElementChild, cd: cd?.firstElementChild });
      }
    }
  }
  function updateFight(d) {
    [...d.left, ...d.right].forEach((f, i) => {
      const e = fighterEls[i];
      if (!e) return;
      e.hp.style.setProperty('--v', (f.hp / f.max).toFixed(3));
      e.hpText.textContent = f.ko ? 'KO' : Math.ceil(f.hp);
      e.box.classList.toggle('ko', f.ko);
      if (e.cd) e.cd.style.setProperty('--v', clamp(f.cd / f.cdMax, 0, 1).toFixed(2));
    });
    setText('fhTime', $('fhTime'), String(Math.ceil(d.timeLeft)));
  }

  // ---------------------------------------------------------------- results and records
  function showResults(r, info) {
    const titles = ['冠軍！', '亞軍', '季軍', '第 4 名'];
    $('resEyebrow').textContent = `${r.distance} M RESULT`;
    $('resTitle').textContent = titles[r.rank - 1] ?? `第 ${r.rank} 名`;
    let sub = `${formatTime(r.time)} 秒`;
    if (info.prevBest != null) {
      const diff = r.time - info.prevBest;
      sub += diff < 0 ? ` · 比個人最佳快 ${(-diff).toFixed(2)} 秒` : ` · 比個人最佳慢 ${diff.toFixed(2)} 秒`;
    }
    $('resSub').textContent = sub;
    $('resRows').replaceChildren(
      ...r.rows.map((row) => {
        const tr = h('tr', row.isPlayer ? 'you' : '');
        const name = h('td');
        const sw = h('span', 'swatch');
        sw.style.background = row.css;
        name.append(sw, row.isPlayer ? `${row.name}（你）` : row.name);
        tr.append(h('td', '', String(row.rank)), name, h('td', '', `${formatTime(row.time)} 秒`));
        return tr;
      }),
    );
    const chip = (label, value) => {
      const li = h('li');
      li.append(`${label} `, h('b', '', value));
      return li;
    };
    $('resStats').replaceChildren(
      chip('平均時速', `${r.avgKmh.toFixed(1)} km/h`),
      chip('最高時速', `${r.topKmh.toFixed(1)} km/h`),
      chip('划槳', `${r.strokes} 次`),
      chip('格鬥', `${r.fights.won} 勝 ${r.fights.lost} 敗`),
    );
    const save = $('resSave');
    save.className = 'note';
    if (!info.saved) {
      save.classList.add('warn');
      save.textContent = '無法儲存成績：瀏覽器封鎖了儲存空間。這次的成績只會顯示在這個畫面。';
    } else if (info.rank >= 0) {
      save.textContent = info.rank === 0 ? '新的個人最佳！已記入成績榜。' : `已記入成績榜，第 ${info.rank + 1} 名。`;
    } else {
      save.textContent = '這次沒有進入前 5 名。';
    }
    showScreen('results');
    $('again').focus();
  }

  function showRecords(records, distance, highlight = null) {
    setRadio('recDist', distance);
    const list = records[distance] ?? [];
    $('recList').replaceChildren(
      ...(list.length
        ? list.map((e, i) => {
            const li = h('li', highlight === i ? 'new' : '');
            const who = h('span');
            who.append(e.name, h('span', 'sub', `${e.date} · ${e.side === 'L' ? '左槳' : '右槳'} · 槳長 ${e.cm} 公分`));
            li.append(h('b', '', String(i + 1)), who, h('span', 'time', `${formatTime(e.time)} 秒`));
            return li;
          })
        : [(() => { const li = h('li'); li.append(h('span', 'empty', '還沒有成績。先去比一場吧！')); return li; })()]),
    );
    showOverlay('records');
  }

  // ---------------------------------------------------------------- messages
  /** Errors stay until the player closes them. Info fades out. */
  function alertBox(message, kind = 'error') {
    const box = h('div', `alert ${kind}`);
    const close = h('button', '', '×');
    close.setAttribute('aria-label', '關閉訊息');
    close.addEventListener('click', () => box.remove());
    box.append(h('span', '', kind === 'error' ? '⚠' : 'ℹ'), h('span', '', message), close);
    $('alerts').append(box);
    if (kind !== 'error') setTimeout(() => box.remove(), 8000);
  }

  function fatal(title, message) {
    const box = h('div', 'fatal');
    box.setAttribute('role', 'alert');
    box.append(h('h2', '', title), h('p', 'lede', message));
    document.body.append(box);
  }

  return {
    readSettings, applySettings, setMuted, showScreen, showOverlay, updateHud, buildDots, setPadVisible, pulsePad,
    banner, hideBanner, floater, buildFight, updateFight, showResults, showRecords, alertBox, fatal,
    setMotionNote: (text, warn = false) => {
      $('motionNote').textContent = text;
      $('motionNote').classList.toggle('warn', warn);
    },
    focusStart: () => $('start').focus(),
    // Only a touch device has the choice between a swing and the button.
    showControlGroup: (visible) => {
      $('controlGroup').hidden = !visible;
    },
    setControlHint: (text) => {
      $('controlHint').textContent = text;
    },
    setFightHint: (text) => {
      $('fhHint').textContent = text;
    },
  };
}
