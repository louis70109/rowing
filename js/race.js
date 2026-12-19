// The race: boats, strokes, NPC crews, collisions and the finish.
// It tells the game about events with `on(type, data)`. It has no DOM and no sound.
import * as THREE from '../vendor/three/three.module.js';
import {
  COURSE, RIVAL_SKILLS, applyStroke, boatsOverlap, canStroke, clamp, createBoatState, createNpcCrew, createSeat,
  paddleStats, projectFinishTime, rankBoats, rubberPace, separateBoats, stepBoat, tickNpcCrew, toKmh, wantsToBump,
} from './rules.js';
import { BOAT_STYLES, createBoat } from './boat.js';
import { waveAt } from './scene.js';

const COUNTDOWN = 3;
const FINISH_WAIT = 2.2;
const FIGHT_IMMUNITY = 3;
const rand = (a, b) => a + Math.random() * (b - a);

const sideOther = (s) => (s === 'L' ? 'R' : 'L');

export class Race {
  constructor(world, splash) {
    this.world = world;
    this.splash = splash;
    this.on = () => {};
    this.phase = 'idle'; // idle | countdown | run | fight | finish | done
    this.time = 0;
    this.queue = []; // strokes from the player, waiting for the next step
    this.clock = 0; // time for the waves
    this.camHeading = 0;
    this.boats = BOAT_STYLES.map((style, i) => {
      const model = createBoat(style);
      world.scene.add(model.group);
      return { id: i, style, model, isPlayer: i === 0, pulse: { L: 0, R: 0 } };
    });
    this.player = this.boats[0];
    this.rivals = this.boats.slice(1);
    this.tmp = new THREE.Vector3();
  }

  /** Put the boats on the start line. Used for the menu and before a race. */
  _lineUp({ distance, side, cm, partnerCm }) {
    this.distance = distance;
    this.side = side;
    this.time = 0;
    this.queue = [];
    this.immuneUntil = 0;
    this.finishWait = 0;
    this.fights = { won: 0, lost: 0 };
    if (distance !== this.courseDistance) {
      this.courseDistance = distance;
      this.world.setCourse(distance);
    }
    const lanes = COURSE.lanesX;
    const laneOf = [1, 0, 2, 3];
    this.boats.forEach((b, i) => {
      const laneX = lanes[laneOf[i]];
      b.st = createBoatState(laneX);
      b.finishTime = null;
      b.stats = { strokes: 0, top: 0 };
      b.pulse = { L: 0, R: 0 };
      b.atkUntil = 0;
      b.nextThink = 0;
      if (b.isPlayer) {
        b.seats = { L: createSeat('npc', partnerCm), R: createSeat('npc', partnerCm) };
        b.seats[side] = createSeat('human', cm);
        b.crew = createNpcCrew({ skill: 0.65, laneX, steerGain: 0.5 });
      } else {
        const r = RIVAL_SKILLS[i - 1];
        b.aggro = r.aggro;
        b.seats = { L: createSeat('npc', rand(100, 125)), R: createSeat('npc', rand(100, 125)) };
        b.crew = createNpcCrew({ skill: r.skill, laneX });
      }
      for (const s of ['L', 'R']) {
        b.model.rowers[s].reset();
        b.model.rowers[s].setPaddle(b.seats[s].cm);
      }
    });
  }

  showcase(distance, side, cm) {
    this._lineUp({ distance, side, cm, partnerCm: 110 });
    this.phase = 'idle';
  }

  start(cfg) {
    this._lineUp(cfg);
    this.phase = 'countdown';
    this.cd = COUNTDOWN;
    this.lastCount = null;
  }

  /** A stroke from the player. It is used in the next step. */
  stroke(power) {
    if (this.phase === 'run') this.queue.push(power);
  }

  update(dt) {
    if (this.phase === 'countdown') {
      this.cd -= dt;
      const n = Math.ceil(this.cd);
      if (n !== this.lastCount && n > 0) {
        this.lastCount = n;
        this.on('count', n);
      }
      if (this.cd <= 0) {
        this.phase = 'run';
        this.on('go');
      }
    } else if (this.phase === 'run' || this.phase === 'finish') {
      this._step(dt);
    }
    this._animate(dt);
  }

