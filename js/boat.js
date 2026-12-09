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
const BAND = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.8 });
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

function createRower(side, uniformMat) {
  const sx = side === 'L' ? -1 : 1;
  const root = new THREE.Group();
  root.position.set(sx * SEAT_X, 0.48, SEAT_Z);

  const body = new THREE.Group();
  root.add(body);
  const torsoMat = uniformMat.clone();
  torsoMat.emissive = new THREE.Color(0x000000);
  body.add(mesh(new THREE.BoxGeometry(0.46, 0.6, 0.28), torsoMat, 0, 0.38, 0));
  body.add(mesh(new THREE.SphereGeometry(0.17, 14, 10), SKIN, 0, 0.84, 0));
  body.add(mesh(new THREE.CylinderGeometry(0.178, 0.178, 0.06, 14), BAND, 0, 0.92, 0));
  for (const lx of [-0.12, 0.12]) body.add(mesh(new THREE.BoxGeometry(0.17, 0.5, 0.2), DARK, lx, -0.25, 0));

  // The rig is the shoulder. It swings the paddle.
  const rig = new THREE.Group();
  body.add(rig);
  rig.add(mesh(new THREE.BoxGeometry(0.1, 0.1, 0.46), torsoMat, 0, 0, -0.2));
  const paddle = new THREE.Group();
  paddle.position.set(0, 0, -0.36);
  rig.add(paddle);
  const shaft = mesh(new THREE.CylinderGeometry(0.025, 0.025, 1, 6), WOOD);
  const blade = mesh(new THREE.BoxGeometry(0.2, 0.42, 0.04), WOOD);
  paddle.add(shaft, blade, mesh(new THREE.BoxGeometry(0.2, 0.04, 0.04), WOOD, 0, 0.02, 0));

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
      r.rig.position.set(mode === 'row' ? sx * 0.3 : sx * 0.1, 0.62, mode === 'row' ? 0 : -0.1);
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
        swing = lerp(swing, 2.9, r.guard);
      }
      bodyX += r.hurt * 1.4;
      r.rig.rotation.set(swing, 0, (r.side === 'L' ? -1 : 1) * lean);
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
  const rowers = { L: createRower('L', uniformMat), R: createRower('R', uniformMat) };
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
