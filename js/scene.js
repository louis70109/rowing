// The 3D world: sky, water, course, shore, lights and the camera.
import * as THREE from '../vendor/three/three.module.js';
import { COURSE } from './rules.js';

export const MAX_DISTANCE = 200;
const HORIZON = 0xcfe6f2;
const BOW = 3; // the bow is 3 m ahead of the boat position. The lines are drawn at the bow.
const BOARD_X = 13.8; // distance boards stand on the sand strip, outside the boats (x up to 12.45).

/** Wave height. The water shader uses the same formula, so floating things match it. */
export function waveAt(x, z, t) {
  return Math.sin(x * 0.35 + t * 1.2) * 0.12 + Math.sin(z * 0.22 - t * 0.9) * 0.1 + Math.sin((x + z) * 0.6 + t * 1.7) * 0.05;
}

const WATER_VERT = /* glsl */ `
  uniform float uTime;
  varying vec3 vWorld;
  varying float vH;
  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    float h = sin(wp.x * 0.35 + uTime * 1.2) * 0.12
            + sin(wp.z * 0.22 - uTime * 0.9) * 0.1
            + sin((wp.x + wp.z) * 0.6 + uTime * 1.7) * 0.05;
    wp.y += h;
    vWorld = wp.xyz;
    vH = h;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const WATER_FRAG = /* glsl */ `
  uniform float uTime;
  uniform vec3 uDeep;
  uniform vec3 uShallow;
  uniform vec3 uHorizon;
  uniform vec2 uFog;
  varying vec3 vWorld;
  varying float vH;
  void main() {
    vec3 col = mix(uDeep, uShallow, clamp(0.5 + vH * 2.4, 0.0, 1.0));
    float r = sin(vWorld.x * 1.7 + uTime * 1.6) * sin(vWorld.z * 1.3 - uTime * 1.1)
            + sin((vWorld.x - vWorld.z) * 0.9 + uTime * 0.8);
    col += smoothstep(1.2, 1.9, r) * 0.16;
    col = mix(col, uHorizon, smoothstep(uFog.x, uFog.y, distance(cameraPosition, vWorld)));
    gl_FragColor = vec4(col, 1.0);
    #include <colorspace_fragment>
  }
