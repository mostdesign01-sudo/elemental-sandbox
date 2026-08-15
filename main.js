import * as THREE from "three";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { ShaderPass } from "three/addons/postprocessing/ShaderPass.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { FBXLoader } from "three/addons/loaders/FBXLoader.js";

const SPELLS = [
  { id: 0, name: "Fire Strike",     color: "#ff6a1a", hex: 0xff6a1a, cd: 0.48 },
  { id: 1, name: "Ice Shard",       color: "#7ecbff", hex: 0x7ecbff, cd: 0.42 },
  { id: 2, name: "Meteor Strike",   color: "#ff3b2e", hex: 0xff3b2e, cd: 1.65 },
  { id: 3, name: "Radiant Vision",  color: "#ffe28a", hex: 0xffe28a, cd: 2.10 },
  { id: 4, name: "Pillar of Light", color: "#fff4c2", hex: 0xfff4c2, cd: 1.75 },
];

const SAMBA_URLS = [
  "https://cdn.jsdelivr.net/gh/mrdoob/three.js@r160/examples/models/fbx/Samba%20Dancing.fbx",
  "https://threejs.org/examples/models/fbx/Samba%20Dancing.fbx",
];
const XBOT_URL = "https://cdn.jsdelivr.net/gh/mrdoob/three.js@r160/examples/models/gltf/Xbot.glb";
const RIGGED_URL = "https://cdn.jsdelivr.net/gh/KhronosGroup/glTF-Sample-Assets@main/Models/RiggedFigure/glTF-Binary/RiggedFigure.glb";

const tmpV = new THREE.Vector3();
const tmpV2 = new THREE.Vector3();
const tmpV3 = new THREE.Vector3();
const tmpQ = new THREE.Quaternion();
const UP = new THREE.Vector3(0, 1, 0);
const GROUND = new THREE.Plane(UP, 0);

function detectMobile() {
  const coarse = window.matchMedia("(pointer: coarse)").matches;
  const noHover = window.matchMedia("(hover: none)").matches;
  const ua = /Android|iPhone|iPad|iPod|Mobile|IEMobile/i.test(navigator.userAgent || "");
  return ua || (coarse && noHover);
}
const MOBILE = detectMobile();
const FX_SCALE = MOBILE ? 0.48 : 1;
const MAX_DT = MOBILE ? 0.05 : 0.033;

const vfx = {
  bloom: true,
  bloomStrength: MOBILE ? 0.58 : 0.95,
  bloomThreshold: MOBILE ? 0.22 : 0.16,
  bloomRadius: MOBILE ? 0.38 : 0.52,
  fog: true,
  fogDensity: MOBILE ? 0.011 : 0.008,
  godRays: true,
  godRayIntensity: 1,
  dust: true,
  dustAmount: 1,
  exposure: MOBILE ? 1.05 : 1.18,
  vignette: MOBILE ? 0.62 : 0.72,
  portalGlow: 1,
  starDensity: 1,
  spellIntensity: [1, 1, 1, 1, 1],
};

const state = {
  selected: 0,
  started: false,
  time: 0,
  shake: 0,
  cds: [0, 0, 0, 0, 0],
  keys: Object.create(null),
  pointerLocked: false,
  inputReady: false,
  avatarReady: false,
  wantStart: false,
  charKind: "none",
  yaw: 0,
  pitch: -0.12,
  aim: new THREE.Vector3(0, 0, -6),
  joyX: 0,
  joyY: 0,
  flash: 0,
  flashColor: new THREE.Color(1, 0.9, 0.6),
  exposureKick: 0,
};

/* ------------------------------------------------------------------ */
/* Canvas textures                                                     */
/* ------------------------------------------------------------------ */
function canvasTex(draw, w = 256, h = 256) {
  const c = document.createElement("canvas");
  c.width = w; c.height = h;
  draw(c.getContext("2d"), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.needsUpdate = true;
  return t;
}

function hash2(x, y) {
  const n = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return n - Math.floor(n);
}
function valNoise(x, y) {
  const i = Math.floor(x), j = Math.floor(y);
  const fx = x - i, fy = y - j;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  return (
    hash2(i, j) * (1 - ux) * (1 - uy) +
    hash2(i + 1, j) * ux * (1 - uy) +
    hash2(i, j + 1) * (1 - ux) * uy +
    hash2(i + 1, j + 1) * ux * uy
  );
}
function fbm(x, y) {
  let a = 0, amp = 0.5, f = 1;
  for (let k = 0; k < 5; k++) {
    a += valNoise(x * f, y * f) * amp;
    amp *= 0.5; f *= 2.05;
  }
  return a;
}

function makeGlowTex(rgb = [255, 210, 140]) {
  return canvasTex((g, w, h) => {
    const cx = w * 0.5, cy = h * 0.5, r = w * 0.5;
    const grd = g.createRadialGradient(cx, cy, 0, cx, cy, r);
    grd.addColorStop(0, `rgba(255,255,255,1)`);
    grd.addColorStop(0.18, `rgba(${rgb[0]},${rgb[1]},${rgb[2]},0.95)`);
    grd.addColorStop(0.45, `rgba(${rgb[0]},${rgb[1]},${rgb[2]},0.35)`);
    grd.addColorStop(1, "rgba(0,0,0,0)");
    g.fillStyle = grd;
    g.fillRect(0, 0, w, h);
  }, 128, 128);
}

function makeStreakTex() {
  return canvasTex((g, w, h) => {
    const grd = g.createLinearGradient(0, 0, 0, h);
    grd.addColorStop(0, "rgba(255,255,255,0)");
    grd.addColorStop(0.2, "rgba(255,240,200,0.15)");
    grd.addColorStop(0.5, "rgba(255,255,255,0.95)");
    grd.addColorStop(0.8, "rgba(255,220,160,0.2)");
    grd.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = grd;
    g.fillRect(w * 0.35, 0, w * 0.3, h);
    const g2 = g.createLinearGradient(0, 0, w, 0);
    g2.addColorStop(0, "rgba(0,0,0,1)");
    g2.addColorStop(0.5, "rgba(0,0,0,0)");
    g2.addColorStop(1, "rgba(0,0,0,1)");
    g.globalCompositeOperation = "destination-out";
    g.fillStyle = g2;
    g.fillRect(0, 0, w, h);
  }, 64, 256);
}

function makeRayTex() {
  return canvasTex((g, w, h) => {
    const v = g.createLinearGradient(0, 0, 0, h);
    v.addColorStop(0, "rgba(255,255,255,0)");
    v.addColorStop(0.18, "rgba(255,255,255,0.55)");
    v.addColorStop(0.7, "rgba(255,255,255,0.12)");
    v.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = v;
    g.fillRect(0, 0, w, h);
    const hrz = g.createLinearGradient(0, 0, w, 0);
    hrz.addColorStop(0, "rgba(0,0,0,1)");
    hrz.addColorStop(0.5, "rgba(0,0,0,0)");
    hrz.addColorStop(1, "rgba(0,0,0,1)");
    g.globalCompositeOperation = "destination-out";
    g.fillStyle = hrz;
    g.fillRect(0, 0, w, h);
  }, 64, 256);
}

function makeNoiseTex() {
  return canvasTex((g, w) => {
    const img = g.createImageData(w, w);
    for (let y = 0; y < w; y++) {
      for (let x = 0; x < w; x++) {
        const n = fbm(x * 0.04, y * 0.04);
        const i = (y * w + x) * 4;
        const v = Math.floor(n * 255);
        img.data[i] = img.data[i + 1] = img.data[i + 2] = v;
        img.data[i + 3] = 255;
      }
    }
    g.putImageData(img, 0, 0);
  }, 128, 128);
}

function makeScorchTex() {
  return canvasTex((g, w) => {
    const cx = w / 2, cy = w / 2;
    const grd = g.createRadialGradient(cx, cy, 0, cx, cy, w / 2);
    grd.addColorStop(0, "rgba(255,120,40,0.95)");
    grd.addColorStop(0.25, "rgba(180,40,10,0.7)");
    grd.addColorStop(0.55, "rgba(40,12,8,0.45)");
    grd.addColorStop(1, "rgba(0,0,0,0)");
    g.fillStyle = grd;
    g.fillRect(0, 0, w, w);
    g.globalCompositeOperation = "lighter";
    g.strokeStyle = "rgba(255,180,80,0.35)";
    g.lineWidth = 2;
    for (let i = 0; i < 7; i++) {
      g.beginPath();
      const a0 = Math.random() * Math.PI * 2;
      g.moveTo(cx, cy);
      g.lineTo(cx + Math.cos(a0) * w * 0.42, cy + Math.sin(a0) * w * 0.42);
      g.stroke();
    }
  }, 256, 256);
}

function makeFrostTex() {
  return canvasTex((g, w) => {
    const cx = w / 2, cy = w / 2;
    const grd = g.createRadialGradient(cx, cy, 0, cx, cy, w / 2);
    grd.addColorStop(0, "rgba(220,245,255,0.9)");
    grd.addColorStop(0.35, "rgba(140,210,255,0.45)");
    grd.addColorStop(1, "rgba(0,0,0,0)");
    g.fillStyle = grd;
    g.fillRect(0, 0, w, w);
    g.strokeStyle = "rgba(200,240,255,0.55)";
    g.lineWidth = 1.2;
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2;
      g.beginPath();
      g.moveTo(cx, cy);
      g.lineTo(cx + Math.cos(a) * w * 0.4, cy + Math.sin(a) * w * 0.4);
      g.stroke();
    }
  }, 256, 256);
}

function makeSigilTex() {
  return canvasTex((g, w) => {
    const cx = w / 2, cy = w / 2;
    g.strokeStyle = "rgba(255,230,160,0.95)";
    g.lineWidth = 3;
    g.beginPath(); g.arc(cx, cy, w * 0.38, 0, Math.PI * 2); g.stroke();
    g.beginPath(); g.arc(cx, cy, w * 0.26, 0, Math.PI * 2); g.stroke();
    g.beginPath();
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 - Math.PI / 2;
      const x = cx + Math.cos(a) * w * 0.22;
      const y = cy + Math.sin(a) * w * 0.22;
      if (i === 0) g.moveTo(x, y); else g.lineTo(x, y);
    }
    g.closePath(); g.stroke();
    const grd = g.createRadialGradient(cx, cy, 0, cx, cy, w / 2);
    grd.addColorStop(0, "rgba(255,230,160,0.35)");
    grd.addColorStop(1, "rgba(0,0,0,0)");
    g.globalCompositeOperation = "destination-in";
    g.fillStyle = grd;
    g.fillRect(0, 0, w, w);
  }, 256, 256);
}

function makeSwirlTex() {
  return canvasTex((g, w) => {
    const cx = w / 2, cy = w / 2;
    g.fillStyle = "#000";
    g.fillRect(0, 0, w, w);
    for (let i = 0; i < 9; i++) {
      g.strokeStyle = `rgba(180,140,255,${0.15 + i * 0.05})`;
      g.lineWidth = 3;
      g.beginPath();
      for (let t = 0; t < 80; t++) {
        const a = t * 0.18 + i * 0.7;
        const r = 8 + t * 1.35;
        const x = cx + Math.cos(a) * r;
        const y = cy + Math.sin(a) * r;
        if (t === 0) g.moveTo(x, y); else g.lineTo(x, y);
      }
      g.stroke();
    }
    const grd = g.createRadialGradient(cx, cy, 10, cx, cy, w / 2);
    grd.addColorStop(0, "rgba(255,255,255,0.9)");
    grd.addColorStop(0.6, "rgba(255,255,255,0.5)");
    grd.addColorStop(1, "rgba(0,0,0,0)");
    g.globalCompositeOperation = "destination-in";
    g.fillStyle = grd;
    g.fillRect(0, 0, w, w);
  }, 256, 256);
}

function makeGroundMaps() {
  const W = 512;
  const albedo = canvasTex((g, w) => {
    const img = g.createImageData(w, w);
    for (let y = 0; y < w; y++) {
      for (let x = 0; x < w; x++) {
        const n = fbm(x * 0.018, y * 0.018);
        const n2 = fbm(x * 0.055 + 20, y * 0.055);
        const crack = Math.abs(valNoise(x * 0.08, y * 0.08) - 0.5);
        const i = (y * w + x) * 4;
        let r = 10 + n * 18 + n2 * 8;
        let gg = 12 + n * 16;
        let b = 18 + n * 22;
        if (crack < 0.035) { r += 18; gg += 10; b += 4; }
        img.data[i] = r; img.data[i + 1] = gg; img.data[i + 2] = b; img.data[i + 3] = 255;
      }
    }
    g.putImageData(img, 0, 0);
    g.globalCompositeOperation = "lighter";
    g.strokeStyle = "rgba(196,168,98,0.07)";
    g.lineWidth = 1;
    for (let i = 0; i <= 16; i++) {
      const t = (i / 16) * w;
      g.beginPath(); g.moveTo(t, 0); g.lineTo(t, w); g.stroke();
      g.beginPath(); g.moveTo(0, t); g.lineTo(w, t); g.stroke();
    }
    g.strokeStyle = "rgba(196,168,98,0.14)";
    g.lineWidth = 1.1;
    const rings = [[256, 256, 48], [256, 256, 92], [256, 256, 150], [256, 256, 210], [70, 80, 26], [430, 400, 34], [100, 420, 18]];
    for (const [cx, cy, r] of rings) {
      g.beginPath(); g.arc(cx, cy, r, 0, Math.PI * 2); g.stroke();
    }
    g.strokeStyle = "rgba(196,168,98,0.08)";
    for (let k = 0; k < 14; k++) {
      const x = (hash2(k, 3) * w);
      const y = (hash2(k, 7) * w);
      const s = 6 + hash2(k, 11) * 12;
      g.beginPath();
      g.moveTo(x, y - s); g.lineTo(x, y + s);
      g.moveTo(x - s, y); g.lineTo(x + s, y);
      g.stroke();
    }
  }, W, W);
  albedo.wrapS = albedo.wrapT = THREE.RepeatWrapping;
  albedo.repeat.set(10, 10);
  albedo.anisotropy = 4;

  const rough = canvasTex((g, w) => {
    const img = g.createImageData(w, w);
    for (let y = 0; y < w; y++) {
      for (let x = 0; x < w; x++) {
        const n = fbm(x * 0.03 + 4, y * 0.03);
        const i = (y * w + x) * 4;
        const v = Math.floor(140 + n * 100);
        img.data[i] = img.data[i + 1] = img.data[i + 2] = v;
        img.data[i + 3] = 255;
      }
    }
    g.putImageData(img, 0, 0);
  }, 256, 256);
  rough.wrapS = rough.wrapT = THREE.RepeatWrapping;
  rough.repeat.set(10, 10);
  return { albedo, rough };
}

