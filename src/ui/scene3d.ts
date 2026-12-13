// 3D "translucent acrylic" render of the assembled suncatcher, with orbit controls.
// Loaded lazily (three.js is large) by AcrylicView in Views.tsx.
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import type { Design } from '../pipeline';
import type { Project } from '../model';
import type { Pt, Shape } from '../geom/types';

export interface SceneOpts {
  autoRotate: boolean;
  explode: number; // 0 = assembled, 1 = layers pulled apart
}

export interface AcrylicScene {
  setDesign(d: Design, p: Project): void;
  setOpts(o: Partial<SceneOpts>): void;
  resetView(): void;
  dispose(): void;
}

// Body coords are mm with y down; three is y up. Map (x, y) -> (x, -y).
function ring(r: Pt[], path: THREE.Path) {
  r.forEach((q, i) => (i ? path.lineTo(q.x, -q.y) : path.moveTo(q.x, -q.y)));
  path.closePath();
}
function toShapes(ss: Shape[]): THREE.Shape[] {
  return ss
    .filter((s) => s.outer.length > 2)
    .map((s) => {
      const sh = new THREE.Shape();
      ring(s.outer, sh);
      for (const h of s.holes) {
        if (h.length < 3) continue;
        const hp = new THREE.Path();
        ring(h, hp);
        sh.holes.push(hp);
      }
      return sh;
    });
}

/** A slab of acrylic: shape extruded through [z0, z0 + t], with a small bevel so the edges catch light. */
function slab(ss: Shape[], t: number, bevel: number): THREE.ExtrudeGeometry {
  const b = Math.min(bevel, t / 4);
  return new THREE.ExtrudeGeometry(toShapes(ss), {
    depth: t - 2 * b,
    bevelEnabled: b > 0,
    bevelThickness: b,
    bevelSize: b,
    bevelOffset: -b,
    bevelSegments: 2,
    curveSegments: 4,
  });
}

function skyTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const g = c.getContext('2d')!;
  const grad = g.createRadialGradient(150, 100, 10, 200, 160, 520);
  grad.addColorStop(0, '#fffbe6');
  grad.addColorStop(0.45, '#cfe6f7');
  grad.addColorStop(1, '#6f9cbf');
  g.fillStyle = grad;
  g.fillRect(0, 0, 512, 512);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createScene(host: HTMLElement, init: SceneOpts): AcrylicScene {
  const opts = { ...init };
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  host.appendChild(renderer.domElement);
  renderer.domElement.style.display = 'block';
  renderer.domElement.style.touchAction = 'none';

  const scene = new THREE.Scene();
  scene.background = skyTexture();
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envRT = pmrem.fromScene(new RoomEnvironment(), 0.04);
  scene.environment = envRT.texture;

  // sunlight from behind-upper-left, as in a window, plus a soft fill from the front
  const sun = new THREE.DirectionalLight('#fff6de', 2.2);
  sun.position.set(-1, 1.4, -2);
  scene.add(sun);
  const fill = new THREE.DirectionalLight('#ffffff', 0.9);
  fill.position.set(0.6, 0.5, 2);
  scene.add(fill);
  scene.add(new THREE.HemisphereLight('#fffbe6', '#6f9cbf', 0.6));

  const camera = new THREE.PerspectiveCamera(30, 1, 1, 20000);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  controls.rotateSpeed = 0.5;
  controls.autoRotateSpeed = 1.2;
  controls.autoRotate = opts.autoRotate;

  const root = new THREE.Group();
  scene.add(root);
  // per-layer groups, so "explode" can pull them apart along z
  let layers: { group: THREE.Group; z: number; spread: number }[] = [];
  let span = 300;
  let fitted = false;

  const disposables: { dispose(): void }[] = [];
  const track = <T extends { dispose(): void }>(x: T) => (disposables.push(x), x);

  const clearMat = () =>
    track(
      new THREE.MeshPhysicalMaterial({
        color: '#eef7fb',
        metalness: 0,
        roughness: 0.04,
        transparent: true,
        opacity: 0.16,
        depthWrite: false,
        side: THREE.DoubleSide,
        clearcoat: 1,
        clearcoatRoughness: 0.03,
        envMapIntensity: 1.4,
        specularIntensity: 1,
        ior: 1.49,
      }),
    );
  // the cut edges of clear acrylic look pale cyan-green and much brighter than the faces
  const clearEdgeMat = () =>
    track(
      new THREE.MeshPhysicalMaterial({
        color: '#cfeee8',
        roughness: 0.25,
        transparent: true,
        opacity: 0.55,
        depthWrite: false,
        envMapIntensity: 1.2,
        emissive: '#bfe8e0',
        emissiveIntensity: 0.12,
      }),
    );

  const pieceMats = new Map<string, THREE.Material[]>();
  function pieceMat(hex: string): THREE.Material[] {
    let m = pieceMats.get(hex);
    if (m) return m;
    const col = new THREE.Color(hex);
    const face = track(
      new THREE.MeshPhysicalMaterial({
        color: col,
        metalness: 0,
        roughness: 0.08,
        transmission: 1,
        thickness: 3,
        ior: 1.49,
        attenuationColor: col,
        attenuationDistance: 1.5,
        clearcoat: 1,
        clearcoatRoughness: 0.05,
        envMapIntensity: 1.1,
        specularIntensity: 1,
        emissive: col,
        emissiveIntensity: 0.2,
      }),
    );
    // edges of tinted acrylic glow with concentrated colour
    const edge = track(
      new THREE.MeshPhysicalMaterial({
        color: col,
        roughness: 0.3,
        transmission: 0.4,
        thickness: 3,
        ior: 1.49,
        emissive: col,
        emissiveIntensity: 0.45,
        envMapIntensity: 0.8,
      }),
    );
    m = [face, edge];
    pieceMats.set(hex, m);
    return m;
  }

  function clearRoot() {
    for (const l of layers) root.remove(l.group);
    layers = [];
    for (const g of root.children.slice()) root.remove(g);
    for (const x of disposables.splice(0)) x.dispose();
    pieceMats.clear();
  }

  function setDesign(d: Design, p: Project) {
    clearRoot();
    const stock = (id: string) => p.materials.stock.find((s) => s.id === id);
    const th = (id: string) => stock(id)?.thickness ?? 3;
    const a = p.materials.assign;
    const t1 = th(a.L1);
    const t2 = th(a.L2);
    const t3 = th(a.L3);
    const bevel = 0.35;
    const part = (id: string) => d.partIndex[id]?.region ?? [];

    const clearSlab = (ss: Shape[], t: number, order: number) => {
      const geo = track(slab(ss, t, bevel));
      const mesh = new THREE.Mesh(geo, [clearMat(), clearEdgeMat()]);
      mesh.renderOrder = order;
      return mesh;
    };
    const layer = (z: number, spread: number) => {
      const g = new THREE.Group();
      g.position.z = z;
      root.add(g);
      layers.push({ group: g, z, spread });
      return g;
    };

    // back: L1 + 3c strips; middle: L2 + pieces + 3b strips; front: L3 cover; on top of it, the L4 border
    const back = layer(0, -1);
    back.add(clearSlab(part('L1'), t1, 1));
    for (const id of ['s3c-left', 's3c-right', 's3c-top']) back.add(clearSlab(part(id), t1, 1));

    const mid = layer(t1, 0);
    // the L2 frame and the gaps between letters glued into its pocket
    mid.add(clearSlab([...part('L2'), ...d.gaps.map((g) => g.shape)], t2, 2));
    for (const id of ['s3b-left', 's3b-right', 's3b-top']) mid.add(clearSlab(part(id), t2, 2));
    const pieceSlab = (pc: Design['pieces'][number], t: number) => {
      const st = stock(pc.color);
      const hex = !st || st.clear ? '#dfeaf0' : st.color;
      return new THREE.Mesh(track(slab([pc.shape], st?.thickness ?? t, bevel)), pieceMat(hex));
    };
    for (const pc of d.pieces) if (!pc.border) mid.add(pieceSlab(pc, t2));

    const front = layer(t1 + t2, 1);
    front.add(clearSlab(part('L3'), t3, 3));
    // engraving on the cover's back face, seen from the front (the text reads from the back); frosted white
    const W = d.W;
    const eng = (d.partIndex['L3']?.engrave ?? []).map((s) => ({
      outer: s.outer.map((q) => ({ x: W - q.x, y: q.y })),
      holes: s.holes.map((h) => h.map((q) => ({ x: W - q.x, y: q.y }))),
    }));
    if (eng.length) {
      const eg = track(new THREE.ShapeGeometry(toShapes(eng), 4));
      const em = track(new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.9, transparent: true, opacity: 0.55, depthWrite: false, side: THREE.DoubleSide }));
      const m = new THREE.Mesh(eg, em);
      m.position.z = 0.05;
      m.renderOrder = 4;
      front.add(m);
    }
    const band = d.pieces.filter((pc) => pc.border);
    const t4 = band.length ? th(band[0].color) : 0;
    if (band.length) {
      const l4 = layer(t1 + t2 + t3, 2);
      for (const pc of band) l4.add(pieceSlab(pc, t4));
    }

    // hanging cord from the two holes up to a point above the cover
    const c = d.frame.cover;
    const top = new THREE.Vector3(c.x + c.w / 2, -(c.y - c.h * 0.32), t1 + t2 / 2);
    const cordMat = track(new THREE.MeshStandardMaterial({ color: '#6b5b45', roughness: 0.8 }));
    for (const h of d.frame.holes) {
      const from = new THREE.Vector3(h.x, -h.y, t1 + t2 / 2);
      const dir = new THREE.Vector3().subVectors(top, from);
      const len = dir.length();
      const cg = track(new THREE.CylinderGeometry(0.6, 0.6, len, 8));
      const cm = new THREE.Mesh(cg, cordMat);
      cm.position.copy(from).addScaledVector(dir, 0.5);
      cm.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
      root.add(cm);
    }

    // centre the assembly on the origin so it orbits about its middle
    const tz = t1 + t2 + t3 + t4;
    root.position.set(-(c.x + c.w / 2), c.y + c.h / 2, -tz / 2);
    span = Math.max(c.w, c.h);
    applyExplode();
    if (!fitted) {
      resetView();
      fitted = true;
    }
  }

  function applyExplode() {
    const gap = opts.explode * span * 0.18;
    for (const l of layers) l.group.position.z = l.z + l.spread * gap;
  }

  function resetView() {
    const dist = span * 2.3;
    camera.position.set(dist * 0.32, dist * 0.12, dist * 0.94);
    controls.target.set(0, 0, 0);
    controls.update();
  }

  function resize() {
    const w = host.clientWidth || 1;
    const h = host.clientHeight || 1;
    renderer.setSize(w, h, false);
    renderer.domElement.style.width = w + 'px';
    renderer.domElement.style.height = h + 'px';
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }
  const ro = new ResizeObserver(resize);
  ro.observe(host);
  resize();

  let raf = 0;
  const loop = () => {
    raf = requestAnimationFrame(loop);
    controls.update();
    renderer.render(scene, camera);
  };
  loop();

  return {
    setDesign,
    setOpts(o) {
      Object.assign(opts, o);
      controls.autoRotate = opts.autoRotate;
      applyExplode();
    },
    resetView,
    dispose() {
      cancelAnimationFrame(raf);
      ro.disconnect();
      controls.dispose();
      clearRoot();
      envRT.dispose();
      pmrem.dispose();
      (scene.background as THREE.Texture).dispose();
      renderer.dispose();
      renderer.domElement.remove();
    },
  };
}
