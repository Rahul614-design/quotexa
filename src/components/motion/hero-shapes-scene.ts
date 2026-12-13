/**
 * The floating 3D shapes behind the landing page hero: rupee coins, glossy
 * blocks, rings and gems that drift, turn and lean towards the pointer.
 *
 * Plain three.js, no React: <HeroShapes /> imports this file only on
 * capable screens, after the page has loaded, so phones and slow
 * connections never download it. Rendering pauses whenever the hero is off
 * screen or the tab is hidden.
 */
import * as THREE from "three";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";

type Floater = {
  mesh: THREE.Object3D;
  base: THREE.Vector3;
  spin: THREE.Vector3;
  bob: number;
  speed: number;
  phase: number;
  scale: number;
  delay: number;
};

/** Face of a coin: gold disc with an embossed rupee sign. */
function coinFace() {
  const size = 256;
  const c = document.createElement("canvas");
  c.width = c.height = size;
  const g = c.getContext("2d")!;
  const grad = g.createRadialGradient(size * 0.4, size * 0.35, size * 0.05, size / 2, size / 2, size / 2);
  grad.addColorStop(0, "#ffe9a8");
  grad.addColorStop(0.6, "#f2c14e");
  grad.addColorStop(1, "#c8901c");
  g.fillStyle = grad;
  g.fillRect(0, 0, size, size);
  g.strokeStyle = "rgba(140, 92, 10, 0.55)";
  g.lineWidth = 10;
  g.beginPath();
  g.arc(size / 2, size / 2, size * 0.4, 0, Math.PI * 2);
  g.stroke();
  g.font = `700 ${size * 0.5}px system-ui, sans-serif`;
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillStyle = "rgba(255, 246, 214, 0.9)";
  g.fillText("₹", size / 2 + 3, size / 2 + 5);
  g.fillStyle = "#a86f0c";
  g.fillText("₹", size / 2, size / 2 + 2);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  // Cylinder caps map the canvas a quarter turn off; turn it upright.
  tex.center.set(0.5, 0.5);
  tex.rotation = Math.PI / 2;
  return tex;
}

