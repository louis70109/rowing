// Pure game rules: no DOM, no three.js. Tested by tests/rules.test.js.
// Units: meters, seconds, radians. Paddle length is in cm (the UI unit).
//
// Axes: `d` is distance along the course, `x` is sideways (right is +).
// `heading` > 0 means the bow points to the right.

export const COURSE = { lanesX: [-7.5, -2.5, 2.5, 7.5], halfWidth: 11.5 };
export const DISTANCES = [100, 200];
export const PADDLE = { min: 80, max: 140, base: 110 };

export const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

/** A longer paddle hits harder but is slower. Power and cooldown both scale by k. */
export function paddleStats(cm) {
  const k = (clamp(cm, PADDLE.min, PADDLE.max) / PADDLE.base) ** 1.5;
  return {
    k,
    stroke: k, // thrust multiplier per rowing stroke
    cooldown: 0.38 * k, // seconds between rowing strokes
    damage: 6.5 * k, // damage per fight hit
    attackCooldown: 0.75 * k, // seconds between fight hits
  };
}

// ---------------------------------------------------------------- rowing

export const PHYS = {
  strokeDv: 0.75, // m/s gained by one full stroke with the base paddle
  dragLin: 0.12,
  dragQuad: 0.065,
  yawKick: 0.1, // rad/s of turn from one full stroke
  yawDamp: 2.2, // per second
  yawRestore: 0.35, // the hull slowly straightens itself
  maxHeading: 0.8,
  maxPower: 1.25,
};

export const toKmh = (v) => v * 3.6;

export function createBoatState(laneX = 0) {
  return { d: 0, x: laneX, heading: 0, v: 0, yaw: 0, stun: 0, boost: 0 };
}

/** Add one stroke. A left stroke turns the bow right. Returns the strength used. */
export function applyStroke(b, side, power, cm) {
  if (b.stun > 0) return 0;
  const k = paddleStats(cm).stroke * clamp(power, 0, PHYS.maxPower) * (b.boost > 0 ? 1.15 : 1);
  b.v += PHYS.strokeDv * k;
  b.yaw += (side === 'L' ? 1 : -1) * PHYS.yawKick * k;
  return k;
}

export function stepBoat(b, dt) {
  b.stun = Math.max(0, b.stun - dt);
  b.boost = Math.max(0, b.boost - dt);
  b.v = Math.max(0, b.v - (PHYS.dragLin * b.v + PHYS.dragQuad * b.v * b.v) * dt);
  b.yaw *= Math.exp(-PHYS.yawDamp * dt);
  b.yaw -= b.heading * PHYS.yawRestore * dt;
  // A slow boat has little rudder effect.
  b.heading = clamp(b.heading + b.yaw * Math.min(1, b.v / 2) * dt, -PHYS.maxHeading, PHYS.maxHeading);
  b.d += b.v * Math.cos(b.heading) * dt;
  b.x += b.v * Math.sin(b.heading) * dt;
  const wall = COURSE.halfWidth;
  if (Math.abs(b.x) > wall) {
    const s = Math.sign(b.x);
    b.x = s * wall;
    if (b.heading * s > 0) {
      b.heading = -s * 0.1;
      b.yaw = 0;
      b.v *= 0.8;
    }
  }
}

// ---------------------------------------------------------------- seats and NPC crews

export function createSeat(kind, cm) {
  return { kind, cm, lastAt: -Infinity };
}

export function canStroke(seat, now) {
  return now - seat.lastAt >= paddleStats(seat.cm).cooldown;
}

/** Positive bias asks for a right turn: the left seat rows harder. */
export function steerBias(b, targetX, gain = 1) {
  return clamp((targetX - b.x) * 0.07 - b.heading, -0.35, 0.35) * gain;
}

/** Pace for an NPC boat from its lead over the player: far ahead slows, far behind speeds up. */
export function rubberPace(lead) {
  return clamp(1 - lead * 0.01, 0.85, 1.2);
}