const TEX = {
  glow: makeGlowTex([255, 220, 150]),
  glowFire: makeGlowTex([255, 120, 40]),
  glowIce: makeGlowTex([140, 220, 255]),
  glowHoly: makeGlowTex([255, 240, 180]),
  streak: makeStreakTex(),
  ray: makeRayTex(),
  noise: makeNoiseTex(),
  scorch: makeScorchTex(),
  frost: makeFrostTex(),
  sigil: makeSigilTex(),
  swirl: makeSwirlTex(),
};

/* ------------------------------------------------------------------ */
/* Renderer / scene                                                    */
/* ------------------------------------------------------------------ */
const host = document.getElementById("canvas-host");
const renderer = new THREE.WebGLRenderer({
  antialias: !MOBILE,
  powerPreference: MOBILE ? "default" : "high-performance",
  alpha: false,
});
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, MOBILE ? 1.35 : 1.75));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = vfx.exposure;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = MOBILE ? THREE.PCFShadowMap : THREE.PCFSoftShadowMap;
host.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x020208);
scene.fog = new THREE.FogExp2(0x070914, vfx.fogDensity);

const camera = new THREE.PerspectiveCamera(48, window.innerWidth / window.innerHeight, 0.15, 420);
camera.position.set(0, 6.8, 13.5);

const VignetteShader = {
  uniforms: {
    tDiffuse: { value: null },
    darkness: { value: vfx.vignette },
    offset: { value: 0.32 },
    flash: { value: 0 },
    flashColor: { value: new THREE.Color(1, 0.9, 0.65) },
  },
  vertexShader: `varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
  fragmentShader: `
    uniform sampler2D tDiffuse;
    uniform float darkness;
    uniform float offset;
    uniform float flash;
    uniform vec3 flashColor;
    varying vec2 vUv;
    void main(){
      vec4 c = texture2D(tDiffuse, vUv);
      vec2 uv = (vUv - 0.5) * 2.0;
      float v = smoothstep(offset, 1.35, length(uv));
      c.rgb *= 1.0 - v * darkness;
      c.rgb += flashColor * flash;
      gl_FragColor = c;
    }
  `,
};

const composer = new EffectComposer(renderer);
const renderPass = new RenderPass(scene, camera);
const bloomPass = new UnrealBloomPass(
  new THREE.Vector2(window.innerWidth, window.innerHeight),
  vfx.bloomStrength, vfx.bloomRadius, vfx.bloomThreshold
);
const vignettePass = new ShaderPass(VignetteShader);
const outputPass = new OutputPass();
composer.addPass(renderPass);
composer.addPass(bloomPass);
composer.addPass(vignettePass);
composer.addPass(outputPass);
if (MOBILE) {
  composer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1));
}

const hemi = new THREE.HemisphereLight(0x8a9ccc, 0x1a120c, 0.58);
scene.add(hemi);
const moon = new THREE.DirectionalLight(0xd4e0ff, 0.95);
moon.position.set(-18, 28, 10);
moon.castShadow = true;
moon.shadow.mapSize.set(MOBILE ? 512 : 1024, MOBILE ? 512 : 1024);
moon.shadow.camera.near = 4;
moon.shadow.camera.far = 110;
moon.shadow.camera.left = -42;
moon.shadow.camera.right = 42;
moon.shadow.camera.top = 42;
moon.shadow.camera.bottom = -42;
scene.add(moon);
const fill = new THREE.DirectionalLight(0x3a2a60, 0.22);
fill.position.set(20, 8, -16);
scene.add(fill);
const rim = new THREE.DirectionalLight(0xffc878, 0.12);
rim.position.set(4, 6, 10);
scene.add(rim);

/* ------------------------------------------------------------------ */
/* Sky, ground, stars, moon, portal, ruins                             */
/* ------------------------------------------------------------------ */
const skyMat = new THREE.ShaderMaterial({
  side: THREE.BackSide,
  depthWrite: false,
  fog: false,
  uniforms: {
    topColor: { value: new THREE.Color(0x0c1430) },
    midColor: { value: new THREE.Color(0x060814) },
    botColor: { value: new THREE.Color(0x020208) },
  },
  vertexShader: `varying vec3 vPos; void main(){ vPos=position; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
  fragmentShader: `
    varying vec3 vPos;
    uniform vec3 topColor, midColor, botColor;
    void main(){
      float h = normalize(vPos).y;
      vec3 col = mix(botColor, midColor, smoothstep(-0.15, 0.18, h));
      col = mix(col, topColor, smoothstep(0.18, 0.82, h));
      gl_FragColor = vec4(col, 1.0);
    }
  `,
});
scene.add(new THREE.Mesh(new THREE.SphereGeometry(160, 32, 24), skyMat));

const groundMaps = makeGroundMaps();
const ground = new THREE.Mesh(
  new THREE.PlaneGeometry(420, 420, 1, 1),
  new THREE.MeshStandardMaterial({
    color: 0x3a4050,
    map: groundMaps.albedo,
    roughnessMap: groundMaps.rough,
    roughness: 0.94,
    metalness: 0.12,
  })
);
ground.rotation.x = -Math.PI / 2;
ground.receiveShadow = true;
scene.add(ground);

function makeRuneRing(radius, color, y) {
  const ring = new THREE.Mesh(
    new THREE.TorusGeometry(radius, 0.014, 8, 80),
    new THREE.MeshStandardMaterial({
      color, emissive: color, emissiveIntensity: 1.35,
      roughness: 0.32, metalness: 0.4, transparent: true, opacity: 0.72,
    })
  );
  ring.rotation.x = Math.PI / 2;
  ring.position.y = y;
  return ring;
}
const playerRunes = new THREE.Group();
playerRunes.add(makeRuneRing(0.82, 0x3a88a8, 0.035));
playerRunes.add(makeRuneRing(1.18, 0x243860, 0.03));
playerRunes.add(makeRuneRing(1.48, 0xa88840, 0.026));
playerRunes.children[2].material.emissiveIntensity = 0.55;
const playerSigil = new THREE.Mesh(
  new THREE.CircleGeometry(1.42, 40),
  new THREE.MeshBasicMaterial({
    map: TEX.sigil, color: 0x8ec8d8, transparent: true, opacity: 0.28,
    blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
  })
);
playerSigil.rotation.x = -Math.PI / 2;
playerSigil.position.y = 0.022;
playerRunes.add(playerSigil);
scene.add(playerRunes);

const stageRings = new THREE.Group();
scene.add(stageRings);
[[7.5, 0x2a3a48, 0.22], [14, 0x3a3220, 0.16], [24, 0x2a2838, 0.12], [38, 0x2a2418, 0.08], [56, 0x1a1820, 0.06]].forEach(([r, col, op]) => {
  const m = new THREE.Mesh(
    new THREE.TorusGeometry(r, 0.018, 6, 96),
    new THREE.MeshStandardMaterial({
      color: col, emissive: col, emissiveIntensity: 0.35,
      roughness: 0.7, metalness: 0.2, transparent: true, opacity: op,
    })
  );
  m.rotation.x = Math.PI / 2;
  m.position.y = 0.018;
  stageRings.add(m);
});
const gridHelper = new THREE.GridHelper(80, 40, 0x1c1e28, 0x12141c);
gridHelper.position.y = 0.012;
gridHelper.material.transparent = true;
gridHelper.material.opacity = 0.10;
gridHelper.material.depthWrite = false;
scene.add(gridHelper);

const blobTex = canvasTex((g, w) => {
  const grd = g.createRadialGradient(w/2, w/2, 0, w/2, w/2, w/2);
  grd.addColorStop(0, "rgba(0,0,0,0.55)");
  grd.addColorStop(0.55, "rgba(0,0,0,0.18)");
  grd.addColorStop(1, "rgba(0,0,0,0)");
  g.fillStyle = grd; g.fillRect(0, 0, w, w);
}, 128, 128);
const contactShadow = new THREE.Mesh(
  new THREE.PlaneGeometry(1.55, 1.55),
  new THREE.MeshBasicMaterial({ map: blobTex, transparent: true, opacity: 0.7, depthWrite: false })
);
contactShadow.rotation.x = -Math.PI / 2;
contactShadow.position.y = 0.02;
scene.add(contactShadow);

const aimReticle = new THREE.Group();
const aimRing = new THREE.Mesh(
  new THREE.RingGeometry(0.28, 0.38, 32),
  new THREE.MeshBasicMaterial({
    color: 0xe4c56a, transparent: true, opacity: 0.8,
    side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false,
  })
);
aimRing.rotation.x = -Math.PI / 2;
const aimDot = new THREE.Mesh(
  new THREE.CircleGeometry(0.055, 12),
  new THREE.MeshBasicMaterial({
    color: 0xfff2b0, transparent: true, opacity: 0.9,
    blending: THREE.AdditiveBlending, depthWrite: false,
  })
);
aimDot.rotation.x = -Math.PI / 2;
aimReticle.add(aimRing, aimDot);
aimReticle.position.y = 0.05;
scene.add(aimReticle);

const starGeo = new THREE.BufferGeometry();
const starN = MOBILE ? 1100 : 2800;
const starPos = new Float32Array(starN * 3);
const starCol = new Float32Array(starN * 3);
for (let i = 0; i < starN; i++) {
  const r = 80 + Math.random() * 70;
  const th = Math.random() * Math.PI * 2;
  const ph = Math.acos(THREE.MathUtils.randFloat(0.02, 0.88));
  starPos[i * 3] = r * Math.sin(ph) * Math.cos(th);
  starPos[i * 3 + 1] = r * Math.cos(ph) + 10;
  starPos[i * 3 + 2] = r * Math.sin(ph) * Math.sin(th);
  const w = 0.65 + Math.random() * 0.35;
  const tint = Math.random();
  starCol[i * 3] = w;
  starCol[i * 3 + 1] = w * (0.88 + tint * 0.1);
  starCol[i * 3 + 2] = w * (0.82 + tint * 0.18);
}
starGeo.setAttribute("position", new THREE.BufferAttribute(starPos, 3));
starGeo.setAttribute("color", new THREE.BufferAttribute(starCol, 3));
const starMat = new THREE.PointsMaterial({
  size: 0.28, vertexColors: true, transparent: true, opacity: 0.95,
  depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: true,
});
const stars = new THREE.Points(starGeo, starMat);
scene.add(stars);

const moonMesh = new THREE.Mesh(
  new THREE.SphereGeometry(3.2, 28, 28),
  new THREE.MeshStandardMaterial({ color: 0xe8eefc, emissive: 0x99aadd, emissiveIntensity: 1.8, roughness: 1 })
);
moonMesh.position.set(-34, 38, 16);
scene.add(moonMesh);
function addMoonHalo(s, op) {
  const m = new THREE.Mesh(
    new THREE.SphereGeometry(s, 20, 20),
    new THREE.MeshBasicMaterial({
      color: 0xb8c8ff, transparent: true, opacity: op, depthWrite: false,
      blending: THREE.AdditiveBlending,
    })
  );
  m.position.copy(moonMesh.position);
  scene.add(m);
  return m;
}
addMoonHalo(5.2, 0.16);
addMoonHalo(8.4, 0.07);
addMoonHalo(13, 0.03);
const moonSprite = new THREE.Sprite(new THREE.SpriteMaterial({
  map: TEX.glow, color: 0xc8d6ff, transparent: true, opacity: 0.55,
  blending: THREE.AdditiveBlending, depthWrite: false,
}));
moonSprite.position.copy(moonMesh.position);
moonSprite.scale.set(18, 18, 1);
scene.add(moonSprite);

function stdMat(color, extras = {}) {
  return new THREE.MeshStandardMaterial({ color, roughness: 0.74, metalness: 0.16, ...extras });
}

function addRuinBlock(x, z, w, h, d, rot = 0) {
  const m = new THREE.Mesh(
    new THREE.BoxGeometry(w, h, d),
    stdMat(0x12141c, { roughness: 0.92, metalness: 0.12 })
  );
  m.position.set(x, h / 2, z);
  m.rotation.y = rot;
  m.castShadow = true;
  m.receiveShadow = true;
  scene.add(m);
  return m;
}
function addPillar(x, z, h, broken = false) {
  const g = new THREE.Group();
  const mat = stdMat(0x161820, { roughness: 0.88, metalness: 0.18 });
  const col = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.38, h, 8), mat);
  col.position.y = h / 2;
  col.castShadow = true;
  g.add(col);
  const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.44, 0.44, 0.14, 8), stdMat(0x2a2418, { metalness: 0.35, roughness: 0.5 }));
  cap.position.y = broken ? h * 0.72 : h + 0.05;
  g.add(cap);
  if (broken) {
    col.scale.y = 0.72;
    col.position.y = h * 0.36;
    const shard = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.28, 0.7), mat);
    shard.position.set(0.35, 0.16, 0.2);
    shard.rotation.set(0.3, 0.4, 0.2);
    g.add(shard);
  }
  g.position.set(x, 0, z);
  scene.add(g);
  return g;
}
function addCrystalProp(x, z, s, color) {
  const m = new THREE.Mesh(
    new THREE.OctahedronGeometry(s, 0),
    new THREE.MeshStandardMaterial({
      color: 0x122040, emissive: color, emissiveIntensity: 1.4,
      roughness: 0.22, metalness: 0.55, transparent: true, opacity: 0.88,
    })
  );
  m.position.set(x, s * 1.1, z);
  m.scale.y = 1.5;
  m.castShadow = true;
  scene.add(m);
  const pl = new THREE.PointLight(color, 0.7, 4.2, 2);
  pl.position.set(x, s * 1.2, z);
  scene.add(pl);
  return m;
}

