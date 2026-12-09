import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  COURSE, paddleStats, createBoatState, applyStroke, stepBoat, createSeat, canStroke,
  createNpcCrew, tickNpcCrew, projectFinishTime, rubberPace, wantsToBump, boatsOverlap, separateBoats,
  createFighter, attackReady, startAttack, resolveHit, pickTarget, knockoutWinner, timeoutWinner,
  rankBoats, formatTime, sanitizeRecords, addRecord, cleanName, RECORD_LIMIT,
} from '../js/rules.js';

// Small seeded random generator so the tests give the same result each run.
function rngFrom(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function makeNpcBoat(laneX, skill, rng, cm = 110) {
  return {
    st: createBoatState(laneX),
    seats: { L: createSeat('npc', cm), R: createSeat('npc', cm) },
    crew: createNpcCrew({ skill, laneX }, rng),
  };
}

function runNpcRace(boat, distance, rng, dt = 1 / 60) {
  let t = 0;
  while (boat.st.d < distance && t < 120) {
    tickNpcCrew(boat.crew, boat, dt, t, rng);
    stepBoat(boat.st, dt);
    t += dt;
  }
  return t;
}

test('a longer paddle hits harder and is slower', () => {
  const short = paddleStats(80);
  const base = paddleStats(110);
  const long = paddleStats(140);
  assert.equal(base.k, 1);
  assert.ok(long.stroke > base.stroke && base.stroke > short.stroke);
  assert.ok(long.damage > base.damage && base.damage > short.damage);
  assert.ok(long.cooldown > base.cooldown && base.cooldown > short.cooldown);
  assert.ok(long.attackCooldown > base.attackCooldown && base.attackCooldown > short.attackCooldown);
});

test('paddle length is limited to the allowed range', () => {
  assert.deepEqual(paddleStats(10), paddleStats(80));
  assert.deepEqual(paddleStats(999), paddleStats(140));
});

test('a left stroke turns the bow right, a right stroke turns it left', () => {
  const left = createBoatState();
  applyStroke(left, 'L', 1, 110);
  for (let i = 0; i < 60; i++) stepBoat(left, 1 / 60);
  assert.ok(left.heading > 0, 'left stroke should turn right');

  const right = createBoatState();
  applyStroke(right, 'R', 1, 110);
  for (let i = 0; i < 60; i++) stepBoat(right, 1 / 60);
  assert.ok(right.heading < 0, 'right stroke should turn left');
});

test('a stroke adds speed and drag slows the boat, never below zero', () => {
  const b = createBoatState();
  applyStroke(b, 'L', 1, 110);
  const v0 = b.v;
  assert.ok(v0 > 0);
  for (let i = 0; i < 60 * 60; i++) stepBoat(b, 1 / 60);
  assert.ok(b.v >= 0 && b.v < v0);
});

test('a stunned boat ignores strokes', () => {
  const b = createBoatState();
  b.stun = 2;
  assert.equal(applyStroke(b, 'L', 1, 110), 0);
  assert.equal(b.v, 0);
});

test('a stroke cannot come faster than the paddle cooldown', () => {
  const seat = createSeat('human', 110);
  assert.ok(canStroke(seat, 0));
  seat.lastAt = 0;
  assert.ok(!canStroke(seat, paddleStats(110).cooldown * 0.5));
  assert.ok(canStroke(seat, paddleStats(110).cooldown + 0.01));
});

test('balanced crews hold a line, unbalanced crews drift', () => {
  const dt = 1 / 60;
  const run = (powerL, powerR) => {
    const b = createBoatState();
    for (let i = 0; i < 60 * 8; i++) {
      if (i % 24 === 0) {
        applyStroke(b, 'L', powerL, 110);
        applyStroke(b, 'R', powerR, 110);
      }
      stepBoat(b, dt);
    }
    return b;
  };
  assert.ok(Math.abs(run(0.8, 0.8).x) < 0.01);
  assert.ok(run(1, 0.5).x > 3, 'strong left side should drift right');
  assert.ok(run(0.5, 1).x < -3, 'strong right side should drift left');
});

test('a steering NPC crew finishes 100 m in a sane time and keeps its lane', () => {
  for (const skill of [0.8, 1]) {
    const rng = rngFrom(7);
    const boat = makeNpcBoat(COURSE.lanesX[2], skill, rng);
    const t = runNpcRace(boat, 100, rng);
    assert.ok(t > 15 && t < 40, `skill ${skill}: ${t.toFixed(1)} s`);
    assert.ok(Math.abs(boat.st.x - COURSE.lanesX[2]) < 2.5, `x ${boat.st.x.toFixed(2)}`);
  }
});

test('a faster NPC crew wins', () => {
  const slow = makeNpcBoat(-2.5, 0.8, rngFrom(1));
  const fast = makeNpcBoat(2.5, 1, rngFrom(1));
  assert.ok(runNpcRace(fast, 100, rngFrom(2)) < runNpcRace(slow, 100, rngFrom(2)));
});

test('a boat cannot leave the course', () => {
  const b = createBoatState(COURSE.halfWidth - 0.1);
  b.v = 6;
  b.heading = 0.6;
  for (let i = 0; i < 120; i++) stepBoat(b, 1 / 60);
  assert.ok(Math.abs(b.x) <= COURSE.halfWidth);
});

test('boats collide only when they overlap, and separating them ends it', () => {
  const a = createBoatState(0);
  const far = createBoatState(5);
  assert.ok(!boatsOverlap(a, far));
  const near = createBoatState(1.5);
  assert.ok(boatsOverlap(a, near));
  for (let i = 0; i < 120 && boatsOverlap(a, near); i++) separateBoats(a, near, 1 / 60);
  assert.ok(!boatsOverlap(a, near));
});

test('fight damage grows with paddle length, block cuts it', () => {
  const small = createFighter({ cm: 80 });
  const big = createFighter({ cm: 140 });
  const t1 = createFighter({ cm: 110 });
  const t2 = createFighter({ cm: 110 });
  const dSmall = resolveHit(small, t1);
  const dBig = resolveHit(big, t2);
  assert.ok(dBig > dSmall);

  const guard = createFighter({ cm: 110 });
  guard.blocking = true;
  const open = createFighter({ cm: 110 });
  const att = createFighter({ cm: 110 });
  assert.ok(resolveHit(att, guard) < resolveHit(att, open) * 0.5);
});

test('a harder swing does more damage', () => {
  const att = createFighter({ cm: 110 });
  assert.ok(resolveHit(att, createFighter({ cm: 110 }), 1) > resolveHit(att, createFighter({ cm: 110 }), 0));
});

test('HP stops at zero and a fighter is knocked out once', () => {
  const att = createFighter({ cm: 140 });
  const def = createFighter({ cm: 110 });
  let total = 0;
  for (let i = 0; i < 50; i++) total += resolveHit(att, def);
  assert.equal(def.hp, 0);
  assert.ok(def.ko);
  assert.ok(Math.abs(total - def.maxHp) < 0.001, 'damage dealt equals the HP lost');
  assert.equal(resolveHit(att, def), 0);
});

test('attack cooldown gates attacks', () => {
  const f = createFighter({ cm: 110 });
  assert.ok(attackReady(f));
  startAttack(f);
  assert.ok(!attackReady(f));
  f.cd = 0;
  f.blocking = true;
  assert.ok(!attackReady(f), 'cannot attack while blocking');
});

test('the weakest living enemy is the target', () => {
  const a = createFighter({ cm: 110 });
  const b = createFighter({ cm: 110 });
  b.hp = 20;
  assert.equal(pickTarget([a, b]), b);
  b.ko = true;
  assert.equal(pickTarget([a, b]), a);
  a.ko = true;
  assert.equal(pickTarget([a, b]), null);
});

test('fight winners: knockout and timeout', () => {
  const a = [createFighter({ cm: 110 }), createFighter({ cm: 110 })];
  const b = [createFighter({ cm: 110 }), createFighter({ cm: 110 })];
  assert.equal(knockoutWinner(a, b), null);
  b.forEach((f) => (f.ko = true));
  assert.equal(knockoutWinner(a, b), 'A');
  a.forEach((f) => (f.ko = true));
  assert.equal(knockoutWinner(a, b), 'B');

  const c = [createFighter({ cm: 110 })];
  const d = [createFighter({ cm: 110 })];
  assert.equal(timeoutWinner(c, d), 'A', 'a tie goes to team A');
  c[0].hp = 10;
  assert.equal(timeoutWinner(c, d), 'B');
});

test('ranking: finished boats by time, then by distance', () => {
  const ranked = rankBoats([
    { id: 'slow', finishTime: 30, d: 100 },
    { id: 'behind', finishTime: null, d: 60 },
    { id: 'fast', finishTime: 20, d: 100 },
    { id: 'ahead', finishTime: null, d: 90 },
  ]);
  assert.deepEqual(ranked.map((b) => b.id), ['fast', 'slow', 'ahead', 'behind']);
});

test('time format', () => {
  assert.equal(formatTime(21.34), '21.34');
  assert.equal(formatTime(5.1), '05.10');
  assert.equal(formatTime(75.5), '1:15.50');
  assert.equal(formatTime(NaN), '--');
});

test('records: sorted, limited, and the rank is reported', () => {
  const entry = (time) => ({ name: 'A', time, date: '2026-12-09', cm: 110, side: 'L' });
  let records = sanitizeRecords(null);
  for (const t of [30, 25, 28, 22, 26]) records = addRecord(records, 100, entry(t)).records;
  assert.deepEqual(records[100].map((e) => e.time), [22, 25, 26, 28, 30]);

  const best = addRecord(records, 100, entry(20));
  assert.equal(best.rank, 0);
  assert.equal(best.records[100].length, RECORD_LIMIT);
  assert.equal(best.records[100].at(-1).time, 28);

  assert.equal(addRecord(records, 100, entry(99)).rank, -1);
  assert.deepEqual(records[200], [], 'other distances are untouched');
});

test('records from storage are checked, bad data is dropped', () => {
  const clean = sanitizeRecords({
    100: [
      { name: 'ok', time: 20, date: '2026-12-09', cm: 110, side: 'R' },
      { name: 5, time: 20, date: '2026-12-09', cm: 110, side: 'R' },
      { name: 'x', time: -1, date: '2026-12-09', cm: 110, side: 'R' },
      { name: 'x', time: 20, date: '2026-12-09', cm: 110, side: 'Z' },
      null,
      'junk',
    ],
    200: 'not a list',
  });
  assert.equal(clean[100].length, 1);
  assert.deepEqual(clean[200], []);
  assert.deepEqual(sanitizeRecords('garbage'), { 100: [], 200: [] });
});

test('nicknames are trimmed, limited and stripped of markup characters', () => {
  assert.equal(cleanName('  <b>Ann</b>  '), 'bAnn/b');
  assert.equal(cleanName(''), '玩家');
  assert.equal(cleanName(undefined), '玩家');
  assert.equal(cleanName('x'.repeat(50)).length, 12);
});

test('projected finish time matches a real run and does not change the boat', () => {
  const rngA = rngFrom(11);
  const boat = makeNpcBoat(2.5, 0.8, rngA);
  // Row 5 s, then ask for the projection.
  let t = 0;
  for (; t < 5; t += 1 / 60) {
    tickNpcCrew(boat.crew, boat, 1 / 60, t, rngA);
    stepBoat(boat.st, 1 / 60);
  }
  const before = JSON.stringify(boat.st);
  const projected = projectFinishTime(boat, boat.crew, 100, t, rngFrom(5));
  assert.equal(JSON.stringify(boat.st), before, 'the boat must not change');
  assert.ok(projected > t && projected < 40, `projected ${projected.toFixed(1)}`);
  // A boat already past the line gives a time before now.
  const done = createBoatState(0);
  done.d = 101;
  done.v = 5;
  assert.ok(projectFinishTime({ st: done, seats: boat.seats }, boat.crew, 100, 30, rngFrom(5)) < 30);
});

test('rubber band: a leader slows, a straggler speeds up, within limits', () => {
  assert.ok(rubberPace(15) < 1);
  assert.ok(rubberPace(-15) > 1);
  assert.equal(rubberPace(0), 1);
  assert.ok(rubberPace(1000) >= 0.85 && rubberPace(-1000) <= 1.2);
});

test('a rival only goes for the player when close', () => {
  const player = createBoatState(-2.5);
  assert.equal(wantsToBump(createBoatState(7.5), player, 1, () => 0), false, 'too far sideways');
  const ahead = createBoatState(2.5);
  ahead.d = 40;
  assert.equal(wantsToBump(ahead, player, 1, () => 0), false, 'too far ahead');
  assert.equal(wantsToBump(createBoatState(2.5), player, 1, () => 0), true, 'next lane');
  assert.equal(wantsToBump(createBoatState(2.5), player, 1, () => 0.99), false, 'chance decides');
});