/** The three rival boats: how well they row, and how often they steer into the player. */
export const RIVAL_SKILLS = [
  { skill: 0.45, aggro: 0.4 },
  { skill: 0.6, aggro: 0.6 },
  { skill: 0.75, aggro: 0.8 },
];

/** Ask this about once a second: should a rival steer into the player now? */
export function wantsToBump(rival, player, aggro, rng = Math.random) {
  const close = Math.abs(rival.x - player.x) < 7.6 && Math.abs(rival.d - player.d) < 10;
  return close && rng() < aggro * 0.35;
}

export function createNpcCrew({ skill, laneX, steerGain = 1 }, rng = Math.random) {
  return {
    skill,
    targetX: laneX,
    laneX,
    steerGain,
    pace: 1, // 1 = normal. The race slows a leader and helps a straggler a little.
    timers: { L: rng() * 0.5, R: rng() * 0.5 },
  };
}

/** Run the NPC seats of one boat for one step. `onStroke(side, strength)` is optional. */
export function tickNpcCrew(crew, boat, dt, now, rng = Math.random, onStroke) {
  const bias = steerBias(boat.st, crew.targetX, crew.steerGain);
  for (const side of ['L', 'R']) {
    const seat = boat.seats[side];
    if (seat.kind !== 'npc') continue;
    crew.timers[side] -= dt;
    if (crew.timers[side] > 0) continue;
    const rate = Math.min(1.5 + 0.5 * crew.skill, 0.92 / paddleStats(seat.cm).cooldown);
    crew.timers[side] += (1 / rate) * (0.9 + 0.2 * rng());
    if (boat.st.stun > 0 || !canStroke(seat, now)) continue;
    const base = (0.45 + 0.3 * crew.skill + (rng() - 0.5) * 0.25) * crew.pace;
    const power = base * (1 + (side === 'L' ? bias : -bias));
    seat.lastAt = now;
    const strength = applyStroke(boat.st, side, power, seat.cm);
    if (onStroke) onStroke(side, strength);
  }
}

/** When an NPC boat will cross the line, from its state now. Works on copies. No collisions. */
export function projectFinishTime(boat, crew, distance, now, rng = Math.random) {
  const b = { st: { ...boat.st }, seats: { L: { ...boat.seats.L }, R: { ...boat.seats.R } } };
  const c = { ...crew, timers: { ...crew.timers }, targetX: crew.laneX, pace: 1 };
  const dt = 1 / 30;
  let t = now;
  while (b.st.d < distance && t < now + 120) {
    tickNpcCrew(c, b, dt, t, rng);
    stepBoat(b.st, dt);
    t += dt;
  }
  return t - (b.st.d - distance) / Math.max(b.st.v, 0.5);
}

// ---------------------------------------------------------------- collision

const CIRCLE_OFFSETS = [-2, 0, 2];
const CIRCLE_R = 0.95;

export function boatCircles(b) {
  const s = Math.sin(b.heading);
  const c = Math.cos(b.heading);
  return CIRCLE_OFFSETS.map((o) => ({ x: b.x + s * o, d: b.d + c * o }));
}

export function boatsOverlap(a, b) {
  const ca = boatCircles(a);
  const cb = boatCircles(b);
  return ca.some((p) => cb.some((q) => Math.hypot(p.x - q.x, p.d - q.d) < CIRCLE_R * 2));
}

/** Push two overlapping boats apart sideways. Call each step while they overlap. */
export function separateBoats(a, b, dt) {
  const dir = Math.sign(a.x - b.x) || 1;
  const push = 3 * dt;
  a.x += dir * push;
  b.x -= dir * push;
  a.v *= 1 - 1.5 * dt;
  b.v *= 1 - 1.5 * dt;
}

// ---------------------------------------------------------------- fighting

export const FIGHT = { baseHp: 100, timeLimit: 30, blockFactor: 0.3, hitDelay: 0.22 };

export function createFighter({ cm, human = false, hpScale = 1 }) {
  const s = paddleStats(cm);
  const hp = Math.round(FIGHT.baseHp * hpScale);
  return { cm, human, hp, maxHp: hp, damage: s.damage, cooldown: s.attackCooldown, cd: 0, blocking: false, ko: false };
}