addPillar(-9.5, -14, 4.6, true);
addPillar(-12.2, -12.5, 3.2, false);
addPillar(11.5, -13, 5.1, true);
addPillar(14.2, -16, 3.8, false);
addPillar(-6, 12.5, 2.8, true);
addPillar(8.5, 11, 3.4, false);
addRuinBlock(-10, -18, 1.1, 1.4, 2.2, 0.4);
addRuinBlock(13, -11, 1.6, 0.7, 1.1, -0.5);
addCrystalProp(-8.2, -7.5, 0.26, 0x66a0ff);
addCrystalProp(9.4, -8.8, 0.32, 0x88ccff);
addCrystalProp(-4.5, 9.2, 0.20, 0xaa88ff);
addCrystalProp(6.2, 8.4, 0.22, 0x66e0c8);
addCrystalProp(15, 2, 0.18, 0xffaa66);
addCrystalProp(-16.5, -3.2, 0.16, 0x88aaff);
addCrystalProp(18.4, -11, 0.2, 0xccaaff);
addCrystalProp(-13, 14.5, 0.15, 0x66e0c8);
addCrystalProp(11.8, 16.2, 0.17, 0xffcc88);
addCrystalProp(-22, -18, 0.22, 0x7799ff);
addCrystalProp(24, 8.5, 0.14, 0xffaa77);
addCrystalProp(3.2, -27, 0.19, 0xaa88ff);
addCrystalProp(-7.8, -24, 0.13, 0x88ddff);
addCrystalProp(20.5, -22, 0.16, 0xffe0aa);

const wisps = [];
function addWisp(x, y, z, color, scale) {
  const spr = new THREE.Sprite(new THREE.SpriteMaterial({
    map: TEX.glow, color, transparent: true, opacity: 0.42,
    blending: THREE.AdditiveBlending, depthWrite: false,
  }));
  spr.position.set(x, y, z);
  spr.scale.set(scale, scale, 1);
  scene.add(spr);
  wisps.push({ spr, x, y, z, phase: Math.random() * Math.PI * 2, amp: 0.25 + Math.random() * 0.35 });
}
addWisp(-5.5, 1.4, -9, 0x88ccff, 0.42);
addWisp(7.2, 1.8, -12, 0xffcc88, 0.36);
addWisp(-11, 2.1, 4, 0xccaaff, 0.3);
addWisp(13.5, 1.6, 6.5, 0x66e8c8, 0.34);
addWisp(2.4, 2.6, -16, 0xaaccff, 0.28);
addWisp(-18, 1.9, -8, 0xffaa77, 0.32);
addWisp(16, 2.4, -19, 0xddbbff, 0.4);
addWisp(-3, 1.3, 13, 0x88e0ff, 0.26);
addWisp(9, 2.8, 18, 0xffe6aa, 0.3);
addWisp(-14, 1.7, -22, 0x99aaff, 0.35);

const portal = new THREE.Group();
portal.position.set(0, 0, -28);
scene.add(portal);
const portalMat = new THREE.MeshStandardMaterial({
  color: 0x6a58c8, emissive: 0x5533bb, emissiveIntensity: 1.7,
  roughness: 0.28, metalness: 0.5, side: THREE.DoubleSide,
});
const arch = new THREE.Mesh(new THREE.TorusGeometry(3.15, 0.09, 12, 64), portalMat);
arch.position.y = 3.55;
portal.add(arch);
const pRingA = new THREE.Mesh(new THREE.TorusGeometry(2.55, 0.032, 8, 56), portalMat);
const pRingB = new THREE.Mesh(new THREE.TorusGeometry(1.95, 0.022, 8, 48), portalMat);
const pRingC = new THREE.Mesh(
  new THREE.TorusGeometry(3.55, 0.018, 8, 64),
  new THREE.MeshStandardMaterial({
    color: 0xc4a24e, emissive: 0x8a6a20, emissiveIntensity: 0.7,
    roughness: 0.4, metalness: 0.45, transparent: true, opacity: 0.7,
  })
);
pRingA.position.y = 3.55;
pRingB.position.y = 3.55;
pRingC.position.y = 3.55;
portal.add(pRingA, pRingB, pRingC);
const pDisc = new THREE.Mesh(
  new THREE.CircleGeometry(2.35, 40),
  new THREE.MeshBasicMaterial({
    map: TEX.swirl, color: 0xbb99ee, transparent: true, opacity: 0.28,
    side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false,
  })
);
pDisc.position.y = 3.55;
portal.add(pDisc);
const pCore = new THREE.Mesh(
  new THREE.SphereGeometry(0.62, 16, 16),
  new THREE.MeshBasicMaterial({
    color: 0xccbbff, transparent: true, opacity: 0.28,
    blending: THREE.AdditiveBlending, depthWrite: false,
  })
);
pCore.position.y = 3.55;
portal.add(pCore);
const pSprite = new THREE.Sprite(new THREE.SpriteMaterial({
  map: TEX.glow, color: 0x9977dd, transparent: true, opacity: 0.38,
  blending: THREE.AdditiveBlending, depthWrite: false,
}));
pSprite.position.set(0, 3.55, 0);
pSprite.scale.set(6.2, 6.2, 1);
portal.add(pSprite);
const portalLight = new THREE.PointLight(0x8866dd, 8, 32, 1.6);
portalLight.position.set(0, 3.55, 0);
portal.add(portalLight);
addPillar(-4.2, -28.5, 5.8, false);
addPillar(4.2, -28.5, 5.8, false);

const godRayGroup = new THREE.Group();
scene.add(godRayGroup);
const godRayMats = [];
function makeGodRay(x, z, h, color, opacity) {
  const m = new THREE.MeshBasicMaterial({
    map: TEX.ray, color, transparent: true, opacity,
    side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false,
  });
  godRayMats.push(m);
  const g = new THREE.PlaneGeometry(0.85, h);
  const a = new THREE.Mesh(g, m);
  const b = new THREE.Mesh(g, m);
  a.position.set(x, h * 0.48, z);
  b.position.copy(a.position);
  b.rotation.y = Math.PI / 2;
  godRayGroup.add(a, b);
  return [a, b];
}
makeGodRay(-1.2, -27.2, 11, 0xcc99ff, 0.12);
makeGodRay(1.4, -26.6, 9.5, 0xaaccff, 0.09);
makeGodRay(0.15, -28.2, 12.5, 0xffe6aa, 0.10);
makeGodRay(-7.5, -8, 8, 0x88aaff, 0.07);
makeGodRay(10, 5, 9, 0xffcc88, 0.06);
makeGodRay(-11, 4, 7, 0xffaa77, 0.05);

const dustN = MOBILE ? 140 : 360;
const dustGeo = new THREE.BufferGeometry();
const dustPos = new Float32Array(dustN * 3);
const dustBase = new Float32Array(dustN * 3);
for (let i = 0; i < dustN; i++) {
  dustPos[i * 3] = (Math.random() - 0.5) * 36;
  dustPos[i * 3 + 1] = 0.3 + Math.random() * 7;
  dustPos[i * 3 + 2] = (Math.random() - 0.5) * 36;
  dustBase[i * 3] = dustPos[i * 3];
  dustBase[i * 3 + 1] = dustPos[i * 3 + 1];
  dustBase[i * 3 + 2] = dustPos[i * 3 + 2];
}
dustGeo.setAttribute("position", new THREE.BufferAttribute(dustPos, 3));
const dustMat = new THREE.PointsMaterial({
  map: TEX.glow, size: 0.12, transparent: true, opacity: 0.45,
  depthWrite: false, blending: THREE.AdditiveBlending, color: 0xffe6b0,
  sizeAttenuation: true,
});
const dustPoints = new THREE.Points(dustGeo, dustMat);
scene.add(dustPoints);

/* ------------------------------------------------------------------ */
/* Character — textured Mixamo human, original maps kept               */
/* ------------------------------------------------------------------ */
function keepHumanMaterials(root) {
  root.traverse((o) => {
    if (!o.isMesh && !o.isSkinnedMesh) return;
    o.castShadow = true;
    o.receiveShadow = true;
    o.frustumCulled = false;
    const list = Array.isArray(o.material) ? o.material : [o.material];
    for (const m of list) {
      if (!m) continue;
      if (m.map) {
        m.map.colorSpace = THREE.SRGBColorSpace;
        m.map.anisotropy = 4;
        m.map.needsUpdate = true;
      }
      if (m.normalMap) m.normalMap.needsUpdate = true;
      if ("envMapIntensity" in m) m.envMapIntensity = 0.35;
    }
  });
}

function fitToHeight(obj, target = 1.12) {
  obj.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(obj);
  const size = new THREE.Vector3();
  box.getSize(size);
  const s = target / Math.max(size.y, 0.2);
  obj.scale.multiplyScalar(s);
  obj.updateMatrixWorld(true);
  box.setFromObject(obj);
  obj.position.y -= box.min.y;
}

function boneBy(model, names) {
  let found = null;
  model.traverse((o) => {
    if (found || !o.isBone) return;
    const n = o.name.replace(/^mixamorig:?/i, "");
    for (const want of names) {
      if (n === want || o.name === want || n.endsWith(want)) { found = o; return; }
    }
  });
  return found;
}

function makePalmGlow() {
  const spr = new THREE.Sprite(new THREE.SpriteMaterial({
    map: TEX.glow, color: 0x66e8ff, transparent: true, opacity: 0.42,
    blending: THREE.AdditiveBlending, depthWrite: false,
  }));
  spr.scale.set(0.13, 0.13, 1);
  return spr;
}

function remapClipToRig(clip, root) {
  const bones = [];
  root.traverse((o) => { if (o.isBone) bones.push(o.name); });
  if (!bones.length) return null;
  const mapped = clip.clone();
  let hit = 0;
  for (const t of mapped.tracks) {
    const parts = t.name.split(".");
    const bone = parts[0];
    if (bones.includes(bone)) { hit++; continue; }
    const stripped = bone.replace(/^mixamorig:?/i, "");
    const match = bones.find((b) => b.replace(/^mixamorig:?/i, "") === stripped);
    if (match) {
      parts[0] = match;
      t.name = parts.join(".");
      hit++;
    }
  }
  if (hit < mapped.tracks.length * 0.5) return null;
  return mapped;
}

function pickClip(clips, re) {
  return clips.find((c) => re.test(c.name || ""));
}

function attachHumanSockets(root, model) {
  const hand = boneBy(model, ["RightHand"]);
  const head = boneBy(model, ["Head"]);
  const rArm = boneBy(model, ["RightArm"]);
  const rFore = boneBy(model, ["RightForeArm"]);
  const lArm = boneBy(model, ["LeftArm"]);
  const lUpLeg = boneBy(model, ["LeftUpLeg"]);
  const rUpLeg = boneBy(model, ["RightUpLeg"]);
  const palmGlow = makePalmGlow();
  root.add(palmGlow);
  const fill = new THREE.PointLight(0xffe6c8, 0.85, 3.8, 2);
  fill.position.set(0.22, 1.08, 0.48);
  root.add(fill);
  return { hand, head, rArm, rFore, lArm, lUpLeg, rUpLeg, palmGlow, fill };
}

function bindLocomotion(model, ownClips, xbotGltf) {
  const mixer = new THREE.AnimationMixer(model);
  const foreign = (xbotGltf && xbotGltf.animations) ? xbotGltf.animations : [];
  const idleSrc = pickClip(foreign, /idle/i);
  const walkSrc = pickClip(foreign, /walk/i);
  let idleClip = idleSrc ? remapClipToRig(idleSrc, model) : null;
  let walkClip = walkSrc ? remapClipToRig(walkSrc, model) : null;
  let sambaIdle = false;
  if (!idleClip && ownClips[0]) {
    idleClip = ownClips[0];
    sambaIdle = true;
  }
  const idle = idleClip ? mixer.clipAction(idleClip) : null;
  const walk = walkClip ? mixer.clipAction(walkClip) : null;
  if (idle) {
    idle.enabled = true;
    idle.setEffectiveWeight(1);
    idle.setLoop(THREE.LoopRepeat, Infinity);
    if (sambaIdle) idle.timeScale = 0.42;
    idle.play();
  }
  if (walk) {
    walk.enabled = true;
    walk.setEffectiveWeight(0);
    walk.setLoop(THREE.LoopRepeat, Infinity);
    walk.play();
  }
  return { mixer, idle, walk, sambaIdle, useProcWalk: !walk };
}

function rigTexturedHuman(model, clips, xbotGltf, kind, sourceUrl) {
  keepHumanMaterials(model);
  const root = new THREE.Group();
  const hold = new THREE.Group();
  hold.add(model);
  fitToHeight(hold, 1.12);
  root.add(hold);
  const socks = attachHumanSockets(root, model);
  const loco = bindLocomotion(model, clips || [], xbotGltf);
  root.userData = {
    kind,
    sourceUrl,
    model,
    modelHold: hold,
    modelBaseY: hold.position.y,
    ...socks,
    ...loco,
    walkW: 0,
    orb: socks.palmGlow,
    gem: socks.palmGlow,
  };
  return root;
}