export function mountHeroShapes(canvas: HTMLCanvasElement, onReady: () => void) {
  const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: "low-power" });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;

  const scene = new THREE.Scene();
  const pmrem = new THREE.PMREMGenerator(renderer);
  const room = new RoomEnvironment();
  const envMap = pmrem.fromScene(room, 0.04).texture;
  scene.environment = envMap;
  room.dispose();
  pmrem.dispose();

  const camera = new THREE.PerspectiveCamera(35, 1, 0.1, 100);
  camera.position.set(0, 0, 16);

  const key = new THREE.DirectionalLight(0xffffff, 1.4);
  key.position.set(4, 6, 8);
  scene.add(key, new THREE.HemisphereLight(0xdbe8fe, 0x0b1b3f, 0.6));

  const group = new THREE.Group();
  scene.add(group);

  // Shared geometry and materials.
  const faceTex = coinFace();
  const gold = new THREE.MeshStandardMaterial({ color: 0xe9b744, metalness: 1, roughness: 0.28 });
  const face = new THREE.MeshStandardMaterial({ map: faceTex, metalness: 0.85, roughness: 0.3 });
  const coinGeo = new THREE.CylinderGeometry(1, 1, 0.2, 64);
  const blockGeo = new RoundedBoxGeometry(1.4, 1.4, 1.4, 5, 0.28);
  const ringGeo = new THREE.TorusGeometry(0.9, 0.26, 32, 96);
  const gemGeo = new THREE.IcosahedronGeometry(0.9, 0);
  const pebbleGeo = new THREE.SphereGeometry(0.5, 32, 16);
  const blue = new THREE.MeshPhysicalMaterial({ color: 0x3b82f6, metalness: 0.1, roughness: 0.18, clearcoat: 1, clearcoatRoughness: 0.1 });
  const navy = new THREE.MeshPhysicalMaterial({ color: 0x1d3772, metalness: 0.3, roughness: 0.25, clearcoat: 1, clearcoatRoughness: 0.15 });
  const sky = new THREE.MeshPhysicalMaterial({ color: 0x7dd3fc, metalness: 0.05, roughness: 0.1, clearcoat: 1, flatShading: true });
  const indigo = new THREE.MeshPhysicalMaterial({ color: 0x6366f1, metalness: 0.2, roughness: 0.2, clearcoat: 1 });
  const white = new THREE.MeshPhysicalMaterial({ color: 0xf8fafc, metalness: 0, roughness: 0.3, clearcoat: 1 });
  const geometries = [coinGeo, blockGeo, ringGeo, gemGeo, pebbleGeo];
  const materials = [gold, face, blue, navy, sky, indigo, white];

  // [kind, x, y, z, scale] in a frame where the canvas spans x = -1..1, y = -1..1
  // (the hero's bottom edge is near y = -0.55 on a laptop screen).
  // Most shapes sit on the right, around the quotation card; a few small
  // ones drift at the far left edge so the headline stays clear.
  const layout: Array<[string, number, number, number, number]> = [
    ["coin", 0.74, 0.42, 1.2, 1.0],
    ["coin", 0.96, -0.3, -1, 0.8],
    ["coin", 0.12, -0.42, 0.4, 0.55],
    ["block", 0.92, 0.72, -2.2, 0.8],
    ["block", 0.4, -0.38, -3, 0.6],
    ["ring", 0.18, 0.6, -1.5, 0.75],
    ["ring", 0.9, -0.5, 0.8, 0.55],
    ["gem", 0.99, 0.12, 0.6, 0.7],
    ["gem", -0.95, 0.88, -2.5, 0.45],
    ["pebble", -0.94, -0.45, -1, 0.5],
    ["pebble", 0.55, 0.02, -5, 0.7],
    ["ring", -0.98, -0.1, -3.5, 0.4],
  ];
  const rnd = (i: number) => {
    const x = Math.sin(i * 12.9898) * 43758.5453;
    return x - Math.floor(x);
  };
  const floaters: Floater[] = layout.map(([kind, x, y, z, scale], i) => {
    let mesh: THREE.Mesh;
    if (kind === "coin") {
      mesh = new THREE.Mesh(coinGeo, [gold, face, face]);
      mesh.rotation.set(Math.PI / 2 - 0.4, 0, 0.3);
    } else if (kind === "block") mesh = new THREE.Mesh(blockGeo, i % 2 ? navy : blue);
    else if (kind === "ring") mesh = new THREE.Mesh(ringGeo, i % 2 ? indigo : blue);
    else if (kind === "gem") mesh = new THREE.Mesh(gemGeo, sky);
    else mesh = new THREE.Mesh(pebbleGeo, i % 2 ? white : indigo);
    mesh.scale.setScalar(0.0001);
    group.add(mesh);
    return {
      mesh,
      base: new THREE.Vector3(x, y, z),
      spin: new THREE.Vector3((rnd(i) - 0.5) * 0.5, (rnd(i + 7) - 0.3) * 0.7, (rnd(i + 3) - 0.5) * 0.3),
      bob: 0.18 + rnd(i + 11) * 0.22,
      speed: 0.5 + rnd(i + 5) * 0.5,
      phase: rnd(i + 2) * Math.PI * 2,
      scale,
      delay: 0.15 + i * 0.07,
    };
  });

  // Half the visible width and height at z = 0, updated on resize.
  let halfW = 1;
  let halfH = 1;
  const resize = () => {
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    halfH = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * camera.position.z;
    halfW = halfH * camera.aspect;
    renderOnce();
  };

  // Pointer and scroll, eased so the scene glides rather than jumps.
  const target = { x: 0, y: 0 };
  const lean = { x: 0, y: 0 };
  const onPointer = (e: PointerEvent) => {
    target.x = (e.clientX / window.innerWidth) * 2 - 1;
    target.y = (e.clientY / window.innerHeight) * 2 - 1;
  };
  window.addEventListener("pointermove", onPointer, { passive: true });

  const easeOutBack = (t: number) => {
    const c1 = 1.5;
    return 1 + (c1 + 1) * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
  };

  let elapsed = 0;
  let last = 0;
  let readySent = false;
  const frame = (now: number) => {
    const dt = last ? Math.min(0.05, (now - last) / 1000) : 0;
    last = now;
    elapsed += dt;
    lean.x += (target.x - lean.x) * Math.min(1, dt * 3);
    lean.y += (target.y - lean.y) * Math.min(1, dt * 3);
    group.rotation.y = lean.x * 0.12;
    group.rotation.x = lean.y * 0.08;
    const scroll = Math.min(window.scrollY, 900) / 900;
    for (const f of floaters) {
      const t = Math.min(1, Math.max(0, (elapsed - f.delay) / 1.1));
      const depth = 1 - f.base.z / camera.position.z;
      f.mesh.position.set(
        f.base.x * 0.92 * halfW * depth + lean.x * f.base.z * -0.08,
        f.base.y * halfH * depth + Math.sin(elapsed * f.speed + f.phase) * f.bob + scroll * (2 + f.base.z * 0.4),
        f.base.z,
      );
      f.mesh.scale.setScalar(Math.max(0.0001, f.scale * easeOutBack(t)));
      f.mesh.rotation.x += f.spin.x * dt;
      f.mesh.rotation.y += f.spin.y * dt;
      f.mesh.rotation.z += f.spin.z * dt;
    }
    renderer.render(scene, camera);
    if (!readySent) {
      readySent = true;
      onReady();
    }
  };
  const renderOnce = () => frame(last || performance.now());

  // Run only while visible.
  let onScreen = true;
  const sync = () => {
    const run = onScreen && document.visibilityState === "visible";
    if (!run) last = 0;
    renderer.setAnimationLoop(run ? frame : null);
  };
  const io = new IntersectionObserver(([entry]) => {
    onScreen = entry.isIntersecting;
    sync();
  });
  io.observe(canvas);
  document.addEventListener("visibilitychange", sync);
  const ro = new ResizeObserver(resize);
  ro.observe(canvas);
  resize();
  sync();

  return () => {
    renderer.setAnimationLoop(null);
    io.disconnect();
    ro.disconnect();
    document.removeEventListener("visibilitychange", sync);
    window.removeEventListener("pointermove", onPointer);
    for (const g of geometries) g.dispose();
    for (const m of materials) m.dispose();
    faceTex.dispose();
    envMap.dispose();
    renderer.dispose();
  };
}
