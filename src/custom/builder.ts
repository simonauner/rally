/**
 * The page for building an own stage (?bygg): click the start and the finish on the map, see the route the roads
 * give, name it and pick the season and light, and build it. Loaded only on that address, so Leaflet stays out of the
 * game's own bundle. Resolves with the built stage's id when the player chooses to drive it. Below, the stages the
 * account has built before, to drive again or share.
 */
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { decimal, locale, t } from '../i18n';
import { Busy, overpass } from '../mapData';
import type { Light } from '../physics/stage';
import { findRoute, frame, HIGHWAY_TYPES, placeName, type OsmElement, type OsmWay, type Route } from './build';
import { deleteStage, myStages, quota, ServerError } from './client';
import { makeStage } from './make';
import { MAX_LENGTH, MIN_LENGTH, STAGE_NAME, type Season } from './protocol';

/** Lucide's locate-fixed (lucide-static, ISC). */
const LOCATE_ICON =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="2" x2="5" y1="12" y2="12"/><line x1="19" x2="22" y1="12" y2="12"/><line x1="12" x2="12" y1="2" y2="5"/><line x1="12" x2="12" y1="19" y2="22"/><circle cx="12" cy="12" r="7"/><circle cx="12" cy="12" r="3"/></svg>';

/** Lucide's trash-2 (lucide-static, ISC). */
const TRASH_ICON =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6h18"/><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/><line x1="10" x2="10" y1="11" y2="17"/><line x1="14" x2="14" y1="11" y2="17"/></svg>';

const SEASONS: [Season, string][] = [
  ['summer', t('Sommar', 'Summer')],
  ['autumn', t('Höst', 'Autumn')],
  ['winter', t('Vinter', 'Winter')],
];
const LIGHTS: [Light, string][] = [
  ['day', t('Dag', 'Day')],
  ['dawn', t('Gryning', 'Dawn')],
  ['dusk', t('Skymning', 'Dusk')],
  ['night', t('Natt', 'Night')],
];

const km = (m: number) => `${decimal(Math.round(m / 100) / 10)} km`;