function createHumanFallback() {
  const root = new THREE.Group();
  const skin = stdMat(0xd0a57c, { roughness: 0.58, metalness: 0.03 });
  const skinDeep = stdMat(0xb88864, { roughness: 0.62, metalness: 0.03 });
  const hair = stdMat(0x1b1410, { roughness: 0.88, metalness: 0.02 });
  const shirt = stdMat(0x1a2230, { roughness: 0.7, metalness: 0.08 });
  const pants = stdMat(0x14161c, { roughness: 0.82, metalness: 0.05 });
  const shoes = stdMat(0x0b0b0e, { roughness: 0.5, metalness: 0.18 });
  const white = stdMat(0xf4f0e8, { roughness: 0.32 });
  const iris = stdMat(0x2c1c12, { roughness: 0.38 });
  const lip = stdMat(0x9a5e54, { roughness: 0.55 });

  const hips = new THREE.Group();
  hips.position.y = 0.94;
  root.add(hips);

  const pelvis = new THREE.Mesh(new THREE.SphereGeometry(0.13, 12, 10), pants);
  pelvis.scale.set(1.28, 0.62, 0.92);
  pelvis.castShadow = true;
  hips.add(pelvis);

  const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.155, 0.34, 5, 12), shirt);
  torso.position.y = 0.42;
  torso.scale.set(1.28, 1.02, 0.7);
  torso.castShadow = true;
  hips.add(torso);

  const shL = new THREE.Mesh(new THREE.SphereGeometry(0.068, 10, 8), shirt);
  const shR = shL.clone();
  shL.position.set(-0.20, 0.58, 0.01);
  shR.position.set(0.20, 0.58, 0.01);
  shL.scale.set(1, 0.85, 0.9);
  shR.scale.set(1, 0.85, 0.9);
  hips.add(shL, shR);

  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.05, 0.1, 10), skin);
  neck.position.y = 0.71;
  neck.castShadow = true;
  hips.add(neck);

  const headG = new THREE.Group();
  headG.position.y = 0.88;
  hips.add(headG);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.122, 18, 16), skin);
  head.scale.set(0.94, 1.06, 0.96);
  head.castShadow = true;
  headG.add(head);

  const nose = new THREE.Mesh(new THREE.SphereGeometry(0.02, 8, 6), skinDeep);
  nose.position.set(0, -0.008, 0.118);
  nose.scale.set(0.72, 0.9, 1.2);
  headG.add(nose);

  const earGeo = new THREE.SphereGeometry(0.028, 8, 6);
  const earL = new THREE.Mesh(earGeo, skin);
  const earR = earL.clone();
  earL.position.set(-0.116, 0.002, 0.008);
  earR.position.set(0.116, 0.002, 0.008);
  earL.scale.set(0.5, 1.05, 0.72);
  earR.scale.set(0.5, 1.05, 0.72);
  headG.add(earL, earR);

  function makeEye(x) {
    const g = new THREE.Group();
    const ball = new THREE.Mesh(new THREE.SphereGeometry(0.017, 10, 8), white);
    const pup = new THREE.Mesh(new THREE.SphereGeometry(0.0075, 8, 8), iris);
    pup.position.z = 0.013;
    g.add(ball, pup);
    g.position.set(x, 0.02, 0.102);
    return g;
  }
  headG.add(makeEye(-0.036), makeEye(0.036));

  const brow = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.012, 0.012), hair);
  brow.position.set(0, 0.042, 0.1);
  headG.add(brow);
  const mouth = new THREE.Mesh(new THREE.BoxGeometry(0.038, 0.007, 0.01), lip);
  mouth.position.set(0, -0.042, 0.11);
  headG.add(mouth);

  const hairCap = new THREE.Mesh(
    new THREE.SphereGeometry(0.126, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.62),
    hair
  );
  hairCap.position.set(0, 0.018, -0.006);
  hairCap.scale.set(1.04, 1.1, 1.06);
  hairCap.castShadow = true;
  headG.add(hairCap);
  const hairBack = new THREE.Mesh(new THREE.SphereGeometry(0.078, 12, 10), hair);
  hairBack.position.set(0, 0.01, -0.068);
  hairBack.scale.set(1.15, 0.88, 0.72);
  headG.add(hairBack);

  function makeArm(side) {
    const g = new THREE.Group();
    g.position.set(side * 0.225, 0.55, 0);
    const upper = new THREE.Mesh(new THREE.CapsuleGeometry(0.04, 0.22, 4, 8), skin);
    upper.position.y = -0.14;
    upper.castShadow = true;
    g.add(upper);
    const fore = new THREE.Group();
    fore.position.y = -0.28;
    const foreM = new THREE.Mesh(new THREE.CapsuleGeometry(0.034, 0.2, 4, 8), skin);
    foreM.position.y = -0.12;
    foreM.castShadow = true;
    fore.add(foreM);
    const hand = new THREE.Group();
    hand.position.y = -0.25;
    const palm = new THREE.Mesh(new THREE.BoxGeometry(0.052, 0.068, 0.028), skin);
    palm.castShadow = true;
    hand.add(palm);
    for (let i = 0; i < 4; i++) {
      const f = new THREE.Mesh(new THREE.CapsuleGeometry(0.0065, 0.042, 2, 5), skin);
      f.position.set(-0.018 + i * 0.012, -0.052, 0.004);
      hand.add(f);
    }
    const thumb = new THREE.Mesh(new THREE.CapsuleGeometry(0.0075, 0.028, 2, 5), skin);
    thumb.position.set(side * 0.028, -0.018, 0.01);
    thumb.rotation.z = side * 0.65;
    hand.add(thumb);
    fore.add(hand);
    g.add(fore);
    g.userData = { fore, hand };
    return g;
  }
  const lArm = makeArm(-1);
  const rArm = makeArm(1);
  hips.add(lArm, rArm);

  function makeLeg(side) {
    const g = new THREE.Group();
    g.position.set(side * 0.078, -0.02, 0);
    const thigh = new THREE.Mesh(new THREE.CapsuleGeometry(0.054, 0.28, 4, 8), pants);
    thigh.position.y = -0.18;
    thigh.castShadow = true;
    g.add(thigh);
    const shin = new THREE.Mesh(new THREE.CapsuleGeometry(0.04, 0.28, 4, 8), pants);
    shin.position.y = -0.5;
    shin.castShadow = true;
    g.add(shin);
    const shoe = new THREE.Mesh(new THREE.BoxGeometry(0.088, 0.048, 0.16), shoes);
    shoe.position.set(0, -0.7, 0.028);
    shoe.castShadow = true;
    g.add(shoe);
    return g;
  }
  const lLeg = makeLeg(-1);
  const rLeg = makeLeg(1);
  hips.add(lLeg, rLeg);

  const palmGlow = makePalmGlow();
  root.add(palmGlow);
  const fill = new THREE.PointLight(0xffe6c8, 0.7, 3.4, 2);
  fill.position.set(0.18, 1.05, 0.42);
  root.add(fill);

  const box = new THREE.Box3().setFromObject(root);
  const size = new THREE.Vector3();
  box.getSize(size);
  root.scale.setScalar(1.12 / Math.max(size.y, 0.2));
  box.setFromObject(root);
  root.position.y -= box.min.y;

  root.userData = {
    kind: "fallback",
    hips, torso, headG, lArm, rArm, lLeg, rLeg,
    hand: rArm.userData.hand,
    rFore: rArm.userData.fore,
    palmGlow,
    fill,
    orb: palmGlow,
    gem: palmGlow,
  };
  return root;
}

let player = createHumanFallback();
scene.add(player);
const playerVel = new THREE.Vector3();
const playerFacing = new THREE.Vector3(0, 0, -1);
let jumpY = 0;
let jumpV = 0;
let onGround = true;
let walkPhase = 0;
let castTimer = 0;

function mountCharacter(root, kind) {
  const pos = player.position.clone();
  const rot = player.rotation.y;
  scene.remove(player);
  player = root;
  player.position.copy(pos);
  player.rotation.y = rot;
  scene.add(player);
  state.charKind = kind;
}

function setBootReady() {
  state.avatarReady = true;
  const cta = document.getElementById("boot-cta");
  const keys = document.getElementById("boot-keys");
  if (cta) cta.textContent = MOBILE ? "点击开始" : "CLICK TO BEGIN";
  if (keys) {
    keys.textContent = MOBILE
      ? "左摇杆移动 · 右滑视角 · 点按施法 · 底栏选法术"
      : "WASD move · mouse look · LMB cast · 1–5 spells";
  }
  if (state.wantStart) startGame();
}

let loadSettled = false;
function finishLoad(root, kind) {
  if (loadSettled) return;
  loadSettled = true;
  if (root && kind !== "fallback") mountCharacter(root, kind);
  else state.charKind = "fallback";
  setBootReady();
}

function loadFBX(url) {
  return new Promise((resolve, reject) => {
    new FBXLoader().load(url, resolve, undefined, reject);
  });
}
function loadGLTF(url) {
  return new Promise((resolve, reject) => {
    new GLTFLoader().load(url, resolve, undefined, reject);
  });
}
function withTimeout(promise, ms, label) {
  return Promise.race([
    promise,
    new Promise((_, rej) => setTimeout(() => rej(new Error(label || "timeout")), ms)),
  ]);
}

async function trySamba() {
  for (const url of SAMBA_URLS) {
    try {
      const fbx = await withTimeout(loadFBX(url), 14000, "samba-timeout");
      if (fbx) return { fbx, url };
    } catch (err) {
      /* try next host */
    }
  }
  return null;
}

async function loadCaster() {
  const xbotP = loadGLTF(XBOT_URL).catch(() => null);
  const samba = await trySamba();
  if (samba) {
    const xbot = await Promise.race([
      xbotP,
      new Promise((r) => setTimeout(() => r(null), 2800)),
    ]);
    try {
      const root = rigTexturedHuman(
        samba.fbx,
        samba.fbx.animations || [],
        xbot,
        "samba",
        samba.url
      );
      finishLoad(root, "samba");
      return;
    } catch (err) {
      /* fall through */
    }
  }
  try {
    const gltf = await withTimeout(loadGLTF(RIGGED_URL), 8000, "rigged-timeout");
    const root = rigTexturedHuman(
      gltf.scene,
      gltf.animations || [],
      null,
      "rigged",
      RIGGED_URL
    );
    finishLoad(root, "rigged");
    return;
  } catch (err) {
    finishLoad(null, "fallback");
  }
}

loadCaster().catch(() => finishLoad(null, "fallback"));

/* ------------------------------------------------------------------ */
/* Targets                                                             */
/* ------------------------------------------------------------------ */
const targets = [];
function createTarget(kind, x, z) {
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  let mesh, color, halo = null;
  if (kind === "crystal") {
    color = 0x66a0ff;
    mesh = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.55, 0),
      new THREE.MeshStandardMaterial({
        color: 0x224488, emissive: color, emissiveIntensity: 1.5,
        roughness: 0.22, metalness: 0.58, transparent: true, opacity: 0.92,
      })
    );
    mesh.position.y = 1.05;
    mesh.scale.y = 1.35;
  } else {
    color = 0xff6688;
    mesh = new THREE.Mesh(
      new THREE.SphereGeometry(0.42, 14, 14),
      new THREE.MeshStandardMaterial({
        color: 0x331018, emissive: color, emissiveIntensity: 1.6,
        roughness: 0.32, metalness: 0.22, transparent: true, opacity: 0.88,
      })
    );
    mesh.position.y = 1.25;
    halo = new THREE.Mesh(
      new THREE.SphereGeometry(0.62, 12, 12),
      new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.14, depthWrite: false, blending: THREE.AdditiveBlending })
    );
    halo.position.y = 1.25;
    g.add(halo);
  }
  mesh.castShadow = true;
  g.add(mesh);
  const light = new THREE.PointLight(color, 1.4, 5.5, 2);
  light.position.y = 1.2;
  g.add(light);
  scene.add(g);
  targets.push({
    group: g, mesh, light, color, kind, halo,
    hp: 1, alive: true, respawn: 0, hitFlash: 0, baseY: mesh.position.y,
    home: new THREE.Vector3(x, 0, z),
  });
}
for (const s of [
  ["crystal", 6.5, -6], ["wraith", -7.2, -4.5], ["crystal", -5, 7.5],
  ["wraith", 8.5, 5.2], ["crystal", 0, 11], ["wraith", -11, 1.5],
  ["crystal", 12, -2], ["wraith", 3.5, -12],
]) createTarget(s[0], s[1], s[2]);

/* ------------------------------------------------------------------ */
/* Particle engine + VFX pools                                         */
/* ------------------------------------------------------------------ */
const pVert = `
attribute vec3 color;
attribute float aSize;
attribute float aLife;
varying vec3 vColor;
varying float vLife;
void main() {
  vColor = color;
  vLife = aLife;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_PointSize = clamp(aSize * (300.0 / max(-mv.z, 0.4)), 1.0, 56.0);
  gl_Position = projectionMatrix * mv;
}
`;
const pFrag = `
varying vec3 vColor;
varying float vLife;
void main() {
  vec2 p = gl_PointCoord * 2.0 - 1.0;
  float d = dot(p, p);
  float a = smoothstep(1.0, 0.06, d) * vLife;
  if (a < 0.012) discard;
  gl_FragColor = vec4(vColor * (0.7 + 0.55 * vLife), a);
}
`;

