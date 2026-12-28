// Dev-only obstacle editor (`?webgl&etapp=<part>&hinder`, main.ts): fly over a stage part and click where a rock, a
// stump or a silage bale should stop a driver cutting a corner; a click on the map beside it moves the camera there. Enter writes them to src/physics/real/hazards.ts through the dev server
// (vite.config.ts), which reloads the page with them in the physics; the camera comes back where it was.
import * as THREE from 'three/webgpu';
import { t } from './i18n';
import { HAZARDS } from './physics/real/hazards';
import { CORRIDOR_WALL, hazardSize, type Hazard, type Stage } from './physics/stage';
import { STAGES } from './physics/stages';
import { HAZARD_LOOK, hazardMatrix } from './render/landmarks';

interface HazardEditor {
  /** Moves the camera by the held keys; called instead of the driving camera. */
  update(dt: number): void;
}

/** Flying speed (m/s); Shift is four times faster. */
const SPEED = 12;
/** The map's width on screen (CSS px), at most this or 30 % of the window. */
const MAP_W = 320;
const KINDS = ['rock', 'stump', 'bale'] as const;
/** On the map: grey rocks, brown stumps, white bales. */
const DOT = ['#7d7a74', '#8a5a2b', '#ffffff'];

export function hazardEditor(stage: Stage, scene: THREE.Scene, camera: THREE.PerspectiveCamera, canvas: HTMLElement, at: number): HazardEditor {
  // A reversed stage lies in its part's coordinates, so it edits the part's obstacles; a whole stage can't be edited.
  const part = stage.def.name.replace(/ baklänges$/, '');
  const editable = STAGES.some((d) => d.name === part);
  const list: Hazard[] = (HAZARDS[part] ?? []).map(([x, z, k]) => [x, z, k]);
  let kind = 0;
  let dirty = false;
  let note = '';

  // The stage's own rocks and stumps are hidden; these are drawn from the list as it is edited.
  scene.traverse((o) => {
    if (o.userData.hazard) o.visible = false;
  });
  const shown = new THREE.Group();
  scene.add(shown);
  const mats = KINDS.map((k) => new THREE.MeshToonMaterial({ color: HAZARD_LOOK[k][1] }));
  const panel = document.createElement('div');
  panel.style.cssText = 'position:fixed;left:12px;top:12px;z-index:1000;background:#fffe;color:#222;padding:8px 12px;border-radius:8px;font:14px/1.5 system-ui,sans-serif;max-width:30em';
  document.body.append(panel);
  const name = (k: number) => [t('sten', 'rock'), t('stubbe', 'stump'), t('höbal', 'bale')][k]!;
  const draw = () => {
    shown.clear();
    for (const h of list) {
      const k = KINDS[h[2]]!;
      const { r, top, yaw } = hazardSize(h);
      const mesh = new THREE.Mesh(HAZARD_LOOK[k][0], mats[h[2]]);
      mesh.applyMatrix4(hazardMatrix(k, h[0], stage.heightAt(h[0], h[1]), h[1], r, top, yaw));
      mesh.castShadow = true;
      shown.add(mesh);
    }
    panel.innerHTML = editable
      ? `<b>${t('Hinder', 'Obstacles')}: ${part}</b> · ${list.length}${dirty ? ` · <b>${t('osparat', 'unsaved')}</b>` : ''}<br>` +
        t('Dra: titta · WASD: flyg · E/Q: upp/ner · Shift: fort', 'Drag: look · WASD: fly · E/Q: up/down · Shift: fast') +
        '<br>' +
        t(`Klick: lägg ut en <b>${name(kind)}</b> · högerklick: ta bort · T: sten/stubbe/höbal`, `Click: place a <b>${name(kind)}</b> · right click: remove · T: rock/stump/bale`) +
        '<br>' +
        t('Klick på kartan: flyg dit', 'Click on the map: fly there') +
        '<br>' +
        t('Enter: spara (laddar om sidan)', 'Enter: save (reloads the page)') +
        (note ? `<br>${note}` : '')
      : t(`Hinder ritas på delsträckorna, inte på hela sträckan ${part}.`, `Obstacles are drawn on the stage parts, not on the whole stage ${part}.`);
  };
  draw();

  // The camera: where it was before the last save, else above and behind the car looking along the road.
  const key = `hinder:${stage.def.name}`;
  const pose = stage.poseAt(at);
  const saved = (() => {
    try {
      return JSON.parse(sessionStorage.getItem(key) ?? 'null') as { x: number; y: number; z: number; yaw: number; pitch: number } | null;
    } catch {
      return null;
    }
  })();
  const pos = new THREE.Vector3();
  let yaw = 0;
  let pitch = -0.45;
  /** Above and behind a point on or beside the road, looking along the road there. */
  const flyTo = (x: number, z: number) => {
    const heading = stage.poseAt(stage.project(x, z).s).heading;
    pos.set(x - Math.sin(heading) * 15, stage.heightAt(x, z) + 12, z - Math.cos(heading) * 15);
    yaw = heading;
    pitch = -0.45;
  };
  if (saved) {
    pos.set(saved.x, saved.y, saved.z);
    ({ yaw, pitch } = saved);
  } else flyTo(pose.x, pose.z);

  // The map: the road from above as in the stage menu (x to the left, z up), every obstacle, and where the camera is.
  const map = document.createElement('canvas');
  const dpr = devicePixelRatio || 1;
  map.style.cssText = `position:fixed;right:0;top:0;height:100vh;z-index:1000;background:#e8e4d8e6;cursor:crosshair`;
  document.body.append(map);
  const ctx = map.getContext('2d')!;
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (let i = 0; i < stage.xs.length; i++) {
    minX = Math.min(minX, stage.xs[i]!);
    maxX = Math.max(maxX, stage.xs[i]!);
    minZ = Math.min(minZ, stage.zs[i]!);
    maxZ = Math.max(maxZ, stage.zs[i]!);
  }
  let w = MAP_W;
  let scale = 1;
  let ox = 0;
  let oz = 0;
  const toMap = (x: number, z: number): [number, number] => [(ox - x) * scale, (oz - z) * scale];
  const fit = () => {
    w = Math.min(MAP_W, Math.round(innerWidth * 0.3));
    map.style.width = `${w}px`;
    map.width = w * dpr;
    map.height = innerHeight * dpr;
    const pad = 20;
    scale = Math.min((w - 2 * pad) / (maxX - minX || 1), (innerHeight - 2 * pad) / (maxZ - minZ || 1));
    // Centred: map x = (ox - x) * scale, so ox is the x shown at the left edge.
    ox = (maxX + minX) / 2 + w / 2 / scale;
    oz = (maxZ + minZ) / 2 + innerHeight / 2 / scale;
  };
  fit();
  addEventListener('resize', fit);
  const drawMap = () => {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, innerHeight);
    ctx.lineJoin = 'round';
    ctx.strokeStyle = '#8a7a5c';
    ctx.lineWidth = 3;
    ctx.beginPath();
    for (let i = 0; i < stage.xs.length; i += 4) ctx[i ? 'lineTo' : 'moveTo'](...toMap(stage.xs[i]!, stage.zs[i]!));
    ctx.stroke();
    // A tick and the distance every 500 m, so the HUD's distances can be found.
    ctx.fillStyle = '#333';
    ctx.font = '11px system-ui, sans-serif';
    for (let s = 500; s < stage.xs.length; s += 500) {
      const [mx, my] = toMap(stage.xs[s]!, stage.zs[s]!);
      ctx.fillRect(mx - 2, my - 2, 4, 4);
      ctx.fillText(`${s}`, mx + 5, my + 4);
    }
    for (const [x, z, k] of list) {
      const [mx, my] = toMap(x, z);
      ctx.fillStyle = DOT[k]!;
      ctx.strokeStyle = '#000';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(mx, my, 3, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
    // The camera: a red wedge pointing where it looks.
    const [cx, cy] = toMap(pos.x, pos.z);
    const [fx, fy] = toMap(pos.x + Math.sin(yaw), pos.z + Math.cos(yaw));
    const a = Math.atan2(fy - cy, fx - cx);
    ctx.fillStyle = '#d32f2f';
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * 12, cy + Math.sin(a) * 12);
    ctx.lineTo(cx + Math.cos(a + 2.5) * 7, cy + Math.sin(a + 2.5) * 7);
    ctx.lineTo(cx + Math.cos(a - 2.5) * 7, cy + Math.sin(a - 2.5) * 7);
    ctx.fill();
  };
  map.addEventListener('click', (e) => {
    const r = map.getBoundingClientRect();
    // To the road nearest the click: the obstacles go beside it.
    const p = stage.poseAt(stage.project(ox - (e.clientX - r.left) / scale, oz - (e.clientY - r.top) / scale).s);
    flyTo(p.x, p.z);
  });

  const held = new Set<string>();
  addEventListener('keydown', (e) => {
    held.add(e.code);
    if (!editable) return;
    if (e.code === 'KeyT') {
      kind = (kind + 1) % KINDS.length;
      draw();
    } else if (e.code === 'Enter') void save();
  });
  addEventListener('keyup', (e) => held.delete(e.code));
  addEventListener('blur', () => held.clear());
  addEventListener('beforeunload', (e) => {
    if (dirty) e.preventDefault();
  });

  const save = async () => {
    try {
      sessionStorage.setItem(key, JSON.stringify({ x: pos.x, y: pos.y, z: pos.z, yaw, pitch }));
    } catch {
      // Without storage the camera starts over after the reload.
    }
    const res = await fetch('/__hazards', { method: 'POST', body: JSON.stringify({ ...HAZARDS, [part]: list }) });
    if (!res.ok) {
      note = t(`Kunde inte spara (${res.status}).`, `Could not save (${res.status}).`);
      draw();
      return;
    }
    dirty = false;
    location.reload();
  };

  /** Where the line from the camera through the pointer meets the ground, or null within 400 m. */
  const ray = new THREE.Raycaster();
  const ground = (e: PointerEvent): THREE.Vector3 | null => {
    const r = canvas.getBoundingClientRect();
    ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, 1 - ((e.clientY - r.top) / r.height) * 2), camera);
    const p = ray.ray.origin.clone();
    const step = ray.ray.direction.clone().multiplyScalar(0.5);
    for (let i = 0; i < 800; i++) {
      p.add(step);
      if (p.y > stage.heightAt(p.x, p.z)) continue;
      // Halve back to the ground, to within a few centimetres.
      for (let k = 0; k < 6; k++) p.addScaledVector(step, p.y > stage.heightAt(p.x, p.z) ? 1 / 2 ** (k + 1) : -1 / 2 ** (k + 1));
      return p;
    }
    return null;
  };

  const click = (e: PointerEvent) => {
    const p = ground(e);
    if (!p) return;
    if (e.button === 2 || e.altKey) {
      let near = -1;
      list.forEach((h, i) => {
        if (Math.hypot(h[0] - p.x, h[1] - p.z) < 3 && (near < 0 || Math.hypot(h[0] - p.x, h[1] - p.z) < Math.hypot(list[near]![0] - p.x, list[near]![1] - p.z))) near = i;
      });
      if (near < 0) return;
      note = t(`Tog bort en ${name(list[near]![2])}.`, `Removed a ${name(list[near]![2])}.`);
      list.splice(near, 1);
      dirty = true;
    } else {
      const h: Hazard = [Math.round(p.x * 10) / 10, Math.round(p.z * 10) / 10, kind];
      const { r } = hazardSize(h);
      const road = stage.roadAt(p.x, p.z);
      const edge = road.d - road.width / 2 - r;
      if (edge < 0.3) note = t('Inte på vägen.', 'Not on the road.');
      else if (stage.project(p.x, p.z).d > CORRIDOR_WALL - 2) note = t('För långt från vägen: bilen kommer inte dit.', "Too far from the road: the car can't get there.");
      else {
        list.push(h);
        dirty = true;
        note = t(`${name(kind)} ${edge.toFixed(1)} m från vägkanten.`, `${name(kind)} ${edge.toFixed(1)} m off the road.`);
      }
    }
    draw();
  };

  let down: { x: number; y: number; yaw: number; pitch: number } | null = null;
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  canvas.addEventListener('pointerdown', (e) => (down = { x: e.clientX, y: e.clientY, yaw, pitch }));
  canvas.addEventListener('pointermove', (e) => {
    if (!down || !e.buttons) return;
    yaw = down.yaw - (e.clientX - down.x) * 0.004;
    pitch = Math.max(-1.5, Math.min(1.5, down.pitch - (e.clientY - down.y) * 0.004));
  });
  canvas.addEventListener('pointerup', (e) => {
    // A drag turns the camera; only a click without moving places or removes.
    if (down && editable && Math.hypot(e.clientX - down.x, e.clientY - down.y) < 4) click(e);
    down = null;
  });

  const look = new THREE.Vector3();
  return {
    update(dt) {
      const v = SPEED * (held.has('ShiftLeft') || held.has('ShiftRight') ? 4 : 1) * dt;
      const ax = (held.has('KeyW') ? 1 : 0) - (held.has('KeyS') ? 1 : 0);
      // Left of the view: heading 0 looks along +Z, and left is +X there.
      const side = (held.has('KeyA') ? 1 : 0) - (held.has('KeyD') ? 1 : 0);
      pos.x += (Math.sin(yaw) * ax + Math.cos(yaw) * side) * v;
      pos.z += (Math.cos(yaw) * ax - Math.sin(yaw) * side) * v;
      pos.y += ((held.has('KeyE') ? 1 : 0) - (held.has('KeyQ') ? 1 : 0)) * v;
      pos.y = Math.max(pos.y, stage.heightAt(pos.x, pos.z) + 1);
      camera.position.copy(pos);
      camera.up.set(0, 1, 0);
      camera.lookAt(look.set(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch)).add(pos));
      camera.fov = 60;
      camera.updateProjectionMatrix();
      drawMap();
    },
  };
}
