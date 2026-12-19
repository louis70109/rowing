// Boat and rower models. A boat has two seats: left (L) and right (R).
// Boat space: the bow points to -Z, up is +Y, the right side is +X.
import * as THREE from '../vendor/three/three.module.js';
import { waveAt } from './scene.js';

export const BOAT_STYLES = [
  { name: '赤龍', hull: 0xe63946, trim: 0xffd166, css: '#ff5d6c' },
  { name: '金龍', hull: 0xf4a300, trim: 0xfff1c1, css: '#ffc233' },
  { name: '翠龍', hull: 0x1fa971, trim: 0xe8fff3, css: '#3fd99a' },
  { name: '紫龍', hull: 0x8b5cf6, trim: 0xf3e8ff, css: '#b08cff' },
];

const SEAT_X = 0.42;
const SEAT_Z = 0.3;
const SKIN = new THREE.MeshStandardMaterial({ color: 0xf1c27d, roughness: 0.8 });
const WOOD = new THREE.MeshStandardMaterial({ color: 0xc89b5c, roughness: 0.7, flatShading: true });
const DARK = new THREE.MeshStandardMaterial({ color: 0x1b1b1b, roughness: 0.6 });
const WHITE = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.4 });

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const lerp = (a, b, t) => a + (b - a) * t;
const easeOut = (t) => 1 - (1 - t) ** 3;
const easeInOut = (t) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2);

/** A box whose ends narrow to a point and curve up, like a canoe. */
function hullGeometry(width, height, length) {
  const g = new THREE.BoxGeometry(width, height, length, 6, 1, 18);
  const p = g.attributes.position;
  const half = length / 2;
  for (let i = 0; i < p.count; i++) {
    const t = Math.abs(p.getZ(i)) / half;
    p.setX(i, p.getX(i) * (1 - 0.84 * t ** 2.4));
    p.setY(i, p.getY(i) + 0.5 * t ** 2.2);
  }
  g.computeVertexNormals();
  return g;
}

const HULL_GEO = hullGeometry(1.6, 0.6, 6.2);
const RAIL_GEO = hullGeometry(1.7, 0.1, 6.3);

function mesh(geo, mat, x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  return m;
}

// ---------------------------------------------------------------- rowers

const UP = new THREE.Vector3(0, 1, 0);
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _one = new THREE.Vector3(1, 1, 1);

/** A matrix from a position, a rotation (x, y, z in radians) and a scale. */
function xf(p, r = [0, 0, 0], s = [1, 1, 1]) {
  return new THREE.Matrix4().compose(new THREE.Vector3(...p), _q.setFromEuler(_e.set(...r)), _one.clone().set(...s));
}

/** Join many parts into one geometry. A rower has many small parts, so this saves draw calls. */
function merge(parts) {
  const pos = [];
  const nor = [];
  let n = 0;
  for (const [geo, matrix] of parts) {
    const g = geo.index ? geo.toNonIndexed() : geo.clone();
    g.applyMatrix4(matrix);
    pos.push(g.attributes.position.array);
    nor.push(g.attributes.normal.array);
    n += g.attributes.position.array.length;
    g.dispose();
    geo.dispose();
  }
  const cat = (list) => {
    const out = new Float32Array(n);
    let at = 0;
    for (const a of list) {
      out.set(a, at);
      at += a.length;
    }
    return out;
  };
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(cat(pos), 3));
  out.setAttribute('normal', new THREE.BufferAttribute(cat(nor), 3));
  return out;
}

// Small parts use few segments. Only the head and the body are smooth.
const sph = (r, w = 10, h = 7) => new THREE.SphereGeometry(r, w, h);
const cap = (r, l) => new THREE.CapsuleGeometry(r, l, 3, 10);

// Arm bones. The hand always grips the paddle: a two-bone solver finds the elbow.
const UPPER = 0.27;
const FORE = 0.27;
const SHOULDER_X = 0.2;
const SHOULDER_Y = 0.5;
const GRIP_GAP = 0.3; // the lower hand holds the shaft this far below the top grip
const SKINS = [0xf1c27d, 0xd9a46c];
// A little glow keeps faces warm on the side that the sun does not reach.
const SKIN_MATS = SKINS.map((c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.8, emissive: 0x7a4a22, emissiveIntensity: 0.4 }));
const SHORTS = new THREE.MeshStandardMaterial({ color: 0x24324a, roughness: 0.8 });
const SHOE = new THREE.MeshStandardMaterial({ color: 0xf4f1de, roughness: 0.6 });
const FACE = new THREE.MeshStandardMaterial({ color: 0x1a1210, roughness: 0.7 });

