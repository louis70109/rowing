// The water fight after two boats hit. Two fighters on each boat. Team A is the player's boat.
// It tells the game about events with `on(type, data)`. It has no DOM and no sound.
import * as THREE from '../vendor/three/three.module.js';
import {
  FIGHT, aiAction, attackReady, createFighter, knockoutWinner, pickTarget, resolveHit, startAttack, timeoutWinner,
} from './rules.js';

const INTRO = 1.4;
const READY = 0.9;
const OVER = 2.3;
const GAP = 1.05; // half the distance between the two boat centers
const ease = (t) => 1 - (1 - t) ** 3;
const rand = (a, b) => a + Math.random() * (b - a);

export class Fight {
  constructor(world) {
    this.world = world;
    this.on = () => {};
    this.phase = 'none'; // intro | ready | active | over | none
    this.tmp = new THREE.Vector3();
  }

  start(race, rival, nickname) {
    this.race = race;
    this.rival = rival;
    const player = race.player;
    const left = player.st.x <= rival.st.x ? player : rival;
    this.leftBoat = left;
    this.cx = (player.st.x + rival.st.x) / 2;
    this.d = (player.st.d + rival.st.d) / 2;
    this.t = 0;
    this.phase = 'intro';
    this.timeLeft = FIGHT.timeLimit;
    this.pending = [];
    this.result = null;

    // Each boat slides to its place in the arena.
    this.slots = [player, rival].map((b) => {
      const to = b === left ? this.cx - GAP : this.cx + GAP;
      return { boat: b, from: { x: b.st.x, d: b.st.d, h: b.st.heading }, to };
    });

    this.all = [];
    for (const boat of [player, rival]) {
      const faceRight = boat === left; // the left boat faces the right boat
      for (const side of ['L', 'R']) {
        const seat = boat.seats[side];
        const human = boat === player && seat.kind === 'human';
        const rower = boat.model.rowers[side];
        rower.setMode('fight', faceRight ? -Math.PI / 2 : Math.PI / 2);
        rower.blocking = false;
        const f = createFighter({ cm: seat.cm, human, hpScale: human ? 1 : rand(0.85, 1.15) });
        const name = human ? nickname || '你' : boat === player ? '隊友 NPC' : `${boat.style.name}·${side === 'L' ? '左' : '右'}`;
        this.all.push({ f, boat, side, rower, name, human, team: boat === player ? 'A' : 'B', think: rand(0.3, 0.8), blockUntil: 0 });
      }
    }
    this.teamA = this.all.filter((e) => e.team === 'A');
    this.teamB = this.all.filter((e) => e.team === 'B');
    this.human = this.all.find((e) => e.human);
    this.on('intro');
  }

  /** The player's action. A stroke is an attack. */
  input(action) {
    if (this.phase !== 'active' || !this.human || this.human.f.ko) return;
    if (action.type === 'stroke') this._attack(this.human, action.power);
    else if (action.type === 'block') this.human.f.blocking = action.down;
  }

  _attack(e, swing = 1) {
    if (!attackReady(e.f)) return;
    startAttack(e.f);
    e.rower.play('attack', 0.55);
    this.pending.push({ at: this.t + FIGHT.hitDelay, att: e, swing });
    this.on('swing', e);
  }

  _hit({ att, swing }) {
    if (att.f.ko) return;
    const enemies = att.team === 'A' ? this.teamB : this.teamA;
    const picked = pickTarget(enemies.map((e) => e.f));
    if (!picked) return;
    const target = enemies.find((e) => e.f === picked);
    const blocked = target.f.blocking;
    const dmg = resolveHit(att.f, target.f, swing);
    if (dmg <= 0) return;
    target.rower.hurt = 0.25;
    this.world.shake(blocked ? 0.05 : 0.12);
    target.rower.root.getWorldPosition(this.tmp);
    const point = this.tmp.clone().setY(this.tmp.y + 1.7);
    this.on('hit', { target, dmg, blocked, point });
    if (target.f.ko) {
      target.rower.ko = 0.001;
      target.f.blocking = false;
      this.on('ko', { target, point });
    }
  }