export function attackReady(f) {
  return !f.ko && !f.blocking && f.cd <= 0;
}

export function startAttack(f) {
  f.cd = f.cooldown;
}

/** Returns the damage dealt. `swing` (0..1) is the swing strength of a human attacker. */
export function resolveHit(att, def, swing = 1) {
  if (def.ko) return 0;
  let dmg = att.damage * (0.7 + 0.3 * clamp(swing, 0, 1));
  if (def.blocking) dmg *= FIGHT.blockFactor;
  const dealt = Math.min(def.hp, dmg);
  def.hp -= dealt;
  if (def.hp <= 0.0001) {
    def.hp = 0;
    def.ko = true;
  }
  return dealt;
}

/** The weakest living enemy. */
export function pickTarget(team) {
  let best = null;
  for (const f of team) if (!f.ko && (!best || f.hp < best.hp)) best = f;
  return best;
}

export const teamAlive = (team) => team.some((f) => !f.ko);
export const teamHp = (team) => team.reduce((s, f) => s + f.hp, 0);

/** 'A', 'B', or null while both teams still have a fighter standing. */
export function knockoutWinner(a, b) {
  if (!teamAlive(a)) return 'B';
  if (!teamAlive(b)) return 'A';
  return null;
}

/** When time runs out: more total HP wins. A tie goes to team A (the player's team). */
export function timeoutWinner(a, b) {
  return teamHp(b) > teamHp(a) ? 'B' : 'A';
}

/** Choose what an NPC fighter does now. */
export function aiAction(f, rng = Math.random, aggression = 0.7) {
  const r = rng();
  if (r < aggression && attackReady(f)) return 'attack';
  if (r > 0.8) return 'block';
  return 'idle';
}

// ---------------------------------------------------------------- results and records

export function formatTime(sec) {
  if (!Number.isFinite(sec)) return '--';
  const m = Math.floor(sec / 60);
  const s = (sec - m * 60).toFixed(2).padStart(5, '0');
  return m > 0 ? `${m}:${s}` : s;
}

/** Finished boats first (by time), then the rest by distance covered. */
export function rankBoats(list) {
  return [...list].sort((a, b) => {
    const fa = a.finishTime != null;
    const fb = b.finishTime != null;
    if (fa && fb) return a.finishTime - b.finishTime;
    if (fa) return -1;
    if (fb) return 1;
    return b.d - a.d;
  });
}

export const RECORD_LIMIT = 5;
const NAME_MAX = 12;

export function cleanName(raw) {
  const s = String(raw ?? '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, NAME_MAX);
  return s || '玩家';
}

function validEntry(e) {
  return (
    e &&
    typeof e === 'object' &&
    Number.isFinite(e.time) &&
    e.time > 0 &&
    typeof e.name === 'string' &&
    typeof e.date === 'string' &&
    Number.isFinite(e.cm) &&
    (e.side === 'L' || e.side === 'R')
  );
}

/** Read records from untrusted storage. Bad data is dropped. */
export function sanitizeRecords(raw) {
  const out = {};
  for (const dist of DISTANCES) {
    const list = Array.isArray(raw?.[dist]) ? raw[dist].filter(validEntry) : [];
    out[dist] = list
      .map((e) => ({ name: cleanName(e.name), time: e.time, date: e.date.slice(0, 10), cm: e.cm, side: e.side }))
      .sort((a, b) => a.time - b.time)
      .slice(0, RECORD_LIMIT);
  }
  return out;
}

/** Returns new records and the 0-based rank of the entry, or -1 if it did not make the list. */
export function addRecord(records, distance, entry) {
  const next = sanitizeRecords(records);
  const list = [...next[distance], entry].sort((a, b) => a.time - b.time);
  const rank = list.indexOf(entry);
  next[distance] = list.slice(0, RECORD_LIMIT);
  return { records: next, rank: rank < RECORD_LIMIT ? rank : -1 };
}