let SHARED = null;
/** Geometry that every rower shares. Built on first use. */
function sharedParts() {
  if (SHARED) return SHARED;
  const head = [0, 0.77, 0];
  const hair = (bun) => {
    const parts = [[new THREE.SphereGeometry(0.192, 20, 10, 0, Math.PI * 2, 0, Math.PI * 0.56), xf([0, 0.775, 0.008], [0.38, 0, 0])]];
    if (bun) parts.push([sph(0.065), xf([0, 0.87, 0.12])]);
    for (const s of [-1, 1]) parts.push([sph(0.026), xf([s * 0.065, 0.775, -0.158])]);
    parts.push([new THREE.TorusGeometry(0.045, 0.009, 5, 12, Math.PI), xf([0, 0.718, -0.168], [0.15, 0, Math.PI])]);
    return merge(parts);
  };
  SHARED = {
    shirt: merge([
      [new THREE.CapsuleGeometry(0.17, 0.24, 6, 16), xf([0, 0.3, 0], [0, 0, 0], [1, 1, 0.8])],
      [sph(0.075), xf([-SHOULDER_X, SHOULDER_Y, 0])],
      [sph(0.075), xf([SHOULDER_X, SHOULDER_Y, 0])],
    ]),
    skin: merge([
      [new THREE.CylinderGeometry(0.055, 0.06, 0.1, 10), xf([0, 0.6, 0])],
      [sph(0.18, 20, 14), xf(head)],
      [sph(0.04), xf([-0.178, 0.76, 0.01], [0, 0, 0], [0.6, 1, 0.9])],
      [sph(0.04), xf([0.178, 0.76, 0.01], [0, 0, 0], [0.6, 1, 0.9])],
      [sph(0.03), xf([0, 0.745, -0.178])],
      [cap(0.058, 0.1), xf([-0.095, -0.3, 0])],
      [cap(0.058, 0.1), xf([0.095, -0.3, 0])],
    ]),
    hair: [hair(false), hair(true)],
    shorts: merge([
      [sph(1), xf([0, -0.01, 0], [0, 0, 0], [0.19, 0.1, 0.15])],
      [cap(0.085, 0.06), xf([-0.095, -0.1, 0])],
      [cap(0.085, 0.06), xf([0.095, -0.1, 0])],
    ]),
    shoes: merge([
      [sph(1), xf([-0.095, -0.45, -0.03], [0, 0, 0], [0.07, 0.05, 0.11])],
      [sph(1), xf([0.095, -0.45, -0.03], [0, 0, 0], [0.07, 0.05, 0.11])],
    ]),
    // The headband and the small badge on the back are in the trim color.
    trim: merge([
      [new THREE.TorusGeometry(0.178, 0.02, 6, 24), xf([0, 0.815, 0], [Math.PI / 2 - 0.1, 0, 0])],
      [new THREE.CircleGeometry(0.058, 16), xf([0, 0.33, 0.1445])],
    ]),
    badge: new THREE.CircleGeometry(0.1, 20),
    upperArm: cap(0.05, UPPER - 0.1),
    foreArm: cap(0.04, FORE - 0.08),
    hand: sph(0.052, 10, 8),
    tail: new THREE.BoxGeometry(0.045, 0.2, 0.012),
    shaft: new THREE.CylinderGeometry(0.026, 0.026, 1, 8),
    blade: new THREE.CapsuleGeometry(0.1, 0.22, 4, 10),
    grip: new THREE.CapsuleGeometry(0.024, 0.17, 4, 8),
  };
  return SHARED;
}

// Scratch objects for the arm solver.
const _d = new THREE.Vector3();
const _u = new THREE.Vector3();
const _p = new THREE.Vector3();
const _m = new THREE.Matrix4();

/** Two bones from the shoulder S to the target T. `pole` says which way the elbow bends. Writes elbow and hand. */
function solveArm(S, T, pole, elbow, hand) {
  _d.copy(T).sub(S);
  const len = _d.length();
  if (len > 1e-5) _u.copy(_d).divideScalar(len);
  else _u.set(0, 0, -1);
  const d = clamp(len, 0.03, UPPER + FORE - 0.004);
  hand.copy(S).addScaledVector(_u, d);
  const a = (UPPER * UPPER - FORE * FORE + d * d) / (2 * d);
  const h = Math.sqrt(Math.max(0, UPPER * UPPER - a * a));
  _p.copy(pole).addScaledVector(_u, -pole.dot(_u)).normalize();
  elbow.copy(S).addScaledVector(_u, a).addScaledVector(_p, h);
}