/** A name the server accepts from place names, or a plain one. */
function cleanName(s: string | undefined) {
  const name = (s ?? '').replace(/[^\p{L}\p{N} .,'’()&–-]/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 40).trim();
  return STAGE_NAME.test(name) ? name : '';
}

/** The roads and places in a box, fetched once per box that holds both points. */
interface Area {
  box: [number, number, number, number];
  ways: OsmWay[];
  places: OsmElement[];
}

/** `at` centres the map on [lat, lon] (?bygg=lat,lon); otherwise it shows Värmland. */
export function buildStagePage(at?: [number, number]): Promise<string> {
  const root = document.createElement('div');
  root.innerHTML = `<style>
    #own-map { position: fixed; inset: 0; z-index: 10; }
    #own-panel { position: fixed; z-index: 1000; right: 16px; top: 16px; width: min(380px, calc(100vw - 32px)); max-height: calc(100vh - 32px); overflow: auto; box-sizing: border-box; background: #fffe; border-radius: 12px; padding: 20px 24px; box-shadow: 0 8px 32px #0003; color: #1b1b1b; font-size: var(--fs-m); }
    #own-panel .head { display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px; }
    #own-panel h1 { margin: 0; font-size: var(--fs-l); }
    #own-panel button.locate { display: flex; align-items: center; justify-content: center; gap: 8px; margin-top: 12px; }
    #own-panel .locate svg { width: 22px; height: 22px; flex: none; }
    #own-panel .quota { margin: 10px 0; font-weight: 600; }
    #own-panel .quota.out { color: #c62828; }
    #own-panel .status { min-height: 1.5em; margin: 10px 0; }
    #own-panel .status.bad { color: #c62828; }
    #own-panel label { display: block; margin: 10px 0 4px; font-size: var(--fs-s); color: #555; }
    #own-panel input { width: 100%; box-sizing: border-box; font: inherit; padding: 8px 10px; border: 2px solid #1b1b1b; border-radius: 8px; }
    #own-panel .seg { display: flex; gap: 6px; }
    #own-panel .seg button { flex: 1; padding: 6px 4px; font-size: var(--fs-s); }
    #own-panel .seg button[aria-pressed="true"] { background: #1b1b1b; color: #fff; }
    #own-panel button { width: 100%; font: inherit; font-size: var(--fs-m); padding: 10px 14px; border: 2px solid #1b1b1b; border-radius: 8px; background: #fff; color: #1b1b1b; cursor: pointer; }
    #own-panel button:disabled { opacity: 0.4; cursor: default; }
    #own-panel .row { display: flex; gap: 8px; margin-top: 14px; }
    #own-panel .bar { height: 6px; background: #ddd; border-radius: 3px; overflow: hidden; margin-top: 6px; }
    #own-panel .bar div { height: 100%; width: 0; background: #1b1b1b; transition: width 0.2s; }
    #own-panel .link { word-break: break-all; font-family: monospace; font-size: var(--fs-s); background: #eee; padding: 8px; border-radius: 6px; margin: 8px 0; }
    #own-panel .mine { margin-top: 18px; border-top: 1px solid #ddd; padding-top: 12px; }
    #own-panel .mine summary { font-weight: 600; cursor: pointer; }
    #own-panel .mine ul { list-style: none; margin: 8px 0 0; padding: 0; }
    #own-panel .mine li { display: flex; align-items: center; gap: 8px; padding: 8px 0; border-bottom: 1px solid #eee; }
    #own-panel .mine li > div { flex: 1; min-width: 0; }
    #own-panel .mine .name { font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    #own-panel .mine .meta { font-size: var(--fs-s); color: #555; }
    #own-panel .mine li button { width: auto; font-size: var(--fs-s); padding: 5px 10px; }
    #own-panel .mine li button.remove { display: grid; place-items: center; padding: 5px 6px; border-color: #c62828; color: #c62828; }
    #own-panel .mine li button.remove svg { width: 18px; height: 18px; }
    #own-panel [hidden] { display: none !important; }
  </style>
  <div id="own-map"></div>
  <div id="own-panel">
    <div class="head"><h1>${t('Ny sträcka', 'New stage')}</h1></div>
    <div class="intro">${t(
      `Klicka där sträckan ska starta och sedan där den ska gå i mål. Vägen följer vägnätet i OpenStreetMap och tar helst små grusvägar. ${km(MIN_LENGTH)}–${km(MAX_LENGTH)}. Dra i flaggorna för att flytta dem.`,
      `Click where the stage should start and then where it should finish. The road follows the road network in OpenStreetMap and prefers small gravel roads. ${km(MIN_LENGTH)}–${km(MAX_LENGTH)}. Drag the flags to move them.`,
    )}</div>
    <button class="locate" hidden>${LOCATE_ICON}<span>${t('Börja där jag är', 'Start where I am')}</span></button>
    <div class="quota" role="status"></div>
    <div class="status" role="status"></div>
    <button class="retry" hidden>${t('Försök igen', 'Try again')}</button>
    <div class="options">
      <label for="own-name">${t('Namn', 'Name')}</label>
      <input id="own-name" maxlength="40" autocomplete="off">
      <label>${t('Årstid', 'Season')}</label>
      <div class="seg season">${SEASONS.map(([v, l]) => `<button data-v="${v}" aria-pressed="${v === 'summer'}">${l}</button>`).join('')}</div>
      <label>${t('Tid på dygnet', 'Time of day')}</label>
      <div class="seg light">${LIGHTS.map(([v, l]) => `<button data-v="${v}" aria-pressed="${v === 'day'}">${l}</button>`).join('')}</div>
      <div class="row"><button class="reset">${t('Börja om', 'Start over')}</button><button class="build" disabled>${t('Bygg sträckan', 'Build the stage')}</button></div>
    </div>
    <div class="progress" hidden><div class="what"></div><div class="bar"><div></div></div></div>
    <div class="done" hidden>
      <div>${t('Klart! Dela sträckan med länken:', 'Done! Share the stage with the link:')}</div>
      <div class="link"></div>
      <div class="row"><button class="copy">${t('Kopiera länken', 'Copy the link')}</button><button class="drive">${t('Kör', 'Drive')}</button></div>
    </div>
    <details class="mine" hidden><summary></summary><ul></ul></details>
  </div>`;
  document.body.append(root);
  // The start screen from index.html would cover the map; the next menu shows the menu again.
  document.getElementById('menu')!.style.display = 'none';
  // So would the menus' picture (#menu-picture), which only shows without this class.
  document.body.classList.add('scene');
  const $ = <T extends HTMLElement>(sel: string) => root.querySelector<T>(sel)!;
  const status = (text: string, bad = false) => {
    $('.status').textContent = text;
    $('.status').classList.toggle('bad', bad);
    $('.retry').hidden = true;
  };
  const map = L.map($('#own-map'), { zoomControl: true }).setView(at ?? [59.75, 13.2], at ? 13 : 10);
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 18, attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>' }).addTo(map);

  // The browser's position (needs HTTPS or localhost): the map moves there, close enough to click a road, with a
  // dot that clicks go through, so the start can be set right on it.
  const locate = $<HTMLButtonElement>('.locate');
  let here: L.CircleMarker | null = null;
  let around: L.Circle | null = null;
  const findMe = (asked: boolean) => {
    locate.disabled = true;
    const was = $('.status').textContent ?? '';
    if (asked) status(t('Letar efter din position …', 'Finding your position …'));
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        locate.disabled = false;
        const p = L.latLng(pos.coords.latitude, pos.coords.longitude);
        here?.remove();
        around?.remove();
        // Up to a few hundred metres the circle shows how sure the browser is; wider than that it only hides the map.
        if (pos.coords.accuracy < 500)
          around = L.circle(p, { radius: pos.coords.accuracy, interactive: false, stroke: false, fillColor: '#1e88e5', fillOpacity: 0.12 }).addTo(map);
        here = L.circleMarker(p, { radius: 8, interactive: false, color: '#fff', weight: 3, fillColor: '#1e88e5', fillOpacity: 1 }).addTo(map);
        map.setView(p, Math.max(map.getZoom(), 15), { animate: false });
        // Beside the panel on a wide screen, not under its edge.
        if (innerWidth > 760) map.panBy([$('#own-panel').offsetWidth / 2, 0], { animate: false });
        if (!start) status(t('Du är här. Klicka där sträckan ska starta.', 'You are here. Click where the stage should start.'));
        else if (asked) status(was);
      },
      (err) => {
        locate.disabled = false;
        if (!asked) return;
        status(
          err.code === err.PERMISSION_DENIED
            ? t('Webbläsaren får inte visa din position. Tillåt plats för sidan och försök igen.', "The browser isn't allowed to share your position. Allow location for the page and try again.")
            : t('Kunde inte hämta din position.', "Couldn't get your position."),
          true,
        );
      },
      { timeout: 15_000, maximumAge: 60_000 },
    );
  };
  if (navigator.geolocation && window.isSecureContext) {
    locate.hidden = false;
    locate.addEventListener('click', () => findMe(true));
    // Someone who has already let the page see where they are starts there, unless the link names a place.
    if (!at)
      void navigator.permissions
        ?.query({ name: 'geolocation' })
        .then((p) => p.state === 'granted' && findMe(false))
        .catch(() => {});
  }

  let season: Season = 'summer';
  let light: Light = 'day';
  for (const [sel, set] of [
    ['.season', (v: string) => (season = v as Season)],
    ['.light', (v: string) => (light = v as Light)],
  ] as const)
    $(sel).addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest('button');
      if (!b) return;
      set(b.dataset.v!);
      $(sel).querySelectorAll('button').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
    });
  const nameInput = $<HTMLInputElement>('#own-name');
  let nameEdited = false;
  nameInput.addEventListener('input', () => {
    nameEdited = true;
    update();
  });

  // The day's quota: none left means come back tomorrow.
  let canBuild = false;
  const showQuota = async () => {
    const q = await quota().catch(() => null);
    const el = $('.quota');
    if (!q) return void (el.textContent = t('Servern svarar inte just nu.', "The server isn't answering right now."));
    canBuild = q.saves > 0 && q.tickets > 0 && q.left > 0;
    el.classList.toggle('out', !canBuild);
    el.textContent =
      q.saves === 0
        ? t('Du har byggt dagens sträcka. Kom tillbaka i morgon!', "You've built today's stage. Come back tomorrow!")
        : q.tickets === 0
          ? t('Du har försökt bygga för många gånger i dag. Kom tillbaka i morgon!', "You've tried building too many times today. Come back tomorrow!")
          : q.left === 0
            ? t(`Dagens ${q.total} sträckor är byggda. Kom tillbaka i morgon!`, `Today's ${q.total} stages are built. Come back tomorrow!`)
            : t(`${q.left} av ${q.total} sträckor kvar att bygga i dag.`, `${q.left} of ${q.total} stages left to build today.`);
    update();
  };
  void showQuota();

  // The account's earlier stages: name, length, season, light and date, each to drive or to copy its link.
  const showMine = async () => {
    const list = await myStages().catch(() => null);
    const box = $<HTMLDetailsElement>('.mine');
    box.hidden = !list?.length;
    if (!list?.length) return;
    box.querySelector('summary')!.textContent = `${t('Dina sträckor', 'Your stages')} (${list.length})`;
    // The year only for stages from an earlier one.
    const day = (ms: number) =>
      new Date(ms).toLocaleDateString(locale, { day: 'numeric', month: 'short', ...(new Date(ms).getFullYear() !== new Date().getFullYear() ? { year: 'numeric' } : {}) }).replace(/ /g, '\u00a0');
    const label = (pairs: [string, string][], v: string) => pairs.find(([k]) => k === v)?.[1].toLowerCase() ?? v;
    box.querySelector('ul')!.replaceChildren(
      ...list.map((s) => {
        const li = document.createElement('li');
        const text = document.createElement('div');
        const name = document.createElement('div');
        name.className = 'name';
        name.textContent = s.name;
        const meta = document.createElement('div');
        meta.className = 'meta';
        meta.textContent = [km(s.length), label(SEASONS, s.season), label(LIGHTS, s.light), day(s.created)].join(' · ');
        text.append(name, meta);
        const link = `${location.origin}${location.pathname}?egen=${s.id}`;
        const copy = document.createElement('button');
        copy.textContent = t('Länk', 'Link');
        copy.title = t('Kopiera länken', 'Copy the link');
        copy.addEventListener('click', () => void navigator.clipboard?.writeText(link).then(() => (copy.textContent = t('Kopierad!', 'Copied!'))));
        const drive = document.createElement('button');
        drive.textContent = t('Kör', 'Drive');
        drive.addEventListener('click', () => location.assign(link));
        const remove = document.createElement('button');
        remove.className = 'remove';
        remove.innerHTML = TRASH_ICON;
        remove.title = remove.ariaLabel = t(`Radera ${s.name}`, `Delete ${s.name}`);
        remove.addEventListener('click', async () => {
          if (!confirm(t(`Radera ”${s.name}”? Länken slutar fungera, även för dem du har delat den med.`, `Delete “${s.name}”? The link stops working, also for those you have shared it with.`))) return;
          remove.disabled = true;
          try {
            await deleteStage(s.id);
          } catch (e) {
            // Already gone (404) is what was asked; anything else is said.
            if (!(e instanceof ServerError && e.status === 404)) {
              remove.disabled = false;
              status(t('Det gick inte att radera sträckan. Försök igen om en stund.', "The stage couldn't be deleted. Try again in a while."), true);
              return;
            }
          }
          if (new URLSearchParams(location.search).get('egen') === s.id) history.replaceState(null, '', `${location.pathname}?bygg`);
          await showMine();
        });
        li.append(text, copy, drive, remove);
        return li;
      }),
    );
  };
  void showMine();

  const flag = (color: string) =>
    L.divIcon({ className: '', html: `<div style="width:18px;height:18px;border-radius:50%;background:${color};border:3px solid #fff;box-shadow:0 1px 4px #0008"></div>`, iconSize: [24, 24], iconAnchor: [12, 12] });
  let start: L.Marker | null = null, finish: L.Marker | null = null;
  const line = L.polyline([], { color: '#e53935', weight: 5, opacity: 0.85 }).addTo(map);
  let route: Route | null = null;
  let area: Area | null = null;
  let routing = 0;

  const update = () => {
    const name = cleanName(nameInput.value);
    $<HTMLButtonElement>('.build').disabled = !canBuild || !route || !name || name !== nameInput.value.trim() || route.length < MIN_LENGTH || route.length > MAX_LENGTH;
  };

  /** Fetches the roads around both points (reusing the last fetch when it covers them) and finds the route. */
  const reroute = async () => {
    route = null;
    line.setLatLngs([]);
    update();
    if (!start || !finish) return status(start ? t('Klicka där sträckan ska gå i mål.', 'Click where the stage should finish.') : '');
    const a = { lat: start.getLatLng().lat, lon: start.getLatLng().lng }, b = { lat: finish.getLatLng().lat, lon: finish.getLatLng().lng };
    const [dx, dz] = frame(a).m(b);
    const straight = Math.hypot(dx, dz);
    if (straight > MAX_LENGTH) return status(t(`Start och mål ligger för långt isär. En sträcka får vara högst ${km(MAX_LENGTH)}.`, `Start and finish are too far apart. A stage may be at most ${km(MAX_LENGTH)}.`), true);
    const me = ++routing;
    // A margin around both points, so the road can swing out between them.
    const pad = Math.max(1500, straight * 0.4);
    const f = frame(a);
    const corners = [f.ll(Math.min(0, dx) - pad, Math.min(0, dz) - pad), f.ll(Math.max(0, dx) + pad, Math.max(0, dz) + pad)];
    const box: Area['box'] = [corners[0]!.lat, corners[0]!.lon, corners[1]!.lat, corners[1]!.lon];
    const inside = (o: Area['box']) => o[0] <= box[0] && o[1] <= box[1] && o[2] >= box[2] && o[3] >= box[3];
    if (!area || !inside(area.box)) {
      status(t('Hämtar vägarna…', 'Fetching the roads…'));
      const bbox = box.map((v) => v.toFixed(5)).join(',');
      try {
        const osm = await overpass(
          `[out:json][timeout:90];(way["highway"~"^(${HIGHWAY_TYPES.join('|')})$"](${bbox});node["place"~"^(hamlet|village|locality|isolated_dwelling|farm|town|neighbourhood|suburb)$"](${bbox}););out geom;`,
        );
        if (me !== routing) return;
        area = { box, ways: osm.elements.filter((e): e is OsmWay => e.type === 'way' && !!e.nodes && !!e.geometry) as OsmWay[], places: osm.elements.filter((e) => e.type === 'node') as OsmElement[] };
      } catch (e) {
        if (me !== routing) return;
        status(e instanceof Busy ? t('OpenStreetMaps server är upptagen. Vänta en stund och försök igen.', "OpenStreetMap's server is busy. Wait a while and try again.") : t('Kunde inte hämta vägarna.', "Couldn't fetch the roads."), true);
        $('.retry').hidden = false;
        return;
      }
    }
    const found = findRoute(area.ways, a, b);
    if (typeof found === 'string')
      return status(
        found === 'no-road-start'
          ? t('Det finns ingen väg nära starten.', 'There is no road near the start.')
          : found === 'no-road-finish'
            ? t('Det finns ingen väg nära målet.', 'There is no road near the finish.')
            : t('Vägarna når inte mellan start och mål.', "The roads don't connect the start and the finish."),
        true,
      );
    route = found;
    line.setLatLngs(found.points.map((p): L.LatLngTuple => [p.lat, p.lon]));
    // The flags snap to where the stage really starts and finishes.
    start.setLatLng([found.points[0]!.lat, found.points[0]!.lon]);
    finish.setLatLng([found.points.at(-1)!.lat, found.points.at(-1)!.lon]);
    if (!nameEdited) {
      const [from, to] = [placeName(area.places, found.points[0]!), placeName(area.places, found.points.at(-1)!)].map(cleanName);
      nameInput.value = from && to && from !== to ? cleanName(`${from}–${to}`) || from : from || to || t('Egen sträcka', 'Own stage');
    }
    status(
      found.length < MIN_LENGTH
        ? t(`${km(found.length)}: för kort, minst ${km(MIN_LENGTH)}.`, `${km(found.length)}: too short, at least ${km(MIN_LENGTH)}.`)
        : found.length > MAX_LENGTH
          ? t(`${km(found.length)}: för lång, högst ${km(MAX_LENGTH)}.`, `${km(found.length)}: too long, at most ${km(MAX_LENGTH)}.`)
          : km(found.length),
      found.length < MIN_LENGTH || found.length > MAX_LENGTH,
    );
    update();
  };

  const place = (latlng: L.LatLng) => {
    const m = L.marker(latlng, { draggable: true, icon: flag(start ? '#e53935' : '#43a047') }).addTo(map);
    m.on('dragend', () => void reroute());
    return m;
  };
  $('.retry').addEventListener('click', () => void reroute());
  map.on('click', (e) => {
    if (busy) return;
    if (!start) start = place(e.latlng);
    else if (!finish) finish = place(e.latlng);
    else finish.setLatLng(e.latlng);
    void reroute();
  });
  $('.reset').addEventListener('click', () => {
    start?.remove();
    finish?.remove();
    start = finish = null;
    void reroute();
  });

  let busy = false;
  return new Promise((resolve) => {
    $('.build').addEventListener('click', async () => {
      if (!route || !area) return;
      busy = true;
      start?.dragging?.disable();
      finish?.dragging?.disable();
      $('.options').hidden = true;
      $('.intro').hidden = true;
      $('.progress').hidden = false;
      status('');
      try {
        const { id } = await makeStage({ route, ways: area.ways, name: cleanName(nameInput.value), season, light }, (what, pct) => {
          $('.progress .what').textContent = what;
          $<HTMLElement>('.progress .bar div').style.width = `${Math.round((pct ?? 0) * 100)}%`;
        });
        const link = `${location.origin}${location.pathname}?egen=${id}`;
        history.replaceState(null, '', `${location.pathname}?egen=${id}`);
        $('.progress').hidden = true;
        $('.quota').hidden = true;
        $('.done').hidden = false;
        $('.link').textContent = link;
        void showMine();
        $('.copy').addEventListener('click', () => void navigator.clipboard?.writeText(link).then(() => ($('.copy').textContent = t('Kopierad!', 'Copied!'))));
        $('.drive').addEventListener('click', () => {
          map.remove();
          root.remove();
          document.body.classList.remove('scene');
          resolve(id);
        });
      } catch (e) {
        console.warn('Own stage', e);
        busy = false;
        start?.dragging?.enable();
        finish?.dragging?.enable();
        $('.options').hidden = false;
        $('.intro').hidden = false;
        $('.progress').hidden = true;
        const reason = e instanceof ServerError ? e.error : '';
        status(
          reason === 'busy'
            ? t('Dagens sträckor hann ta slut. Kom tillbaka i morgon!', "Today's stages ran out. Come back tomorrow!")
            : reason === 'limit'
              ? t('Du har byggt dagens sträcka. Kom tillbaka i morgon!', "You've built today's stage. Come back tomorrow!")
              : t('Det gick inte att bygga sträckan. Försök igen om en stund.', "The stage couldn't be built. Try again in a while."),
          true,
        );
        void showQuota();
      }
    });
  });
}