class ParticleEngine {
  constructor(scene, max = 900) {
    this.max = max;
    this.pos = new Float32Array(max * 3);
    this.vel = new Float32Array(max * 3);
    this.col = new Float32Array(max * 3);
    this.life = new Float32Array(max);
    this.maxL = new Float32Array(max);
    this.size = new Float32Array(max);
    this.grav = new Float32Array(max);
    this.drag = new Float32Array(max);
    this.geo = new THREE.BufferGeometry();
    this.geo.setAttribute("position", new THREE.BufferAttribute(this.pos, 3));
    this.geo.setAttribute("color", new THREE.BufferAttribute(this.col, 3));
    this.geo.setAttribute("aSize", new THREE.BufferAttribute(this.size, 1));
    this.geo.setAttribute("aLife", new THREE.BufferAttribute(this.life, 1));
    this.mat = new THREE.ShaderMaterial({
      vertexShader: pVert, fragmentShader: pFrag,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    });
    this.points = new THREE.Points(this.geo, this.mat);
    this.points.frustumCulled = false;
    scene.add(this.points);
  }
  spawn(x, y, z, vx, vy, vz, r, g, b, life, size, grav = 0, drag = 0.4) {
    let i = 0, best = 0, bestL = 2;
    for (; i < this.max; i++) {
      if (this.life[i] <= 0) { best = i; break; }
      if (this.life[i] < bestL) { bestL = this.life[i]; best = i; }
    }
    i = best;
    this.pos[i*3]=x; this.pos[i*3+1]=y; this.pos[i*3+2]=z;
    this.vel[i*3]=vx; this.vel[i*3+1]=vy; this.vel[i*3+2]=vz;
    this.col[i*3]=r; this.col[i*3+1]=g; this.col[i*3+2]=b;
    this.life[i]=1; this.maxL[i]=life; this.size[i]=size;
    this.grav[i]=grav; this.drag[i]=drag;
  }
  burst(p, n, speed, col, life, size, grav, ySpread = 0.4) {
    n = Math.max(4, Math.round(n * FX_SCALE));
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = speed * (0.35 + Math.random() * 0.75);
      this.spawn(
        p.x, p.y, p.z,
        Math.cos(a) * sp, (Math.random() - 0.2) * speed * ySpread + 0.4, Math.sin(a) * sp,
        col.r, col.g, col.b, life * (0.6 + Math.random() * 0.6),
        size * (0.6 + Math.random() * 0.8), grav
      );
    }
  }
  update(dt) {
    for (let i = 0; i < this.max; i++) {
      if (this.life[i] <= 0) continue;
      this.life[i] -= dt / this.maxL[i];
      if (this.life[i] <= 0) { this.life[i] = 0; this.pos[i*3+1] = -99; continue; }
      const d = Math.exp(-this.drag[i] * dt);
      this.vel[i*3] *= d;
      this.vel[i*3+1] = this.vel[i*3+1] * d - this.grav[i] * dt;
      this.vel[i*3+2] *= d;
      this.pos[i*3] += this.vel[i*3] * dt;
      this.pos[i*3+1] += this.vel[i*3+1] * dt;
      this.pos[i*3+2] += this.vel[i*3+2] * dt;
    }
    this.geo.attributes.position.needsUpdate = true;
    this.geo.attributes.aLife.needsUpdate = true;
  }
}
const fx = new ParticleEngine(scene, MOBILE ? 480 : 1100);

class Ribbon {
  constructor(color, segs = 20, width = 0.2) {
    this.segs = segs;
    this.width = width;
    this.pts = [];
    this.geo = new THREE.BufferGeometry();
    this.pos = new Float32Array(segs * 2 * 3);
    this.col = new Float32Array(segs * 2 * 3);
    this.geo.setAttribute("position", new THREE.BufferAttribute(this.pos, 3));
    this.geo.setAttribute("color", new THREE.BufferAttribute(this.col, 3));
    const idx = [];
    for (let i = 0; i < segs - 1; i++) {
      const a = i * 2, b = a + 1, c = a + 2, d = a + 3;
      idx.push(a, b, c, b, d, c);
    }
    this.geo.setIndex(idx);
    this.color = new THREE.Color(color);
    this.mesh = new THREE.Mesh(this.geo, new THREE.MeshBasicMaterial({
      vertexColors: true, transparent: true, opacity: 0.9,
      side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false,
    }));
    this.mesh.frustumCulled = false;
    scene.add(this.mesh);
  }
  push(p) {
    this.pts.push(p.clone());
    if (this.pts.length > this.segs) this.pts.shift();
    this.rebuild();
  }
  rebuild() {
    const n = this.pts.length;
    if (n < 2) { this.mesh.visible = false; return; }
    this.mesh.visible = true;
    for (let i = 0; i < this.segs; i++) {
      const t = n === 1 ? 0 : i / (this.segs - 1);
      const fi = t * (n - 1);
      const i0 = Math.min(n - 1, Math.floor(fi));
      const i1 = Math.min(n - 1, i0 + 1);
      const a = this.pts[i0];
      const b = this.pts[i1];
      tmpV.subVectors(i1 === i0 ? this.pts[Math.max(0, i0 - 1)] : b, a);
      if (tmpV.lengthSq() < 1e-6) tmpV.set(0, 0, 1);
      tmpV.normalize();
      tmpV2.crossVectors(tmpV, UP).normalize().multiplyScalar(this.width * (1 - i / this.segs) + 0.02);
      const k = i * 6;
      this.pos[k] = a.x + tmpV2.x; this.pos[k+1] = a.y + tmpV2.y; this.pos[k+2] = a.z + tmpV2.z;
      this.pos[k+3] = a.x - tmpV2.x; this.pos[k+4] = a.y - tmpV2.y; this.pos[k+5] = a.z - tmpV2.z;
      const fade = 1 - i / this.segs;
      const c = this.color;
      this.col[k] = c.r * fade; this.col[k+1] = c.g * fade; this.col[k+2] = c.b * fade;
      this.col[k+3] = c.r * fade * 0.6; this.col[k+4] = c.g * fade * 0.6; this.col[k+5] = c.b * fade * 0.6;
    }
    this.geo.attributes.position.needsUpdate = true;
    this.geo.attributes.color.needsUpdate = true;
  }
  dispose() {
    scene.remove(this.mesh);
    this.geo.dispose();
    this.mesh.material.dispose();
  }
}

const shockPool = [];
function spawnShock(pos, color, maxScale, life, thickness = 0.055) {
  let s = shockPool.find((o) => !o.alive);
  if (!s) {
    const mesh = new THREE.Mesh(
      new THREE.TorusGeometry(1, thickness, 8, 48),
      new THREE.MeshBasicMaterial({
        color, transparent: true, opacity: 0.95,
        blending: THREE.AdditiveBlending, depthWrite: false,
      })
    );
    mesh.rotation.x = Math.PI / 2;
    scene.add(mesh);
    s = { mesh, alive: false, t: 0, life: 1, maxScale: 4 };
    shockPool.push(s);
  }
  s.alive = true; s.t = 0; s.life = life; s.maxScale = maxScale;
  s.mesh.visible = true;
  s.mesh.position.copy(pos);
  s.mesh.position.y = Math.max(pos.y, 0.05);
  s.mesh.scale.setScalar(0.12);
  s.mesh.material.color.set(color);
  s.mesh.material.opacity = 0.95;
  return s;
}

const lightPool = [];
function spawnLight(pos, color, intensity, dist, life) {
  let L = lightPool.find((o) => !o.alive);
  if (!L) {
    const pl = new THREE.PointLight(color, intensity, dist, 1.6);
    scene.add(pl);
    L = { pl, alive: false, t: 0, life: 1, i0: 1 };
    lightPool.push(L);
  }
  L.alive = true; L.t = 0; L.life = life; L.i0 = intensity;
  L.pl.color.set(color);
  L.pl.intensity = intensity;
  L.pl.distance = dist;
  L.pl.position.copy(pos);
  L.pl.visible = true;
  return L;
}

const flashMeshes = [];
function spawnFlashSphere(pos, color, scale, life) {
  let f = flashMeshes.find((o) => !o.alive);
  if (!f) {
    const mesh = new THREE.Mesh(
      new THREE.SphereGeometry(1, 14, 14),
      new THREE.MeshBasicMaterial({
        color, transparent: true, opacity: 0.6,
        blending: THREE.AdditiveBlending, depthWrite: false,
      })
    );
    scene.add(mesh);
    f = { mesh, alive: false, t: 0, life: 1, s0: 1, s1: 2 };
    flashMeshes.push(f);
  }
  f.alive = true; f.t = 0; f.life = life; f.s0 = scale * 0.18; f.s1 = scale;
  f.mesh.visible = true;
  f.mesh.position.copy(pos);
  f.mesh.material.color.set(color);
  f.mesh.material.opacity = 0.75;
  f.mesh.scale.setScalar(f.s0);
}

function spawnDecal(pos, tex, color, scale, life) {
  const mesh = new THREE.Mesh(
    new THREE.CircleGeometry(1, 28),
    new THREE.MeshBasicMaterial({
      map: tex, color, transparent: true, opacity: 0.85,
      blending: THREE.AdditiveBlending, depthWrite: false,
    })
  );
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.set(pos.x, 0.04, pos.z);
  mesh.scale.setScalar(scale);
  scene.add(mesh);
  addTimed(mesh, life, (o, k) => { o.material.opacity = 0.85 * (1 - k); o.scale.setScalar(scale * (1 + k * 0.12)); });
}

const extraFX = [];
function addTimed(obj, life, tick, retain = false) {
  extraFX.push({ obj, t: 0, life, tick, retain });
}

function screenFlash(hex, amount) {
  state.flash = Math.max(state.flash, amount);
  state.flashColor.set(hex);
  const el = document.getElementById("flash");
  if (el) {
    el.style.background = "#" + new THREE.Color(hex).getHexString();
    el.style.opacity = String(Math.min(0.55, amount));
  }
}

function spellColor(id) {
  return new THREE.Color(SPELLS[id].hex);
}
function spellInt(id) {
  return vfx.spellIntensity[id] || 1;
}

/* ------------------------------------------------------------------ */
/* Combat helpers                                                      */
/* ------------------------------------------------------------------ */
function staffWorld() {
  const u = player.userData || {};
  if (u.hand) {
    u.hand.getWorldPosition(tmpV);
    return tmpV.clone();
  }
  if (u.orb) {
    u.orb.getWorldPosition(tmpV);
    return tmpV.clone();
  }
  return player.position.clone().add(new THREE.Vector3(0.14, 0.92, 0.08));
}

function damageAt(pos, radius) {
  let n = 0;
  for (const t of targets) {
    if (!t.alive) continue;
    t.mesh.getWorldPosition(tmpV2);
    if (tmpV2.distanceTo(pos) <= radius) { hitTarget(t); n++; }
  }
  return n;
}

function shatterTarget(t) {
  const p = new THREE.Vector3();
  t.mesh.getWorldPosition(p);
  const n = t.kind === "crystal" ? (MOBILE ? 6 : 10) : (MOBILE ? 5 : 8);
  for (let i = 0; i < n; i++) {
    const geo = t.kind === "crystal"
      ? new THREE.OctahedronGeometry(0.1 + Math.random() * 0.12, 0)
      : new THREE.TetrahedronGeometry(0.12 + Math.random() * 0.08, 0);
    const mat = t.mesh.material.clone();
    mat.transparent = true;
    const shard = new THREE.Mesh(geo, mat);
    shard.position.copy(p);
    shard.rotation.set(Math.random() * 3, Math.random() * 3, Math.random() * 3);
    scene.add(shard);
    const vel = new THREE.Vector3((Math.random() - 0.5) * 7, 2 + Math.random() * 5, (Math.random() - 0.5) * 7);
    addTimed(shard, 0.75, (o, k, dt) => {
      o.position.addScaledVector(vel, dt);
      vel.y -= 11 * dt;
      o.rotation.x += dt * 8;
      o.rotation.z += dt * 6;
      o.material.opacity = 0.95 * (1 - k);
      o.scale.setScalar(1 - k * 0.35);
    });
  }
}

function hitTarget(t) {
  t.hitFlash = 0.18;
  t.hp -= 1;
  if (t.hp <= 0) {
    t.alive = false;
    t.respawn = 3.6 + Math.random() * 1.4;
    t.group.visible = false;
    const p = new THREE.Vector3();
    t.mesh.getWorldPosition(p);
    const c = new THREE.Color(t.color);
    fx.burst(p, 34, 6.2, c, 0.75, 0.3, 2.4, 0.85);
    spawnShock(p, t.color, 3.4, 0.45);
    spawnLight(p, t.color, 6, 8, 0.35);
    shatterTarget(t);
    toast(t.kind === "crystal" ? "CRYSTAL SHATTERED" : "WRAITH BANISHED");
  }
}

function toast(msg) {
  const el = document.getElementById("toast");
  el.textContent = msg;
  el.classList.add("show");
  clearTimeout(toast._h);
  toast._h = setTimeout(() => el.classList.remove("show"), 900);
}

const projectiles = [];

function launchBolt(kind) {
  const origin = staffWorld();
  const dir = state.aim.clone().sub(origin);
  if (dir.lengthSq() < 0.01) dir.copy(playerFacing);
  dir.normalize();
  const isFire = kind === 0;
  const col = spellColor(kind);
  const intens = spellInt(kind);
  const geo = isFire ? new THREE.SphereGeometry(0.13, 12, 12) : new THREE.OctahedronGeometry(0.15, 0);
  const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({
    color: col, emissive: col, emissiveIntensity: 3.6, roughness: 0.18,
  }));
  mesh.position.copy(origin);
  scene.add(mesh);
  const spr = new THREE.Sprite(new THREE.SpriteMaterial({
    map: isFire ? TEX.glowFire : TEX.glowIce, color: col, transparent: true, opacity: 0.85,
    blending: THREE.AdditiveBlending, depthWrite: false,
  }));
  spr.scale.set(0.9, 0.9, 1);
  mesh.add(spr);
  const light = new THREE.PointLight(col, 3.8 * intens, 8, 2);
  mesh.add(light);
  const ribbon = new Ribbon(col, isFire ? 22 : 16, isFire ? 0.22 : 0.12);
  projectiles.push({
    kind, mesh, vel: dir.multiplyScalar(isFire ? 26 : 33),
    life: 1.4, trail: 0, radius: isFire ? 1.55 : 1.35, ribbon, col, intens,
  });
}

function explodeFire(p) {
  const c = spellColor(0);
  const k = spellInt(0);
  fx.burst(p, 48 * k, 7.6, c, 0.58, 0.34, 1.5, 0.75);
  fx.burst(p, 18, 3.4, new THREE.Color(0xffee88), 0.42, 0.24, 0.4, 0.5);
  spawnShock(p, c, 4.6, 0.42);
  spawnFlashSphere(p, 0xffaa44, 2.1, 0.24);
  spawnLight(p, c, 12 * k, 13, 0.38);
  spawnDecal(p, TEX.scorch, c, 1.8, 2.8);
  screenFlash(SPELLS[0].hex, 0.18 * k);
  state.shake = Math.max(state.shake, 0.2);
  damageAt(p, 1.75);
}