/** A mesh of a capsule that runs from point a to point b. */
function aim(m, a, b) {
  m.position.copy(a).add(b).multiplyScalar(0.5);
  m.quaternion.setFromUnitVectors(UP, _d.copy(b).sub(a).normalize());
}

function createRower(side, uniformMat, trimMat) {
  const sx = side === 'L' ? -1 : 1;
  const variant = side === 'L' ? 0 : 1;
  const S = sharedParts();
  const skinMat = SKIN_MATS[variant];
  const root = new THREE.Group();
  root.position.set(sx * SEAT_X, 0.48, SEAT_Z);

  const body = new THREE.Group();
  root.add(body);
  const torsoMat = uniformMat.clone();
  torsoMat.emissive = new THREE.Color(0x000000);
  body.add(new THREE.Mesh(S.shirt, torsoMat));
  body.add(new THREE.Mesh(S.skin, skinMat));
  body.add(new THREE.Mesh(S.hair[variant], FACE));
  body.add(new THREE.Mesh(S.shorts, SHORTS));
  body.add(new THREE.Mesh(S.shoes, SHOE));
  body.add(new THREE.Mesh(S.trim, trimMat));
  body.add(mesh(S.badge, WHITE, 0, 0.33, 0.141));

  // The headband has two tails that flutter.
  const tails = [-1, 1].map((s) => {
    const t = new THREE.Group();
    t.position.set(s * 0.025, 0.8, 0.178);
    const strip = new THREE.Mesh(S.tail, trimMat);
    strip.position.y = -0.1;
    t.add(strip);
    body.add(t);
    return t;
  });

  // The rig pivots around the lower hand. The paddle hangs from its top grip.
  const rig = new THREE.Group();
  body.add(rig);
  const paddle = new THREE.Group();
  paddle.position.set(0, GRIP_GAP, 0);
  rig.add(paddle);
  const shaft = new THREE.Mesh(S.shaft, WOOD);
  const blade = new THREE.Mesh(S.blade, uniformMat);
  blade.scale.z = 0.2;
  const grip = new THREE.Mesh(S.grip, WOOD);
  grip.rotation.z = Math.PI / 2;
  grip.position.y = 0.02;
  paddle.add(shaft, blade, grip);

  // Left paddle: the left hand is low on the shaft and the right hand is on the top grip. The right paddle is the reverse.
  const arms = ['L', 'R'].map((which) => {
    const s = which === 'L' ? -1 : 1;
    const upper = new THREE.Mesh(S.upperArm, torsoMat);
    const fore = new THREE.Mesh(S.foreArm, skinMat);
    const hand = new THREE.Mesh(S.hand, skinMat);
    body.add(upper, fore, hand);
    return {
      shoulder: new THREE.Vector3(s * SHOULDER_X, SHOULDER_Y, 0),
      pole: new THREE.Vector3(s * 0.6, -1, 0.35),
      low: which === side, // this hand holds the shaft
      upper,
      fore,
      hand,
      elbow: new THREE.Vector3(),
      tip: new THREE.Vector3(),
      target: new THREE.Vector3(),
    };
  });

  const r = {
    side,
    root,
    body,
    rig,
    blade,
    torsoMat,
    mode: 'row', // row | fight
    anim: { kind: 'idle', t: 99, dur: 0.5 },
    hurt: 0,
    ko: 0,
    guard: 0,
    blocking: false,
    facing: 0,
    standing: 0,
    paddleM: 1.1,
    clock: variant * 1.7,

    setPaddle(cm) {
      r.paddleM = cm / 100;
      shaft.scale.y = r.paddleM;
      shaft.position.y = -r.paddleM / 2;
      blade.position.y = -r.paddleM + 0.08;
    },
    play(kind, dur) {
      r.anim.kind = kind;
      r.anim.t = 0;
      r.anim.dur = dur;
    },
    setMode(mode, facing = 0) {
      r.mode = mode;
      r.facing = facing;
      // The pivot is the lower hand: out at the side when rowing, in front of the chest when fighting.
      if (mode === 'row') rig.position.set(sx * 0.34, 0.38, -0.32);
      else rig.position.set(sx * 0.14, 0.5, -0.3);
    },
    reset() {
      r.hurt = 0;
      r.ko = 0;
      r.guard = 0;
      r.blocking = false;
      r.anim.t = 99;
      r.root.visible = true;
      r.root.rotation.set(0, 0, 0);
      r.torsoMat.emissive.setHex(0x000000);
      r.setMode('row');
    },
    bladeWorld(out) {
      return blade.getWorldPosition(out);
    },
    update(dt) {
      r.anim.t += dt;
      r.clock += dt;
      r.hurt = Math.max(0, r.hurt - dt);
      const u = clamp(r.anim.t / r.anim.dur, 0, 1);
      let swing;
      let lean;
      let bodyX = 0;
      const fight = r.mode === 'fight';
      if (!fight) {
        lean = 0.5;
        if (r.anim.kind === 'stroke' && u < 1) {
          swing = u < 0.4 ? lerp(0.65, -0.65, easeOut(u / 0.4)) : lerp(-0.65, 0.65, easeInOut((u - 0.4) / 0.6));
        } else swing = 0.65;
        bodyX = -swing * 0.28;
      } else {
        lean = 0.1;
        swing = 0.8;
        if (r.anim.kind === 'attack' && u < 1) {
          if (u < 0.3) swing = lerp(0.8, -2.3, easeOut(u / 0.3));
          else if (u < 0.45) swing = lerp(-2.3, 1.3, (u - 0.3) / 0.15);
          else swing = lerp(1.3, 0.8, easeInOut((u - 0.45) / 0.55));
          bodyX = u < 0.3 ? 0.15 * (u / 0.3) : u < 0.45 ? lerp(0.15, -0.3, (u - 0.3) / 0.15) : lerp(-0.3, 0, (u - 0.45) / 0.55);
        }
        r.guard += ((r.blocking ? 1 : 0) - r.guard) * Math.min(1, dt * 18);
        // Block: hold the paddle flat across the chest.
        swing = lerp(swing, 0.1, r.guard);
        lean = lerp(lean, 1.45, r.guard);
      }
      bodyX += r.hurt * 1.4;
      rig.rotation.set(swing, 0, sx * lean);
      r.body.rotation.x = bodyX;

      const targetStand = fight ? 0.5 : 0;
      r.standing += (targetStand - r.standing) * Math.min(1, dt * 10);
      r.root.rotation.y += (r.facing - r.root.rotation.y) * Math.min(1, dt * 10);

      if (r.ko > 0) {
        r.ko += dt;
        const k = Math.min(1, r.ko / 0.7);
        r.root.rotation.z = (r.side === 'L' ? 1 : -1) * k * 1.5;
        r.root.position.y = 0.48 + r.standing - k * 1.5;
        if (r.ko > 1.2) r.root.visible = false;
      } else {
        r.root.position.y = 0.48 + r.standing;
      }
      r.torsoMat.emissive.setHex(r.hurt > 0 ? 0xff2200 : 0x000000);
      r.torsoMat.emissiveIntensity = r.hurt > 0 ? Math.min(1, r.hurt * 6) : 0;
      if (!r.root.visible) return;

      // The tails of the headband flutter.
      for (let i = 0; i < 2; i++) {
        tails[i].rotation.set(0.5 + Math.sin(r.clock * 8 + i * 1.3) * 0.18, 0, (i ? 1 : -1) * (0.12 + Math.sin(r.clock * 6 + i) * 0.08));
      }

      // Put each hand on the paddle, then bend the arm to match.
      rig.updateMatrix();
      paddle.updateMatrix();
      _m.multiplyMatrices(rig.matrix, paddle.matrix);
      for (const a of arms) {
        a.target.set(0, a.low ? -GRIP_GAP : 0.01, 0).applyMatrix4(_m);
        solveArm(a.shoulder, a.target, a.pole, a.elbow, a.tip);
        aim(a.upper, a.shoulder, a.elbow);
        aim(a.fore, a.elbow, a.tip);
        a.hand.position.copy(a.tip);
      }
    },
  };
  r.setPaddle(110);
  r.setMode('row');
  return r;
}