  _step(dt) {
    this.time += dt;
    const player = this.player;

    for (const power of this.queue) this._humanStroke(power);
    this.queue.length = 0;

    for (const b of this.boats) {
      if (!b.isPlayer) {
        if (this.time >= b.nextThink) {
          b.nextThink = this.time + 1;
          if (wantsToBump(b.st, player.st, b.aggro)) b.atkUntil = this.time + 2.5;
        }
        b.crew.pace = rubberPace(b.st.d - player.st.d);
        b.crew.targetX = this.time < b.atkUntil ? player.st.x : b.crew.laneX;
      }
      tickNpcCrew(b.crew, b, dt, this.time, Math.random, (side, k) => this._afterStroke(b, side, k, null));
    }

    for (const b of this.boats) {
      const wasAtWall = Math.abs(b.st.x) >= COURSE.halfWidth;
      stepBoat(b.st, dt);
      b.stats.top = Math.max(b.stats.top, b.st.v);
      if (b.isPlayer && !wasAtWall && Math.abs(b.st.x) >= COURSE.halfWidth) this.on('wall');
    }

    for (const b of this.rivals) {
      if (!boatsOverlap(player.st, b.st)) continue;
      if (this.phase === 'run' && this.time >= this.immuneUntil && player.finishTime == null && b.finishTime == null) {
        this.phase = 'fight';
        this.on('collision', b);
        return;
      }
      separateBoats(player.st, b.st, dt);
    }
    for (let i = 0; i < this.rivals.length; i++) {
      for (let j = i + 1; j < this.rivals.length; j++) {
        if (boatsOverlap(this.rivals[i].st, this.rivals[j].st)) separateBoats(this.rivals[i].st, this.rivals[j].st, dt);
      }
    }

    for (const b of this.boats) {
      if (b.finishTime == null && b.st.d >= this.distance) {
        b.finishTime = this.time - (b.st.d - this.distance) / Math.max(b.st.v, 0.5);
        if (b.isPlayer) this._playerFinished();
      }
    }

    if (this.phase === 'finish') {
      this.finishWait -= dt;
      if (this.finishWait <= 0) {
        this.phase = 'done';
        this.on('finish', this.results());
      }
    }
  }

  _playerFinished() {
    this.phase = 'finish';
    this.finishWait = FINISH_WAIT;
    // The rest of the field is worked out now, so the result is ready when the player stops.
    for (const b of this.rivals) {
      if (b.finishTime == null) b.finishTime = projectFinishTime(b, b.crew, this.distance, this.time);
    }
    this.on('playerFinish');
  }

  _humanStroke(power) {
    const p = this.player;
    if (p.finishTime != null) return;
    if (p.st.stun > 0) {
      this.on('stunned');
      return;
    }
    const seat = p.seats[this.side];
    if (!canStroke(seat, this.time)) return;
    seat.lastAt = this.time;
    this._afterStroke(p, this.side, applyStroke(p.st, this.side, power, seat.cm), power);
  }

  _afterStroke(b, side, strength, power) {
    if (strength <= 0) return;
    const seat = b.seats[side];
    if (seat.kind === 'human') b.stats.strokes++;
    b.pulse[side] = Math.min(1, strength);
    const rower = b.model.rowers[side];
    rower.play('stroke', clamp(paddleStats(seat.cm).cooldown * 1.6, 0.35, 0.7));
    rower.bladeWorld(this.tmp);
    this.splash.emit(this.tmp.x, waveAt(this.tmp.x, this.tmp.z, this.clock) + 0.05, this.tmp.z, 3 + Math.round(strength * 5), 0.6 + strength * 0.5);
    if (b.isPlayer && seat.kind === 'human') this.on('stroke', { strength, power });
  }

  _animate(dt) {
    for (const b of this.boats) {
      b.pulse.L *= Math.exp(-dt * 2.5);
      b.pulse.R *= Math.exp(-dt * 2.5);
      b.model.rowers.L.update(dt);
      b.model.rowers.R.update(dt);
    }
  }

  /** Put each model where its state says. The fight sets its own places while it runs. */
  place(time) {
    this.clock = time;
    if (this.phase === 'fight') return;
    for (const b of this.boats) b.model.place(b.st.x, b.st.d, b.st.heading, time);
  }