function explodeIce(p) {
  const c = spellColor(1);
  const k = spellInt(1);
  fx.burst(p, 40 * k, 5.6, c, 0.75, 0.28, 0.12, 0.32);
  fx.burst(p, 12, 2.4, new THREE.Color(0xffffff), 0.55, 0.18, 0.04, 0.18);
  spawnShock(p, c, 3.6, 0.52, 0.035);
  spawnLight(p, c, 8 * k, 11, 0.42);
  spawnDecal(p, TEX.frost, c, 1.5, 2.2);
  screenFlash(SPELLS[1].hex, 0.1 * k);
  const n = MOBILE ? 5 : 8;
  for (let i = 0; i < n; i++) {
    const crystal = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.13 + Math.random() * 0.1, 0),
      new THREE.MeshStandardMaterial({
        color: c, emissive: c, emissiveIntensity: 2.0,
        transparent: true, opacity: 0.94, roughness: 0.16, metalness: 0.45,
      })
    );
    const a = (i / n) * Math.PI * 2 + Math.random() * 0.2;
    crystal.position.set(p.x + Math.cos(a) * 0.55, p.y + 0.15, p.z + Math.sin(a) * 0.55);
    crystal.rotation.set(Math.random(), Math.random(), Math.random());
    scene.add(crystal);
    addTimed(crystal, 0.85, (o, kk) => {
      const s = kk < 0.2 ? kk / 0.2 : 1 - (kk - 0.2) / 0.8;
      o.scale.setScalar(0.25 + s * 1.15);
      o.position.y = p.y + 0.15 + kk * 0.4;
      o.material.opacity = 0.95 * (1 - kk);
      o.rotation.y += 0.05;
    });
  }
  damageAt(p, 1.6);
}

function castMeteor() {
  const impact = state.aim.clone();
  impact.y = 0;
  const c = spellColor(2);
  const k = spellInt(2);
  const mark = new THREE.Mesh(
    new THREE.RingGeometry(0.55, 1.25, 36),
    new THREE.MeshBasicMaterial({
      color: c, transparent: true, opacity: 0.8,
      side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false,
    })
  );
  mark.rotation.x = -Math.PI / 2;
  mark.position.copy(impact);
  mark.position.y = 0.04;
  scene.add(mark);
  addTimed(mark, 0.62, (o, kk) => { o.material.opacity = 0.8 * (1 - kk); o.scale.setScalar(1 + kk * 0.5); });

  const rock = new THREE.Mesh(
    new THREE.IcosahedronGeometry(0.62, 0),
    new THREE.MeshStandardMaterial({ color: 0x22110a, emissive: c, emissiveIntensity: 3.0, roughness: 0.45 })
  );
  rock.position.set(impact.x + 4.2, 30, impact.z + 2.6);
  scene.add(rock);
  const glow = new THREE.Mesh(
    new THREE.SphereGeometry(1.05, 12, 12),
    new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: 0.4, blending: THREE.AdditiveBlending, depthWrite: false })
  );
  rock.add(glow);
  const spr = new THREE.Sprite(new THREE.SpriteMaterial({
    map: TEX.glowFire, color: c, transparent: true, opacity: 0.85,
    blending: THREE.AdditiveBlending, depthWrite: false,
  }));
  spr.scale.set(2.4, 2.4, 1);
  rock.add(spr);
  const pl = new THREE.PointLight(c, 12 * k, 20, 1.3);
  rock.add(pl);
  const ribbon = new Ribbon(c, 26, 0.38);
  addTimed(rock, 0.78, (o, kk, dt) => {
    o.position.lerp(impact, 1 - Math.pow(1 - kk, 1.55));
    o.position.y = THREE.MathUtils.lerp(30, 0.4, kk * kk);
    o.rotation.x += dt * 9;
    o.rotation.z += dt * 6;
    ribbon.push(o.position);
    fx.spawn(o.position.x, o.position.y, o.position.z,
      (Math.random() - 0.5) * 2.2, 1.4, (Math.random() - 0.5) * 2.2,
      c.r, c.g, c.b, 0.5, 0.4, 0.15);
    if (kk >= 0.98 && !o.userData.boom) {
      o.userData.boom = true;
      ribbon.dispose();
      meteorImpact(impact);
    }
  });
}

function meteorImpact(p) {
  const c = spellColor(2);
  const k = spellInt(2);
  explodeFire(p);
  fx.burst(p, 62 * k, 10.5, c, 0.75, 0.44, 3.4, 1.15);
  spawnShock(p, c, 9.2, 0.58);
  spawnShock(p, 0xffaa44, 5.6, 0.42);
  spawnFlashSphere(p, c, 4.0, 0.32);
  spawnLight(p, c, 22 * k, 24, 0.6);
  spawnDecal(p, TEX.scorch, c, 3.1, 4.2);
  screenFlash(SPELLS[2].hex, 0.32 * k);
  state.shake = Math.max(state.shake, 0.62);
  damageAt(p, 3.5);
}

function castRadiant() {
  const p = player.position.clone();
  p.y = 0.72;
  const c = spellColor(3);
  const k = spellInt(3);
  spawnFlashSphere(p, c, 7.2, 0.5);
  spawnShock(p, c, 11, 0.75);
  spawnShock(p, 0xffffff, 7, 0.5, 0.03);
  spawnLight(p, c, 16 * k, 22, 0.65);
  spawnDecal(p, TEX.sigil, c, 3.4, 1.4);
  screenFlash(SPELLS[3].hex, 0.28 * k);
  state.shake = Math.max(state.shake, 0.14);
  state.exposureKick = 0.55 * k;
  if (vfx.godRays) {
    const n = MOBILE ? 6 : 10;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      const plane = new THREE.Mesh(
        new THREE.PlaneGeometry(0.85, 16),
        new THREE.MeshBasicMaterial({
          map: TEX.ray, color: c, transparent: true, opacity: 0.32 * k,
          side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false,
        })
      );
      plane.position.set(p.x + Math.cos(a) * 0.35, 7.4, p.z + Math.sin(a) * 0.35);
      plane.rotation.y = a;
      scene.add(plane);
      addTimed(plane, 0.95, (o, kk) => {
        o.material.opacity = 0.34 * k * (1 - kk);
        o.scale.y = 1 + kk * 0.3;
        o.rotation.y += 0.012;
      });
    }
  }
  for (const t of targets) {
    if (!t.alive) continue;
    t.hitFlash = 0.4;
    t.mesh.getWorldPosition(tmpV2);
    fx.burst(tmpV2, 12, 2.4, c, 0.5, 0.2, 0.1, 0.3);
  }
  damageAt(p, 14);
  toast("RADIANT VISION");
}

function castPillar() {
  const p = state.aim.clone();
  p.y = 0;
  const c = spellColor(4);
  const k = spellInt(4);
  const group = new THREE.Group();
  scene.add(group);
  const beam = new THREE.Mesh(
    new THREE.CylinderGeometry(0.62, 0.82, 18, 22, 1, true),
    new THREE.MeshBasicMaterial({
      color: c, transparent: true, opacity: 0.28 * k,
      side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false,
    })
  );
  beam.position.set(p.x, 9, p.z);
  group.add(beam);
  const cone = new THREE.Mesh(
    new THREE.ConeGeometry(1.15, 16, 20, 1, true),
    new THREE.MeshBasicMaterial({
      color: c, transparent: true, opacity: 0.16 * k,
      side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false,
    })
  );
  cone.position.set(p.x, 8, p.z);
  group.add(cone);
  const core = new THREE.Mesh(
    new THREE.CylinderGeometry(0.14, 0.14, 18, 10, 1, true),
    new THREE.MeshBasicMaterial({
      color: 0xffffff, transparent: true, opacity: 0.75,
      side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false,
    })
  );
  core.position.copy(beam.position);
  group.add(core);
  for (let i = 0; i < 3; i++) {
    const plane = new THREE.Mesh(
      new THREE.PlaneGeometry(1.6, 18),
      new THREE.MeshBasicMaterial({
        map: TEX.ray, color: c, transparent: true, opacity: 0.4 * k,
        side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false,
      })
    );
    plane.position.copy(beam.position);
    plane.rotation.y = (i / 3) * Math.PI;
    group.add(plane);
  }
  spawnDecal(p, TEX.sigil, c, 2.4, 1.5);
  spawnShock(p, c, 5.8, 0.75);
  spawnLight(new THREE.Vector3(p.x, 4, p.z), c, 18 * k, 20, 1.2);
  screenFlash(SPELLS[4].hex, 0.16 * k);
  state.shake = Math.max(state.shake, 0.3);
  addTimed(group, 1.2, (o, kk) => {
    const fade = Math.sin(kk * Math.PI);
    o.children.forEach((ch, idx) => {
      if (ch.material) ch.material.opacity = (idx === 2 ? 0.8 : 0.28) * fade * k;
      if (idx > 2) ch.rotation.y += 0.02;
    });
    o.children[0].scale.x = o.children[0].scale.z = 0.72 + fade * 0.5;
    if (Math.random() < 0.7) {
      fx.spawn(p.x + (Math.random() - 0.5) * 0.9, 0.2 + Math.random() * 14, p.z + (Math.random() - 0.5) * 0.9,
        0, 3.5 + Math.random() * 3, 0, c.r, c.g, c.b, 0.6, 0.24, -0.35, 0.2);
    }
    if (kk < 0.85) damageAt(new THREE.Vector3(p.x, 1, p.z), 1.85);
  });
  toast("PILLAR OF LIGHT");
}

function tryCast() {
  if (!state.started || !state.inputReady) return;
  const id = state.selected;
  if (state.cds[id] > 0) return;
  state.cds[id] = SPELLS[id].cd;
  castTimer = 0.32;
  const tip = staffWorld();
  const col = spellColor(id);
  fx.burst(tip, 14, 2.6, col, 0.32, 0.18, 0.2, 0.4);
  if (id === 0) launchBolt(0);
  else if (id === 1) launchBolt(1);
  else if (id === 2) castMeteor();
  else if (id === 3) castRadiant();
  else if (id === 4) castPillar();
}

/* ------------------------------------------------------------------ */
/* Input / camera                                                      */
/* ------------------------------------------------------------------ */
const canvas = renderer.domElement;

function doJump() {
  if (!state.started || !state.inputReady) return;
  if (onGround) { jumpV = 6.15; onGround = false; }
}

function requestLockIfDesktop() {
  if (MOBILE) return;
  if (canvas.requestPointerLock) canvas.requestPointerLock();
}

window.addEventListener("keydown", (e) => {
  state.keys[e.code] = true;
  if (e.code === "Digit1" || e.code === "Numpad1") selectSpell(0);
  if (e.code === "Digit2" || e.code === "Numpad2") selectSpell(1);
  if (e.code === "Digit3" || e.code === "Numpad3") selectSpell(2);
  if (e.code === "Digit4" || e.code === "Numpad4") selectSpell(3);
  if (e.code === "Digit5" || e.code === "Numpad5") selectSpell(4);
  if (e.code === "Space") { e.preventDefault(); doJump(); }
  if (e.code === "KeyF" || e.code === "KeyE") tryCast();
});
window.addEventListener("keyup", (e) => { state.keys[e.code] = false; });

canvas.addEventListener("mousedown", (e) => {
  if (!state.started || MOBILE) return;
  if (e.button === 0) tryCast();
  if (e.button === 2 || e.button === 0) {
    if (!state.pointerLocked) requestLockIfDesktop();
  }
});
canvas.addEventListener("contextmenu", (e) => e.preventDefault());
document.addEventListener("pointerlockchange", () => {
  state.pointerLocked = document.pointerLockElement === canvas;
});
document.addEventListener("mousemove", (e) => {
  if (!state.started || MOBILE) return;
  if (state.pointerLocked || e.buttons === 2) {
    state.yaw -= e.movementX * 0.0024;
    state.pitch -= e.movementY * 0.0020;
    state.pitch = THREE.MathUtils.clamp(state.pitch, -0.9, 0.35);
  }
});

function selectSpell(i) {
  state.selected = i;
  syncUI();
}

function startGame() {
  if (state.started) return;
  if (!state.avatarReady) { state.wantStart = true; return; }
  document.getElementById("boot").classList.add("hide");
  state.started = true;
  setTimeout(() => { state.inputReady = true; }, MOBILE ? 280 : 40);
  requestLockIfDesktop();
}

document.getElementById("boot").addEventListener("pointerup", (e) => {
  e.preventDefault();
  startGame();
});

/* ------------------------------------------------------------------ */
/* Touch controls                                                      */
/* ------------------------------------------------------------------ */
const touchCtl = {
  joyId: null, joyOX: 0, joyOY: 0,
  lookId: null, lookX: 0, lookY: 0, lookMoved: 0, lookT0: 0,
};

function applyLookDelta(dx, dy) {
  state.yaw -= dx * 0.0052;
  state.pitch -= dy * 0.0044;
  state.pitch = THREE.MathUtils.clamp(state.pitch, -0.9, 0.35);
}