export function createBoat(style) {
  const group = new THREE.Group();
  group.rotation.order = 'YXZ';
  const hullMat = new THREE.MeshStandardMaterial({ color: style.hull, roughness: 0.55, flatShading: true });
  const trimMat = new THREE.MeshStandardMaterial({ color: style.trim, roughness: 0.5, flatShading: true });

  group.add(mesh(HULL_GEO, hullMat, 0, 0.15, 0));
  group.add(mesh(RAIL_GEO, trimMat, 0, 0.47, 0));
  group.add(mesh(new THREE.BoxGeometry(1.3, 0.07, 0.5), WOOD, 0, 0.5, SEAT_Z));

  // Dragon head at the bow
  const neck = mesh(new THREE.BoxGeometry(0.3, 0.9, 0.32), hullMat, 0, 1.3, -2.95);
  neck.rotation.x = -0.35;
  const head = mesh(new THREE.BoxGeometry(0.5, 0.42, 0.9), hullMat, 0, 1.78, -3.3);
  const snout = mesh(new THREE.BoxGeometry(0.38, 0.22, 0.5), trimMat, 0, 1.66, -3.9);
  group.add(neck, head, snout);
  for (const s of [-1, 1]) {
    const horn = mesh(new THREE.ConeGeometry(0.08, 0.55, 6), trimMat, s * 0.16, 2.15, -3.15);
    horn.rotation.x = 0.5;
    group.add(horn);
    group.add(mesh(new THREE.SphereGeometry(0.085, 8, 6), WHITE, s * 0.26, 1.86, -3.5));
    group.add(mesh(new THREE.SphereGeometry(0.04, 6, 6), DARK, s * 0.32, 1.86, -3.55));
  }
  group.add(mesh(new THREE.BoxGeometry(0.08, 0.28, 0.7), trimMat, 0, 2.05, -3.25));

  // Tail at the stern
  const tail = mesh(new THREE.BoxGeometry(0.2, 0.5, 0.3), hullMat, 0, 0.95, 3.05);
  tail.rotation.x = 0.4;
  const tip = mesh(new THREE.ConeGeometry(0.13, 0.4, 6), trimMat, 0, 1.3, 3.3);
  tip.rotation.x = 0.7;
  group.add(tail, tip);

  const uniformMat = new THREE.MeshStandardMaterial({ color: style.hull, roughness: 0.8 });
  const rowers = { L: createRower('L', uniformMat, trimMat), R: createRower('R', uniformMat, trimMat) };
  group.add(rowers.L.root, rowers.R.root);

  const tmpA = new THREE.Vector3();
  return {
    style,
    group,
    rowers,
    /** Place the boat on the water. `d` is distance along the course. */
    place(x, d, heading, t) {
      const s = Math.sin(heading);
      const c = Math.cos(heading);
      const hBow = waveAt(x + s * 3, -(d + c * 3), t);
      const hStern = waveAt(x - s * 3, -(d - c * 3), t);
      const hRight = waveAt(x + c * 0.8, -(d - s * 0.8), t);
      const hLeft = waveAt(x - c * 0.8, -(d + s * 0.8), t);
      group.position.set(x, (hBow + hStern) * 0.5 * 0.9 + 0.02, -d);
      group.rotation.set(Math.atan((hBow - hStern) / 6), -heading, Math.atan((hRight - hLeft) / 1.6));
    },
    /** A circle around the boat's center, used to aim splashes. */
    center: () => group.getWorldPosition(tmpA),
  };
}