  /** After a fight: the winner keeps going with a boost, the loser is stunned for a while. */
  endFight(rival, playerWon) {
    const winner = playerWon ? this.player : rival;
    const loser = playerWon ? rival : this.player;
    this.fights[playerWon ? 'won' : 'lost']++;
    winner.st.boost = 3;
    loser.st.stun = 3;
    loser.st.v *= 0.2;
    for (const b of [this.player, rival]) {
      b.st.heading = 0;
      b.st.yaw = 0;
    }
    // Move the two boats apart so they do not touch again at once.
    const dir = Math.sign(this.player.st.x - rival.st.x) || 1;
    this.player.st.x = clamp(this.player.st.x + dir * 1.6, -COURSE.halfWidth + 1, COURSE.halfWidth - 1);
    rival.st.x = clamp(rival.st.x - dir * 1.6, -COURSE.halfWidth + 1, COURSE.halfWidth - 1);
    this.immuneUntil = this.time + FIGHT_IMMUNITY;
    rival.atkUntil = 0;
    rival.nextThink = this.time + 8;
    this.phase = 'run';
  }

  // ---------------------------------------------------------------- read by the game

  /** Numbers for the on-screen display. */
  hud() {
    const p = this.player;
    const ranked = rankBoats(this.boats.map((b) => ({ b, d: b.st.d, finishTime: b.finishTime })));
    return {
      kmh: toKmh(p.st.v),
      time: this.phase === 'countdown' || this.phase === 'idle' ? 0 : this.time,
      d: Math.min(this.distance, p.st.d),
      distance: this.distance,
      rank: ranked.findIndex((r) => r.b === p) + 1,
      total: this.boats.length,
      dots: this.boats.map((b) => ({ css: b.style.css, name: b.style.name, p: clamp(b.st.d / this.distance, 0, 1), isPlayer: b.isPlayer })),
      pulse: p.pulse,
      heading: p.st.heading,
      stun: p.st.stun,
      boost: p.st.boost,
      side: this.side,
    };
  }

  results() {
    const ranked = rankBoats(this.boats.map((b) => ({ b, d: b.st.d, finishTime: b.finishTime })));
    const p = this.player;
    return {
      distance: this.distance,
      side: this.side,
      cm: p.seats[this.side].cm,
      rows: ranked.map((r, i) => ({ rank: i + 1, name: r.b.style.name, css: r.b.style.css, isPlayer: r.b.isPlayer, time: r.b.finishTime })),
      rank: ranked.findIndex((r) => r.b === p) + 1,
      time: p.finishTime,
      avgKmh: toKmh(this.distance / p.finishTime),
      topKmh: toKmh(p.stats.top),
      strokes: p.stats.strokes,
      fights: { ...this.fights },
    };
  }

  /** Where the camera should be this frame. */
  cameraFor(dt, mode, orbitT = 0) {
    const aspect = window.innerWidth / window.innerHeight;
    const wide = aspect < 1.2;
    if (mode === 'orbit') {
      // A slow sweep behind the start line, like a broadcast shot.
      const a = Math.sin(orbitT * 0.15) * 0.7;
      const r = wide ? 26 : 20;
      return { pos: new THREE.Vector3(Math.sin(a) * r, wide ? 8 : 6, -2 + Math.cos(a) * r), look: new THREE.Vector3(0, 1, -3), opts: { rate: 3, fov: 0 } };
    }
    const st = this.player.st;
    this.camHeading += (st.heading * 0.6 - this.camHeading) * (1 - Math.exp(-dt * 2));
    const fx = Math.sin(this.camHeading);
    const fz = -Math.cos(this.camHeading);
    const back = wide ? 8.4 : 6.2;
    const px = st.x;
    const pz = -st.d;
    const camLimit = COURSE.halfWidth + 0.1;
    return {
      pos: new THREE.Vector3(clamp(px - fx * back, -camLimit, camLimit), wide ? 4.0 : 3.1, pz - fz * back),
      look: new THREE.Vector3(px + fx * 10, 0.9, pz + fz * 10),
      opts: { rate: 6, fov: Math.min(8, st.v * 1.1) },
    };
  }
}