`;

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function labelTexture(text, { w = 512, h = 128, bg = '#b3122a', fg = '#ffd166', font = 'bold 64px' } = {}) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d');
  g.fillStyle = bg;
  g.fillRect(0, 0, w, h);
  g.strokeStyle = fg;
  g.lineWidth = 6;
  g.strokeRect(8, 8, w - 16, h - 16);
  g.fillStyle = fg;
  g.font = `${font} "Noto Sans TC","PingFang TC","Microsoft JhengHei",system-ui,sans-serif`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(text, w / 2, h / 2 + 4);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function banner(text, width, height, opts) {
  const tex = labelTexture(text, opts);
  return new THREE.Mesh(new THREE.PlaneGeometry(width, height), new THREE.MeshBasicMaterial({ map: tex }));
}

function skyTexture() {
  const c = document.createElement('canvas');
  c.width = 4;
  c.height = 256;
  const g = c.getContext('2d');
  const grad = g.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0, '#3f8fd6');
  grad.addColorStop(0.55, '#9fd0ee');
  grad.addColorStop(1, '#e9f4f8');
  g.fillStyle = grad;
  g.fillRect(0, 0, 4, 256);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function disposeTree(obj) {
  obj.traverse((o) => {
    if (o.isInstancedMesh) o.dispose(); // frees the per-instance buffers
    if (o.geometry) o.geometry.dispose();
    if (o.material) {
      if (o.material.map) o.material.map.dispose();
      o.material.dispose();
    }
  });
}

function buildScenery() {
  const g = new THREE.Group();
  const rand = mulberry32(20241);
  const behind = 170; // scenery also fills the space behind the start line, for the menu view
  const len = MAX_DISTANCE + 360 + behind;
  const mid = behind - len / 2;
  const flat = (color) => new THREE.MeshStandardMaterial({ color, flatShading: true, roughness: 1 });

  for (const s of [-1, 1]) {
    const bank = new THREE.Mesh(new THREE.BoxGeometry(80, 1.6, len), flat(0x5f9e57));
    bank.position.set(s * (13.4 + 40), -0.25, mid);
    g.add(bank);
    const sand = new THREE.Mesh(new THREE.BoxGeometry(1.6, 1.62, len), flat(0xe3cf9b));
    sand.position.set(s * 13.4, -0.25, mid);
    g.add(sand);
  }

  // Trees
  const treeCount = 340;
  const foliage = new THREE.InstancedMesh(new THREE.ConeGeometry(1.3, 3.6, 6), flat(0x2f7d46), treeCount);
  const trunk = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.16, 0.22, 1.2, 5), flat(0x6b4a2f), treeCount);
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  for (let i = 0; i < treeCount; i++) {
    const side = rand() < 0.5 ? -1 : 1;
    const x = side * (16 + rand() * 40);
    const z = behind - rand() * len;
    const s = 0.7 + rand() * 0.9;
    m.compose(new THREE.Vector3(x, 0.55 + 1.2 + 1.8 * s, z), q, new THREE.Vector3(s, s, s));
    foliage.setMatrixAt(i, m);
    m.compose(new THREE.Vector3(x, 0.55 + 0.6 * s, z), q, new THREE.Vector3(s, s, s));
    trunk.setMatrixAt(i, m);
  }
  g.add(trunk, foliage);

  // Mountains, far away, fade into the fog
  const mountainMats = [flat(0x4f7f6a), flat(0x5c8c8a), flat(0x6a8fa0)];
  for (let i = 0; i < 32; i++) {
    const side = i % 2 ? -1 : 1;
    const r = 40 + rand() * 50;
    const h = 45 + rand() * 70;
    const mt = new THREE.Mesh(new THREE.ConeGeometry(r, h, 6), mountainMats[i % 3]);
    mt.position.set(side * (110 + rand() * 90), h / 2 - 2, behind - (i / 32) * len - rand() * 40);
    mt.rotation.y = rand() * 3;
    g.add(mt);
  }
  for (let i = 0; i < 6; i++) {
    const r = 70 + rand() * 40;
    const h = 60 + rand() * 60;
    const mt = new THREE.Mesh(new THREE.ConeGeometry(r, h, 6), mountainMats[i % 3]);
    mt.position.set(-150 + i * 60, h / 2 - 2, -(MAX_DISTANCE + 330) - rand() * 40);
    g.add(mt);
  }

  // Red lanterns on poles along both banks
  const step = 12;
  const n = Math.floor(len / step);
  const poles = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.05, 0.06, 3.2, 5), flat(0x4a3a2a), n * 2);
  const lamps = new THREE.InstancedMesh(
    new THREE.SphereGeometry(0.3, 10, 8),
    new THREE.MeshStandardMaterial({ color: 0xe63946, emissive: 0xc1121f, emissiveIntensity: 0.7, roughness: 0.6 }),
    n * 2,
  );
  let k = 0;
  for (let i = 0; i < n; i++) {
    for (const s of [-1, 1]) {
      const z = behind - i * step;
      m.compose(new THREE.Vector3(s * 13.4, 1.9, z), q, new THREE.Vector3(1, 1, 1));
      poles.setMatrixAt(k, m);
      m.compose(new THREE.Vector3(s * 13.4, 3.7, z), q, new THREE.Vector3(1, 1.25, 1));
      lamps.setMatrixAt(k, m);
      k++;
    }
  }
  g.add(poles, lamps);
  return g;
}

/** Lane ropes' buoys, start and finish gates, and distance boards. Built again when the distance changes. */
function buildCourse(distance) {
  const g = new THREE.Group();
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const white = new THREE.Color(0xffffff);
  const red = new THREE.Color(0xe63946);

  const lines = [-10, -5, 0, 5, 10];
  const step = 5;
  const perLine = Math.floor((distance + 24) / step) + 1;
  const buoys = new THREE.InstancedMesh(new THREE.SphereGeometry(0.2, 8, 6), new THREE.MeshStandardMaterial({ roughness: 0.5 }), lines.length * perLine);
  let k = 0;
  for (const x of lines) {
    for (let i = 0; i < perLine; i++) {
      m.compose(new THREE.Vector3(x, 0.1, 6 - i * step), q, new THREE.Vector3(1, 1, 1));
      buoys.setMatrixAt(k, m);
      buoys.setColorAt(k, i % 2 ? white : red);
      k++;
    }
  }
  g.add(buoys);

  const gate = (z, text, color) => {
    const stripe = new THREE.Mesh(new THREE.PlaneGeometry(COURSE.halfWidth * 2, 0.7), new THREE.MeshBasicMaterial({ color }));
    stripe.rotation.x = -Math.PI / 2;
    stripe.position.set(0, 0.06, z);
    const pole = new THREE.CylinderGeometry(0.18, 0.22, 6, 8);
    const poleMat = new THREE.MeshStandardMaterial({ color: 0xf4f1de, roughness: 0.6 });
    for (const s of [-1, 1]) {
      const p = new THREE.Mesh(pole, poleMat);
      p.position.set(s * 12.4, 3, z);
      g.add(p);
    }
    const sign = banner(text, 24.8, 1.9, { w: 1024, h: 80, font: 'bold 52px' });
    sign.position.set(0, 5.6, z);
    g.add(stripe, sign);
  };
  gate(-BOW, '起點 START', 0xffffff);
  gate(-(distance + BOW), `終點 FINISH · ${distance} m`, 0xffd166);

  for (let d = 25; d < distance; d += 25) {
    for (const s of [-1, 1]) {
      const board = banner(`${d} m`, 2.2, 0.8, { w: 256, h: 96, font: 'bold 52px', bg: '#0b3c5d', fg: '#ffffff' });
      board.position.set(s * BOARD_X, 2.3, -(d + BOW));
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 2.4, 5), new THREE.MeshStandardMaterial({ color: 0xf4f1de }));
      post.position.set(s * BOARD_X, 1.2, -(d + BOW));
      g.add(board, post);
    }
  }
  return g;
}

export function createWorld(canvas) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));

  const scene = new THREE.Scene();
  scene.background = skyTexture();
  scene.fog = new THREE.Fog(HORIZON, 90, 380);

  scene.add(new THREE.HemisphereLight(0xdff0ff, 0x3d7a4e, 1.15));
  const sun = new THREE.DirectionalLight(0xfff0d2, 2.2);
  sun.position.set(-30, 45, 25);
  scene.add(sun);

  const waterMat = new THREE.ShaderMaterial({
    vertexShader: WATER_VERT,
    fragmentShader: WATER_FRAG,
    uniforms: {
      uTime: { value: 0 },
      uDeep: { value: new THREE.Color(0x0b5f86) },
      uShallow: { value: new THREE.Color(0x2fb0c9) },
      uHorizon: { value: new THREE.Color(HORIZON) },
      uFog: { value: new THREE.Vector2(90, 380) },
    },
  });
  const water = new THREE.Mesh(new THREE.PlaneGeometry(420, 420, 160, 160).rotateX(-Math.PI / 2), waterMat);
  water.frustumCulled = false;
  scene.add(water);
  scene.add(buildScenery());

  let course = null;
  function setCourse(distance) {
    if (course) {
      scene.remove(course);
      disposeTree(course);
    }
    course = buildCourse(distance);
    scene.add(course);
  }

  // Camera: the game sets where it should be. It glides there.
  const camera = new THREE.PerspectiveCamera(60, 1, 0.1, 800);
  const cam = {
    pos: new THREE.Vector3(0, 6, 12),
    look: new THREE.Vector3(),
    wantPos: new THREE.Vector3(0, 6, 12),
    wantLook: new THREE.Vector3(),
    fov: 60,
    wantFov: 60,
    baseFov: 60,
    shake: 0,
    rate: 5,
  };
  const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

  function setCamera(pos, look, { fov = 0, rate = 5, snap = false } = {}) {
    cam.wantPos.copy(pos);
    cam.wantLook.copy(look);
    cam.wantFov = cam.baseFov + fov;
    cam.rate = rate;
    if (snap) {
      cam.pos.copy(pos);
      cam.look.copy(look);
      cam.fov = cam.wantFov;
    }
  }

  function resize() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    // A narrow screen needs a wider view so both sides of the course stay visible.
    cam.baseFov = camera.aspect < 1.2 ? Math.min(82, (2 * Math.atan(Math.tan((75 * Math.PI) / 360) / camera.aspect) * 180) / Math.PI) : 58;
    camera.fov = cam.fov = cam.baseFov;
    cam.wantFov = cam.baseFov;
    camera.updateProjectionMatrix();
  }
  window.addEventListener('resize', resize);
  resize();

  const tmp = new THREE.Vector3();
  function update(dt, time) {
    waterMat.uniforms.uTime.value = time;
    water.position.set(camera.position.x, 0, camera.position.z);

    const k = 1 - Math.exp(-dt * cam.rate);
    cam.pos.lerp(cam.wantPos, k);
    cam.look.lerp(cam.wantLook, k);
    cam.fov += (cam.wantFov - cam.fov) * (1 - Math.exp(-dt * 3));
    camera.position.copy(cam.pos);
    if (cam.shake > 0.001 && !reducedMotion) {
      tmp.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(cam.shake);
      camera.position.add(tmp);
    }
    cam.shake *= Math.exp(-dt * 8);
    camera.lookAt(cam.look);
    if (Math.abs(camera.fov - cam.fov) > 0.01) {
      camera.fov = cam.fov;
      camera.updateProjectionMatrix();
    }
  }

  return {
    renderer,
    scene,
    camera,
    setCourse,
    setCamera,
    shake: (amount) => (cam.shake = Math.max(cam.shake, amount)),
    update,
    render: () => renderer.render(scene, camera),
  };
}