const dotTexture = () => {
  const c = document.createElement('canvas');
  c.width = c.height = 32;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(16, 16, 0, 16, 16, 16);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 32, 32);
  return new THREE.CanvasTexture(c);
};

/** Water droplets. One pool of points for the whole game. */
export function createSplash(scene) {
  const MAX = 260;
  const pos = new Float32Array(MAX * 3).fill(-100);
  const vel = new Float32Array(MAX * 3);
  const life = new Float32Array(MAX);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const points = new THREE.Points(
    geo,
    new THREE.PointsMaterial({ size: 0.32, map: dotTexture(), transparent: true, depthWrite: false, opacity: 0.9 }),
  );
  points.frustumCulled = false;
  scene.add(points);
  let next = 0;
  return {
    emit(x, y, z, count, power = 1) {
      for (let n = 0; n < count; n++) {
        const i = next;
        next = (next + 1) % MAX;
        pos.set([x, y, z], i * 3);
        vel.set([(Math.random() - 0.5) * 2.2 * power, (1.5 + Math.random() * 2.2) * power, (Math.random() - 0.5) * 2.2 * power], i * 3);
        life[i] = 0.5 + Math.random() * 0.3;
      }
    },
    update(dt) {
      for (let i = 0; i < MAX; i++) {
        if (life[i] <= 0) continue;
        life[i] -= dt;
        if (life[i] <= 0) {
          pos[i * 3 + 1] = -100;
          continue;
        }
        vel[i * 3 + 1] -= 9 * dt;
        pos[i * 3] += vel[i * 3] * dt;
        pos[i * 3 + 1] += vel[i * 3 + 1] * dt;
        pos[i * 3 + 2] += vel[i * 3 + 2] * dt;
      }
      geo.attributes.position.needsUpdate = true;
    },
  };
}