  _think(e, dt) {
    if (e.f.ko || e.human) return;
    if (e.f.blocking && this.t >= e.blockUntil) e.f.blocking = false;
    e.think -= dt;
    if (e.think > 0) return;
    e.think = rand(0.25, 0.55);
    const act = aiAction(e.f, Math.random, 0.75);
    if (act === 'attack') this._attack(e);
    else if (act === 'block' && !e.f.blocking) {
      e.f.blocking = true;
      e.blockUntil = this.t + 0.45;
    }
  }

  update(dt, time) {
    this.t += dt;
    if (this.phase === 'intro' || this.phase === 'ready' || this.phase === 'active' || this.phase === 'over') this._slide(time);
    for (const e of this.all) {
      e.f.cd = Math.max(0, e.f.cd - dt);
      e.rower.blocking = e.f.blocking && !e.f.ko;
      e.rower.update(dt);
    }

    if (this.phase === 'intro' && this.t >= INTRO) {
      this.phase = 'ready';
      this.t = 0;
      this.on('ready');
    } else if (this.phase === 'ready' && this.t >= READY) {
      this.phase = 'active';
      this.t = 0;
      this.on('active');
    } else if (this.phase === 'active') {
      this.timeLeft = Math.max(0, this.timeLeft - dt);
      for (const e of this.all) this._think(e, dt);
      for (let i = this.pending.length - 1; i >= 0; i--) {
        if (this.t >= this.pending[i].at) this._hit(this.pending.splice(i, 1)[0]);
      }
      const ko = knockoutWinner(this.teamA.map((e) => e.f), this.teamB.map((e) => e.f));
      const winner = ko ?? (this.timeLeft <= 0 ? timeoutWinner(this.teamA.map((e) => e.f), this.teamB.map((e) => e.f)) : null);
      if (winner) {
        this.phase = 'over';
        this.t = 0;
        this.result = { playerWon: winner === 'A', timeout: ko == null };
        for (const e of this.all) e.f.blocking = false;
        this.on('over', this.result);
      }
    } else if (this.phase === 'over' && this.t >= OVER) {
      this.phase = 'none';
      for (const e of this.all) e.rower.reset();
      this.on('end', this.result);
    }
  }

  /** Slide both boats from where they hit to their places in the arena. */
  _slide(time) {
    const k = ease(Math.min(1, (this.phase === 'intro' ? this.t : INTRO) / (INTRO * 0.8)));
    for (const s of this.slots) {
      const x = s.from.x + (s.to - s.from.x) * k;
      const d = s.from.d + (this.d - s.from.d) * k;
      s.boat.model.place(x, d, s.from.h * (1 - k), time);
    }
  }

  hud() {
    const mk = (e) => ({ name: e.name, hp: e.f.hp, max: e.f.maxHp, human: e.human, ko: e.f.ko, cd: e.f.cd, cdMax: e.f.cooldown, blocking: e.f.blocking });
    const leftTeam = this.leftBoat === this.race.player ? this.teamA : this.teamB;
    const rightTeam = leftTeam === this.teamA ? this.teamB : this.teamA;
    return { phase: this.phase, timeLeft: this.timeLeft, left: leftTeam.map(mk), right: rightTeam.map(mk), playerOnLeft: leftTeam === this.teamA };
  }

  cameraFor() {
    const wide = window.innerWidth / window.innerHeight < 1.2;
    return {
      pos: new THREE.Vector3(this.cx, wide ? 3.4 : 3.0, -this.d + (wide ? 9 : 7.4)),
      look: new THREE.Vector3(this.cx, 1.4, -this.d),
      opts: { rate: 3.2, fov: wide ? 0 : -9 },
    };
  }
}