function setupTouch() {
  if (MOBILE) document.body.classList.add("is-mobile");

  const cta = document.getElementById("boot-cta");
  const keys = document.getElementById("boot-keys");
  const hint = document.getElementById("hint-bar");
  if (MOBILE && hint) hint.textContent = "左移 · 右看 · CAST 施法";
  if (MOBILE && state.avatarReady) {
    if (cta) cta.textContent = "点击开始";
    if (keys) keys.textContent = "左摇杆移动 · 右滑视角 · 点按施法 · 底栏选法术";
  }

  const joyZone = document.getElementById("joy-zone");
  const joyBase = document.getElementById("joy-base");
  const joyKnob = document.getElementById("joy-knob");
  const lookZone = document.getElementById("look-zone");
  const btnCast = document.getElementById("btn-cast");
  const btnJump = document.getElementById("btn-jump");
  const btnVfx = document.getElementById("btn-vfx");
  const vfxDock = document.getElementById("vfx-dock");
  if (!joyZone || !lookZone) return;

  const JOY_R = 48;
  function setJoyVisual(dx, dy) {
    if (joyKnob) joyKnob.style.transform = `translate(${dx}px, ${dy}px)`;
  }
  function joyFromTouch(t) {
    let dx = t.clientX - touchCtl.joyOX;
    let dy = t.clientY - touchCtl.joyOY;
    const len = Math.hypot(dx, dy);
    if (len > JOY_R) { dx = dx * JOY_R / len; dy = dy * JOY_R / len; }
    state.joyX = dx / JOY_R;
    state.joyY = dy / JOY_R;
    setJoyVisual(dx, dy);
  }
  function joyEnd() {
    touchCtl.joyId = null;
    state.joyX = 0; state.joyY = 0;
    setJoyVisual(0, 0);
    if (joyBase) joyBase.classList.remove("show");
  }

  joyZone.addEventListener("touchstart", (e) => {
    const t = e.changedTouches[0];
    if (!t) return;
    e.preventDefault();
    touchCtl.joyId = t.identifier;
    const rect = joyZone.getBoundingClientRect();
    touchCtl.joyOX = t.clientX;
    touchCtl.joyOY = t.clientY;
    if (joyBase) {
      joyBase.style.left = (t.clientX - rect.left) + "px";
      joyBase.style.top = (t.clientY - rect.top) + "px";
      joyBase.classList.add("show");
    }
    joyFromTouch(t);
  }, { passive: false });
  joyZone.addEventListener("touchmove", (e) => {
    e.preventDefault();
    for (const t of e.changedTouches) {
      if (t.identifier === touchCtl.joyId) joyFromTouch(t);
    }
  }, { passive: false });
  joyZone.addEventListener("touchend", (e) => {
    e.preventDefault();
    for (const t of e.changedTouches) {
      if (t.identifier === touchCtl.joyId) joyEnd();
    }
  }, { passive: false });
  joyZone.addEventListener("touchcancel", (e) => {
    for (const t of e.changedTouches) {
      if (t.identifier === touchCtl.joyId) joyEnd();
    }
  }, { passive: false });

  lookZone.addEventListener("touchstart", (e) => {
    const t = e.changedTouches[0];
    if (!t) return;
    e.preventDefault();
    touchCtl.lookId = t.identifier;
    touchCtl.lookX = t.clientX;
    touchCtl.lookY = t.clientY;
    touchCtl.lookMoved = 0;
    touchCtl.lookT0 = performance.now();
  }, { passive: false });
  lookZone.addEventListener("touchmove", (e) => {
    e.preventDefault();
    for (const t of e.changedTouches) {
      if (t.identifier !== touchCtl.lookId) continue;
      const dx = t.clientX - touchCtl.lookX;
      const dy = t.clientY - touchCtl.lookY;
      touchCtl.lookMoved += Math.hypot(dx, dy);
      if (state.started) applyLookDelta(dx, dy);
      touchCtl.lookX = t.clientX;
      touchCtl.lookY = t.clientY;
    }
  }, { passive: false });
  function lookEnd(t) {
    if (t.identifier !== touchCtl.lookId) return;
    const dt = performance.now() - touchCtl.lookT0;
    const tap = touchCtl.lookMoved < 14 && dt < 280;
    touchCtl.lookId = null;
    if (tap && state.started) tryCast();
  }
  lookZone.addEventListener("touchend", (e) => {
    e.preventDefault();
    for (const t of e.changedTouches) lookEnd(t);
  }, { passive: false });
  lookZone.addEventListener("touchcancel", (e) => {
    for (const t of e.changedTouches) {
      if (t.identifier === touchCtl.lookId) touchCtl.lookId = null;
    }
  }, { passive: false });

  function bindBtn(el, fn) {
    if (!el) return;
    el.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      e.stopPropagation();
      fn();
    });
  }
  bindBtn(btnCast, tryCast);
  bindBtn(btnJump, doJump);
  if (btnVfx && vfxDock) {
    btnVfx.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      e.stopPropagation();
      vfxDock.classList.toggle("open");
    });
  }
}
setupTouch();

document.addEventListener("touchmove", (e) => {
  if (e.target && e.target.closest && e.target.closest("#vfx-dock")) return;
  e.preventDefault();
}, { passive: false });

/* ------------------------------------------------------------------ */
/* VFX editor wiring                                                   */
/* ------------------------------------------------------------------ */
function bindRange(id, valId, apply) {
  const el = document.getElementById(id);
  const lab = document.getElementById(valId);
  if (!el) return;
  const sync = () => {
    const n = parseFloat(el.value);
    if (lab) lab.textContent = n.toFixed(2);
    apply(n);
  };
  el.addEventListener("input", sync);
  sync();
}

document.querySelectorAll(".gui-head").forEach((h) => {
  h.addEventListener("click", () => h.parentElement.classList.toggle("open"));
});

if (MOBILE) {
  const b = document.getElementById("s-bloom");
  const e = document.getElementById("s-exposure");
  if (b) b.value = String(vfx.bloomStrength);
  if (e) e.value = String(vfx.exposure);
}

document.getElementById("tog-bloom").addEventListener("change", (e) => {
  vfx.bloom = e.target.checked;
  bloomPass.enabled = vfx.bloom;
});
document.getElementById("tog-fog").addEventListener("change", (e) => {
  vfx.fog = e.target.checked;
  scene.fog.density = vfx.fog ? vfx.fogDensity : 0;
});
document.getElementById("tog-rays").addEventListener("change", (e) => {
  vfx.godRays = e.target.checked;
  godRayGroup.visible = vfx.godRays;
});
document.getElementById("tog-dust").addEventListener("change", (e) => {
  vfx.dust = e.target.checked;
  dustPoints.visible = vfx.dust;
});

bindRange("s-exposure", "v-exposure", (n) => { vfx.exposure = n; renderer.toneMappingExposure = n + state.exposureKick; });
bindRange("s-fog", "v-fog", (n) => { vfx.fogDensity = n; if (vfx.fog) scene.fog.density = n; });
bindRange("s-dust", "v-dust", (n) => { vfx.dustAmount = n; dustMat.opacity = 0.45 * n; });
bindRange("s-bloom", "v-bloom", (n) => { vfx.bloomStrength = n; bloomPass.strength = n; });
bindRange("s-thresh", "v-thresh", (n) => { vfx.bloomThreshold = n; bloomPass.threshold = n; });
bindRange("s-radius", "v-radius", (n) => { vfx.bloomRadius = n; bloomPass.radius = n; });
bindRange("s-vig", "v-vig", (n) => {
  vfx.vignette = n;
  vignettePass.uniforms.darkness.value = n;
  const vg = document.getElementById("vignette");
  if (vg) vg.style.opacity = String(0.35 + n * 0.65);
});
bindRange("s-rays", "v-rays", (n) => {
  vfx.godRayIntensity = n;
  godRayMats.forEach((m) => { m.userData.baseOp = m.userData.baseOp ?? m.opacity; m.opacity = m.userData.baseOp * n; });
});
bindRange("s-portal", "v-portal", (n) => { vfx.portalGlow = n; });
bindRange("s-stars", "v-stars", (n) => { vfx.starDensity = n; starMat.opacity = 0.95 * n; starMat.size = 0.28 * (0.7 + n * 0.3); });

for (let i = 0; i < 5; i++) {
  const cEl = document.getElementById("c-" + i);
  const iEl = document.getElementById("i-" + i);
  const vEl = document.getElementById("vi-" + i);
  if (cEl) {
    cEl.addEventListener("input", () => {
      SPELLS[i].color = cEl.value;
      SPELLS[i].hex = parseInt(cEl.value.slice(1), 16);
      syncUI();
    });
  }
  if (iEl) {
    iEl.addEventListener("input", () => {
      vfx.spellIntensity[i] = parseFloat(iEl.value);
      if (vEl) vEl.textContent = parseFloat(iEl.value).toFixed(2);
    });
  }
}

/* ------------------------------------------------------------------ */
/* HUD                                                                 */
/* ------------------------------------------------------------------ */
function iconSVG(id) {
  if (id === 0) return `<svg class="icon" viewBox="0 0 32 32" fill="none"><path d="M16 4c2 6-2 8-2 13a6 6 0 0012 0c0-7-6-10-6-13 4 3 8 8 8 14a10 10 0 11-20 0c0-6 5-11 8-14z" fill="#ff6a1a"/></svg>`;
  if (id === 1) return `<svg class="icon" viewBox="0 0 32 32" fill="none"><path d="M16 3l5 10 8 3-8 3-5 10-5-10-8-3 8-3z" fill="#7ecbff"/></svg>`;
  if (id === 2) return `<svg class="icon" viewBox="0 0 32 32" fill="none"><circle cx="18" cy="12" r="6" fill="#ff3b2e"/><path d="M8 26l8-10 3 2z" fill="#ff8844"/></svg>`;
  if (id === 3) return `<svg class="icon" viewBox="0 0 32 32" fill="none"><circle cx="16" cy="16" r="5" fill="#ffe28a"/><path d="M16 3v5M16 24v5M3 16h5M24 16h5M6 6l3.5 3.5M22.5 22.5L26 26M26 6l-3.5 3.5M6 26l3.5-3.5" stroke="#ffe28a" stroke-width="2"/></svg>`;
  return `<svg class="icon" viewBox="0 0 32 32" fill="none"><rect x="13" y="4" width="6" height="22" rx="2" fill="#fff4c2"/><ellipse cx="16" cy="26" rx="8" ry="3" fill="#ffe28a" opacity=".7"/></svg>`;
}

const listEl = document.getElementById("spell-list");
const barEl = document.getElementById("hotbar");
SPELLS.forEach((s) => {
  const row = document.createElement("div");
  row.className = "spell-row";
  row.dataset.id = String(s.id);
  row.innerHTML = `<span class="key">${s.id + 1}</span><span class="dot" style="background:${s.color};color:${s.color}"></span><span>${s.name}</span>`;
  listEl.appendChild(row);
  const slot = document.createElement("div");
  slot.className = "slot";
  slot.dataset.id = String(s.id);
  slot.innerHTML = `${iconSVG(s.id)}<div class="cd"></div><div class="hint">${s.id + 1}</div>`;
  slot.addEventListener("pointerup", (e) => {
    e.stopPropagation();
    selectSpell(s.id);
    if (!MOBILE) tryCast();
  });
  barEl.appendChild(slot);
});

function syncUI() {
  document.querySelectorAll(".spell-row").forEach((el) => {
    el.classList.toggle("active", Number(el.dataset.id) === state.selected);
    const id = Number(el.dataset.id);
    const dot = el.querySelector(".dot");
    if (dot) { dot.style.background = SPELLS[id].color; dot.style.color = SPELLS[id].color; }
  });
  document.querySelectorAll(".slot").forEach((el) => {
    el.classList.toggle("selected", Number(el.dataset.id) === state.selected);
    el.style.setProperty("--glow", SPELLS[Number(el.dataset.id)].color);
  });
}
function syncCD() {
  document.querySelectorAll(".slot").forEach((el) => {
    const id = Number(el.dataset.id);
    const f = SPELLS[id].cd <= 0 ? 0 : state.cds[id] / SPELLS[id].cd;
    el.querySelector(".cd").style.transform = `scaleY(${f})`;
  });
}
syncUI();

/* ------------------------------------------------------------------ */
/* Loop                                                                */
/* ------------------------------------------------------------------ */
const camTarget = new THREE.Vector3();
const camPos = new THREE.Vector3();
const clock = new THREE.Clock();
const raycaster = new THREE.Raycaster();
const ndc = new THREE.Vector2(0, 0.02);

function updateAim() {
  raycaster.setFromCamera(ndc, camera);
  const hit = new THREE.Vector3();
  if (raycaster.ray.intersectPlane(GROUND, hit)) {
    const d = hit.clone().sub(player.position);
    d.y = 0;
    const len = d.length();
    if (len > 9.5) d.setLength(9.5);
    else if (len < 3.2) d.setLength(3.2);
    state.aim.copy(player.position).add(d);
    state.aim.y = 0.08;
  } else {
    state.aim.copy(player.position).add(playerFacing.clone().multiplyScalar(6.5));
    state.aim.y = 0.08;
  }
  aimReticle.position.x = state.aim.x;
  aimReticle.position.z = state.aim.z;
  aimReticle.rotation.y = state.time * 1.4;
  const hex = SPELLS[state.selected].hex;
  aimRing.material.color.setHex(hex);
  aimDot.material.color.setHex(hex);
}

function tintCaster(col) {
  const u = player.userData || {};
  if (u.orb && u.orb.material) {
    u.orb.material.color.copy(col);
    if (u.orb.material.emissive) u.orb.material.emissive.copy(col);
  }
  if (u.palmGlow && u.palmGlow.material) u.palmGlow.material.color.copy(col);
}

function updatePlayer(dt) {
  const camDir = new THREE.Vector3(Math.sin(state.yaw), 0, Math.cos(state.yaw));
  const camRight = new THREE.Vector3(camDir.z, 0, -camDir.x);
  let ix = 0, iz = 0;
  if (state.keys.KeyW) iz -= 1;
  if (state.keys.KeyS) iz += 1;
  if (state.keys.KeyA) ix -= 1;
  if (state.keys.KeyD) ix += 1;
  if (state.joyX || state.joyY) { ix += state.joyX; iz += state.joyY; }
  const moving = (ix !== 0 || iz !== 0) && state.started;
  const wish = new THREE.Vector3();
  if (moving) {
    wish.addScaledVector(camDir, iz).addScaledVector(camRight, ix);
    if (wish.lengthSq() > 0) wish.normalize();
    playerFacing.lerp(wish, 1 - Math.pow(0.001, dt));
    if (playerFacing.lengthSq() > 0) {
      player.rotation.y = Math.atan2(playerFacing.x, playerFacing.z);
    }
  }
  const speed = 5.05;
  playerVel.x = wish.x * speed;
  playerVel.z = wish.z * speed;
  player.position.x += playerVel.x * dt;
  player.position.z += playerVel.z * dt;
  player.position.x = THREE.MathUtils.clamp(player.position.x, -36, 36);
  player.position.z = THREE.MathUtils.clamp(player.position.z, -34, 28);

  if (!onGround) {
    jumpV -= 22 * dt;
    jumpY += jumpV * dt;
    if (jumpY <= 0) { jumpY = 0; jumpV = 0; onGround = true; }
  }
  player.position.y = jumpY;

  const u = player.userData || {};
  if (u.mixer) {
    const target = moving ? 1 : 0;
    u.walkW = THREE.MathUtils.damp(u.walkW || 0, target, 8, dt);
    if (u.walk) {
      u.walk.setEffectiveWeight(u.walkW);
      if (u.idle) u.idle.setEffectiveWeight(1 - u.walkW);
    } else if (u.idle) {
      u.idle.setEffectiveWeight(moving ? 0.15 : 1);
      if (u.sambaIdle) u.idle.timeScale = moving ? 1.05 : 0.42;
    }
    u.mixer.update(dt);
    if (u.useProcWalk && moving) {
      walkPhase += dt * 8.8;
      const k = Math.sin(walkPhase);
      if (u.lArm) u.lArm.rotateX(0.7 * k);
      if (u.rArm) u.rArm.rotateX(-0.55 * k);
      if (u.lUpLeg) u.lUpLeg.rotateX(-0.85 * k);
      if (u.rUpLeg) u.rUpLeg.rotateX(0.85 * k);
      if (u.modelHold) u.modelHold.position.y = (u.modelBaseY || 0) + Math.abs(k) * 0.022;
    } else if (u.modelHold) {
      u.modelHold.position.y = u.modelBaseY || 0;
    }
    if (castTimer > 0) {
      const k = Math.sin(Math.min(1, (0.32 - castTimer) / 0.32) * Math.PI);
      if (u.rArm) u.rArm.rotateZ(-1.05 * k);
      if (u.rFore) u.rFore.rotateX(-0.55 * k);
    }
  } else {
    walkPhase += dt * (moving ? 9.2 : 2.2);
    const swing = moving ? 0.7 : 0.08;
    const bob = moving ? 0.04 : 0.015;
    if (u.lArm) u.lArm.rotation.x = Math.sin(walkPhase) * swing;
    if (u.rArm) u.rArm.rotation.x = Math.sin(walkPhase + Math.PI) * swing * 0.45;
    if (u.lLeg) u.lLeg.rotation.x = Math.sin(walkPhase + Math.PI) * swing * 0.9;
    if (u.rLeg) u.rLeg.rotation.x = Math.sin(walkPhase) * swing * 0.9;
    if (u.hips) u.hips.position.y = 0.94 + Math.abs(Math.sin(walkPhase)) * bob + Math.sin(state.time * 2.1) * 0.012;
    if (u.torso) u.torso.rotation.x = Math.sin(state.time * 2.1) * 0.02;
    if (castTimer > 0 && u.rArm) u.rArm.rotation.x = -1.15;
  }
  if (castTimer > 0) {
    castTimer -= dt;
    if (u.orb && u.orb.material) u.orb.material.opacity = 0.85;
  } else if (u.orb && u.orb.material) {
    u.orb.material.opacity = 0.32 + Math.sin(state.time * 3) * 0.08;
  }

  if (u.hand && u.palmGlow) {
    u.hand.getWorldPosition(tmpV);
    player.worldToLocal(tmpV);
    u.palmGlow.position.copy(tmpV);
  }

  tintCaster(spellColor(state.selected));

  playerRunes.position.x = player.position.x;
  playerRunes.position.z = player.position.z;
  playerRunes.rotation.y = state.time * 0.35;
  if (playerRunes.children[1]) playerRunes.children[1].rotation.z = -state.time * 0.22;
  if (playerRunes.children[2]) playerRunes.children[2].rotation.z = state.time * 0.18;
  contactShadow.position.x = player.position.x;
  contactShadow.position.z = player.position.z;
  contactShadow.material.opacity = onGround ? 0.7 : 0.28;
}

function updateCamera(dt) {
  const back = 13.5;
  const height = 6.2;
  const lookH = 0.95;
  const ox = Math.sin(state.yaw) * Math.cos(state.pitch);
  const oz = Math.cos(state.yaw) * Math.cos(state.pitch);
  const oy = Math.sin(state.pitch);
  camPos.set(
    player.position.x + ox * back,
    player.position.y + height - oy * 7.2,
    player.position.z + oz * back
  );
  camTarget.set(player.position.x, player.position.y + lookH, player.position.z);
  camera.position.lerp(camPos, 1 - Math.pow(0.0008, dt));
  if (state.shake > 0) {
    camera.position.x += (Math.random() - 0.5) * state.shake;
    camera.position.y += (Math.random() - 0.5) * state.shake * 0.6;
    state.shake = Math.max(0, state.shake - dt * 1.8);
  }
  camera.lookAt(camTarget);
}

function updateProjectiles(dt) {
  for (let i = projectiles.length - 1; i >= 0; i--) {
    const p = projectiles[i];
    p.life -= dt;
    p.mesh.position.addScaledVector(p.vel, dt);
    p.mesh.rotation.x += dt * 8;
    p.mesh.rotation.y += dt * 6;
    p.trail += dt;
    if (p.ribbon) p.ribbon.push(p.mesh.position);
    const c = p.col || spellColor(p.kind);
    if (p.trail > 0.012) {
      p.trail = 0;
      fx.spawn(p.mesh.position.x, p.mesh.position.y, p.mesh.position.z,
        (Math.random() - 0.5) * 0.8, (Math.random() - 0.5) * 0.8, (Math.random() - 0.5) * 0.8,
        c.r, c.g, c.b, 0.3, p.kind === 0 ? 0.28 : 0.2, 0.4);
    }
    let hit = p.mesh.position.y <= 0.12 || p.life <= 0;
    if (!hit) {
      for (const t of targets) {
        if (!t.alive) continue;
        t.mesh.getWorldPosition(tmpV2);
        if (tmpV2.distanceTo(p.mesh.position) < 0.85) { hit = true; break; }
      }
    }
    if (hit) {
      const pos = p.mesh.position.clone();
      pos.y = Math.max(pos.y, 0.15);
      if (p.kind === 0) explodeFire(pos); else explodeIce(pos);
      if (p.ribbon) p.ribbon.dispose();
      scene.remove(p.mesh);
      p.mesh.geometry.dispose();
      if (p.mesh.material.dispose) p.mesh.material.dispose();
      projectiles.splice(i, 1);
    }
  }
}

function updateTargets(dt) {
  for (const t of targets) {
    if (!t.alive) {
      t.respawn -= dt;
      if (t.respawn <= 0) {
        t.alive = true; t.hp = 1; t.group.visible = true;
        t.group.position.copy(t.home);
        t.group.scale.setScalar(0.2);
        addTimed(t.group, 0.35, (o, k) => o.scale.setScalar(0.2 + 0.8 * k), true);
      }
      continue;
    }
    t.group.rotation.y += dt * (t.kind === "crystal" ? 0.6 : 1.1);
    t.mesh.position.y = t.baseY + Math.sin(state.time * 2 + t.home.x) * 0.12;
    if (t.halo) t.halo.position.y = t.mesh.position.y;
    if (t.hitFlash > 0) {
      t.hitFlash -= dt;
      t.mesh.material.emissiveIntensity = 4.8;
    } else {
      t.mesh.material.emissiveIntensity = 1.4 + Math.sin(state.time * 3 + t.home.z) * 0.28;
    }
  }
}

function updatePools(dt) {
  for (const s of shockPool) {
    if (!s.alive) continue;
    s.t += dt;
    const k = s.t / s.life;
    if (k >= 1) { s.alive = false; s.mesh.visible = false; continue; }
    s.mesh.scale.setScalar(0.2 + k * s.maxScale);
    s.mesh.material.opacity = 0.9 * (1 - k);
  }
  for (const L of lightPool) {
    if (!L.alive) continue;
    L.t += dt;
    const k = L.t / L.life;
    if (k >= 1) { L.alive = false; L.pl.visible = false; L.pl.intensity = 0; continue; }
    L.pl.intensity = L.i0 * (1 - k);
  }
  for (const f of flashMeshes) {
    if (!f.alive) continue;
    f.t += dt;
    const k = f.t / f.life;
    if (k >= 1) { f.alive = false; f.mesh.visible = false; continue; }
    f.mesh.scale.setScalar(THREE.MathUtils.lerp(f.s0, f.s1, k));
    f.mesh.material.opacity = 0.65 * (1 - k);
  }
  for (let i = extraFX.length - 1; i >= 0; i--) {
    const e = extraFX[i];
    e.t += dt;
    const k = Math.min(1, e.t / e.life);
    if (e.tick) e.tick(e.obj, k, dt);
    if (e.t >= e.life) {
      if (!e.retain && e.obj && e.obj.isObject3D) {
        scene.remove(e.obj);
        e.obj.traverse?.((o) => {
          if (o.geometry) o.geometry.dispose();
          if (o.material && o.material.dispose && !o.material.map) o.material.dispose();
        });
        if (e.obj.geometry) e.obj.geometry.dispose();
        if (e.obj.material && e.obj.material.dispose) e.obj.material.dispose();
      }
      extraFX.splice(i, 1);
    }
  }
}

function updateWorld(dt) {
  pRingA.rotation.z = state.time * 0.55;
  pRingB.rotation.z = -state.time * 0.8;
  pDisc.rotation.z = -state.time * 0.35;
  pDisc.material.opacity = (0.22 + Math.sin(state.time * 2.1) * 0.06) * vfx.portalGlow;
  pCore.scale.setScalar(1 + Math.sin(state.time * 2.4) * 0.08);
  portalLight.intensity = (7 + Math.sin(state.time * 2) * 1.8) * vfx.portalGlow;
  pSprite.material.opacity = 0.32 * vfx.portalGlow;
  arch.material.emissiveIntensity = 1.55 * vfx.portalGlow;
  if (Math.random() < (MOBILE ? 0.2 : 0.5) * vfx.portalGlow) {
    const a = Math.random() * Math.PI * 2;
    const r = 1.1 + Math.random() * 2.4;
    fx.spawn(
      portal.position.x + Math.cos(a) * r,
      2.4 + Math.random() * 4.2,
      portal.position.z + Math.sin(a) * r * 0.15,
      0, 1.1, 0, 0.7, 0.5, 1, 1.0, 0.18, -0.12, 0.28
    );
  }
  if (vfx.dust) {
    for (let i = 0; i < dustN; i++) {
      dustPos[i * 3] = dustBase[i * 3] + Math.sin(state.time * 0.35 + i) * 0.35;
      dustPos[i * 3 + 1] = dustBase[i * 3 + 1] + Math.sin(state.time * 0.55 + i * 0.7) * 0.45;
      dustPos[i * 3 + 2] = dustBase[i * 3 + 2] + Math.cos(state.time * 0.3 + i) * 0.35;
    }
    dustGeo.attributes.position.needsUpdate = true;
  }
  for (const w of wisps) {
    w.spr.position.x = w.x + Math.sin(state.time * 0.45 + w.phase) * w.amp;
    w.spr.position.y = w.y + Math.sin(state.time * 0.7 + w.phase * 1.3) * (w.amp * 0.7);
    w.spr.position.z = w.z + Math.cos(state.time * 0.38 + w.phase) * w.amp;
    w.spr.material.opacity = 0.28 + Math.sin(state.time * 1.4 + w.phase) * 0.14;
  }
  if (typeof pRingC !== "undefined") pRingC.rotation.z = state.time * 0.18;
  stars.rotation.y = state.time * 0.004;
  if (state.flash > 0) {
    state.flash = Math.max(0, state.flash - dt * 2.4);
    const el = document.getElementById("flash");
    if (el) el.style.opacity = String(state.flash * 0.7);
  }
  if (state.exposureKick > 0) state.exposureKick = Math.max(0, state.exposureKick - dt * 1.1);
  renderer.toneMappingExposure = vfx.exposure + state.exposureKick;
  vignettePass.uniforms.flash.value = state.flash;
  vignettePass.uniforms.flashColor.value.copy(state.flashColor);
}

function tick() {
  const dt = Math.min(clock.getDelta(), MAX_DT);
  state.time += dt;
  for (let i = 0; i < 5; i++) state.cds[i] = Math.max(0, state.cds[i] - dt);

  if (player) {
    updatePlayer(dt);
    updateCamera(dt);
    updateAim();
  }
  updateProjectiles(dt);
  updateTargets(dt);
  updatePools(dt);
  updateWorld(dt);
  fx.update(dt);
  syncCD();
  composer.render();
  requestAnimationFrame(tick);
}

function fitViewport() {
  const vv = window.visualViewport;
  const w = Math.max(1, Math.round(vv ? vv.width : window.innerWidth));
  const h = Math.max(1, Math.round(vv ? vv.height : window.innerHeight));
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  renderer.setSize(w, h, false);
  renderer.domElement.style.width = w + "px";
  renderer.domElement.style.height = h + "px";
  host.style.width = w + "px";
  host.style.height = h + "px";
  if (vv) {
    host.style.left = vv.offsetLeft + "px";
    host.style.top = vv.offsetTop + "px";
  }
  composer.setSize(w, h);
  bloomPass.setSize(w, h);
}
window.addEventListener("resize", fitViewport);
if (window.visualViewport) {
  window.visualViewport.addEventListener("resize", fitViewport);
  window.visualViewport.addEventListener("scroll", fitViewport);
}
fitViewport();
requestAnimationFrame(tick);
