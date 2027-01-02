import * as THREE from 'three/webgpu';
import { emissive, mrt, output, pass, uniform } from 'three/tsl';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';
import { ChaseVibration } from './render/chaseVibration';
import { ChaseHeight } from './render/chaseHeight';
import { CRASH, Sound } from './audio';
import { lang, locale, t, tn } from './i18n';
import { createGui } from './gui';
import { Hud, hudScale, progressLine, resultHtml } from './hud';
import { showControls } from './controlsMenu';
import { CoDriver } from './codriver';
import { settings, showSettings, showWelcome } from './settings';
import { allNewsHtml, newsCard } from './news';
import { Controls } from './input';
import { loadingTips } from './loadingTips';
import { deviceInUse, rumble } from './gamepad';
import { portrait, requestTilt, touchCapable, TouchControls, type SteerMode } from './touch';
import { applause, backItem, showLoading, showMenu, type MenuOptions, type ShowMenu } from './menu';
import { gpuTimer } from './gpuTimer';
import { perfPanel } from './perf';
import { followSceneScale, watchResolution } from './resolution';
import { slowGpuNotice } from './gpuNotice';
import { confetti } from './confetti';
import { account, boardLeads, resetAccount, restore, startSync, syncAvailable, syncNow, syncStatus } from './account/sync';
import { recoveryKey, secretFromKey } from './account/recoveryKey';
import { ProfileDriver, SORA_PROFILES } from './physics/autopilot';
import { Barriers } from './physics/barriers';
import { BRAKE_AMBIENT, Car, keySpinLimit, LAMP_BROKEN, LOOSE_CASTER } from './physics/car';
import { CARS, type CarModel } from './physics/params';
import { prepareLaunch } from './prepareLaunch';
import { loadGround } from './physics/loadGround';
import { crowdNear, crowdSpots } from './physics/crowdSpots';
import { bestTyre, FULL_STAGES, START_S, Stage, STAGE_GRINSBOL, STAGES, TEST_TRACK, type StageDef } from './physics/stage';
import { showStagePage, stagePreviewHtml, stageTitle, unlockedStageCount, WREATH } from './stageMenu';
import { showToast } from './toast';
import { carImage, stageBackdrop } from './images';
import { RUN_RESULT_PENDING, showRunResult, weeklyMenu } from './weeklyMenu';
import { traceOf, weeklyChallenge, type WeeklyChallenge } from './career/weekly';
import { weekOf } from './account/protocol';
import { partyMenu, type PartyLaunch } from './party/menus';
import { GO_MS, HOLD, PartyRace, partyStandingsHtml } from './party/race';
import { COUNTDOWN_MS } from './party/protocol';
import { boardGhost, weeklyBoard, type WeeklyResult } from './account/sync';
import type { BoardGhost } from './account/protocol';
import { ghostChoice, submitRun, takeLeads, weeklyLeadLost, type Submitted } from './board';
import { boardKey } from './career/board';
import { BOARD_RESULT_PENDING, showBoardResult, stageBoardMenu, toastLostLeads } from './boardMenu';
import { nextBeams, startBeams, type Beams } from './beams';
import { forcedFogKind, forcedLightning, forcedWeather, isTyre, stageLights, pickTyre } from './tyreMenu';
import { SURFACES, type TyreType } from './physics/surfaces';
import { aheadOnRoad, CHAMPIONSHIPS, championshipById, legWeather, tierUnlocked, type CarDamage, type ChampionshipProgress, type ChampionshipDef } from './career/championship';
import { isFirstDark } from './career/eventRules';
import { GhostRecorder, sampleGhost } from './physics/ghost';
import { generateNotes, NoteCaller } from './physics/pacenotes';
import { StageTimer } from './physics/timing';
import type { StageRecord } from './account/protocol';
import { loadGhosts, loadRecord, saveRecord } from './records';
import { loadStage } from './custom/client';
import { BODIES, CarMesh, loadCarModel } from './render/carMesh';
import { garagePhotos } from './render/garagePhotos';
import { pickCar, type PickOptions, type Showroom, showroom, releaseShowroom } from './carSelect';
import { awaitsFirstCar, currentCarName, fittedLevels, formatMoney, levelsOf, TIERS } from './career/career';
import { raceSpec } from './career/carClass';
import { runBuild, type RaceSpec } from './career/garage';
import type { Invitation } from './account/invitation';
import { MASTERS } from './career/mastersDef';
import { isCup } from './career/cupDefs';
import { targetText, testResult, testResultMenu, testTitle } from './career/invitationMenu';
import { rememberDealer, takeDealerReturn } from './career/testDrive';
import { awardPrize, careerMenu, singleStageMenu, championshipLegDone, confirmAbort, holdNotices, ongoingLeg, placingHtml, posBadge, recordOutside, releaseNotices, resumeChampionship, standingsHtml } from './career/menus';
import { ownedModels } from './career/menuParts';
import { standings } from './career/rivals';
import { clearForSplit, splitCue, splitTargets } from './career/splitCue';
import { loadCareer, loadChampionship } from './career/store';
import { applyWinterKeyboardDefaults, gravelKeyboardSteering } from './schoolSteering';
import { driveLog } from './driveLog';
import { DebugVectors } from './render/debug';
import { Dust } from './render/dust';
import { FAR_PLANE, hazeFarLand, loadFarLand } from './render/farLand';
import { SnowDents } from './render/snowDents';
import { TyreMarks } from './render/tyreMarks';
import { Sparks } from './render/sparks';
import { buildBarriers } from './render/barriers';
import { buildGhostMesh } from './render/ghostMesh';
import { RoadLeaves } from './render/roadLeaves';
import { RoadStones } from './render/roadStones';
import { SkyLight } from './render/skyLight';
import { groundCache } from './render/groundCache';
import { StageProfile } from './render/stageProfile';
import { rallyGate } from './render/rallyGate';
import { stageSteps } from './render/stage';
import { tileCuller } from './render/tiles';
import { prepareStagePipelines } from './render/stagePipelines';
import { buildTurbines, TURBINE_FAR, turbinesOf } from './render/turbines';
import { applyLight, BAR_REACH, canopy, cascadedShadows, forestDay, graded, Headlights, LIGHTS, stageLight, mirrorless, mirrorSurroundings, nightTones, shaftLight, SUN_OFF, sunwardSky } from './render/lighting';
import { mirrorOutput, motionOutput, realLighting, PictureBudget, realPicture } from './render/realLook';
import { placeSun, sunStrength, withSun } from './render/sunRays';
import { aimSpeedBlur, speedBlurBox } from './render/speedBlur';
import type { FogPreview } from './fogTest';
import { FogShadows } from './render/fogShadows';
import { FogBanks } from './render/fogBanks';
import { updatePlantMask } from './render/plantMask';
import { advanceSceneTime } from './render/sceneTime';
import { setWind } from './render/wind';
import { applyWeather, followFog, Precipitation, wetness } from './render/weather';
import { serviceTent } from './render/workshop';
import { Lightning } from './render/lightning';
import { fogLayer, rollWeather, wetRoad, type Weather } from './physics/weather';
import { lite, upscale } from './quality';

// Caches the hashed build assets across deploys (public/sw.js). Not in dev, where files have no hashes.
if (import.meta.env.PROD && 'serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js').catch(() => {});
// A deploy replaces the site, so a tab opened before it can't fetch a car model or stage ground that changed since: the
// loading screen would hang. The new build has it. A minute between reloads, so a network that is down doesn't loop.
addEventListener('vite:preloadError', () => {
  if (Date.now() - Number(sessionStorage.getItem('chunkReloadAt')) < 60_000) return;
  sessionStorage.setItem('chunkReloadAt', String(Date.now()));
  location.reload();
});

const DT = 1 / 240;
const CAMERAS = ['bakifrån nära', 'bakifrån långt', 'motorhuv', 'förarvy', 'uppifrån', 'sidovy (skador)'] as const;
/** The chase cameras: distance behind the car and height above it (m). */
/** tight: the camera moves with the car before smoothing, so it doesn't lag behind at speed. */
const CHASE: Record<string, { back: number; up: number; tight?: boolean }> = {
  'bakifrån nära': { back: 4.7, up: 1.6, tight: true },
  'bakifrån långt': { back: 7.0, up: 2.5 },
};
const CAMERA_KEY = 'rally.camera';
/** What a hit as hard as the crash sound's loudest does to the view: how far it moves (m), how far it rolls (rad) and how fast both die away (1/s). */
const JOLT = { shift: 0.15, roll: 0.02, fade: 6 };
/** The pan before the start: its length (s) and where it begins: the angle from straight behind the car (rad), the distance and the height (m). */
const INTRO = { time: 3.5, angle: 2.6, radius: 9, height: 3.1 };
function readCamera() {
  try {
    return localStorage.getItem(CAMERA_KEY);
  } catch {
    return null;
  }
}

async function main() {
  document.documentElement.lang = lang;
  // ?webgl is only for debugging in environments without real WebGPU.
  const query = new URLSearchParams(location.search);
  // The preview clock starts in index.html, so downloading the bundle counts towards the 20 seconds.
  const previewUntil = document.getElementById('boot')?.dataset.previewUntil;
  if (previewUntil) await new Promise(resolve => setTimeout(resolve, Number(previewUntil) - performance.now()));
  const forceWebGL = query.has('webgl');
  // ?profil=<id>: a ready-made career to test with. It loads the page again without the parameter.
  if (import.meta.env.DEV && query.has('profil')) return (await import('./devProfiles')).startProfile(query.get('profil'));
  if (!forceWebGL && !('gpu' in navigator)) {
    document.getElementById('unsupported')!.style.display = 'flex';
    return;
  }

  const canvas = document.getElementById('view') as HTMLCanvasElement;
  // A laptop's discrete GPU over its integrated one; the browser may still pick by the OS's setting.
  // ?perf shows where the frame time goes (perf.ts). ?noshadows and ?dpr=0.5 each switch off one cost, to see what it was.
  // The GPU's own timing lets the automatic resolution (resolution.ts) tell a slow GPU from a capped frame rate.
  // No samples on the canvas: it only ever gets the finished picture, smoothed over the frames (realPicture), and four of them cost 2 ms at 4K.
  const renderer = new THREE.WebGPURenderer({ canvas, antialias: false, forceWebGL, powerPreference: 'high-performance' });
  try {
    const status = document.querySelector('#boot [role=status]');
    if (status) status.textContent = t('Förbereder grafiken…', 'Preparing graphics…');
    await renderer.init();
    if (status) status.textContent = t('Startar spelet…', 'Starting game…');
  } catch (e) {
    console.error(e);
    document.getElementById('unsupported')!.style.display = 'flex';
    return;
  }
  const resolutionMonitor = watchResolution(renderer, Number(query.get('dpr')) || null, slowGpuNotice);
  renderer.setSize(innerWidth, innerHeight);
  renderer.shadowMap.enabled = !query.has('noshadows');
  // ?perf starts the panel open; F1 opens and closes it (created on the first press).
  let perf = query.has('perf') ? perfPanel(renderer) : null;

  let trace: ReturnType<typeof import('./perfLog').perfLog> | undefined;
  const measure = gpuTimer(renderer, (ms) => {
    resolutionMonitor.sample(ms);
    perf?.sampleGpu(ms);
    trace?.gpuSample(ms);
  });

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0xcfe3ee);
  scene.fog = new THREE.Fog(0xcfe3ee, 120, 520);
  sunwardSky(scene);
  const camera = new THREE.PerspectiveCamera(60, innerWidth / innerHeight, 0.1, 1500);
  // Drawn unsampled: the picture's own anti-aliasing works across frames (realPicture).
  const scenePass = pass(scene, camera, { samples: 0 });
  realLighting(renderer);
  const pipeline = new THREE.RenderPipeline(renderer, scenePass);
  // The sun's glow and rays cost a full-screen pass and 32 samples a pixel, so only where there is a sun to shine:
  // sunStrength is 0 at night and under cloud, rain and snowfall (applyLight, applyWeather).
  const budget = new PictureBudget();
  const timing = import.meta.env.DEV && query.has('effekter') && query.has('at') && !forceWebGL;
  if (timing) budget.effects = new Map();
  const finish = (picture: THREE.Node<'vec4'>) => graded(sunStrength.value > 0 ? withSun(picture, scenePass.getTextureNode('depth').r, budget.effects) : picture);

  // ?himmel=av lights the forest as open ground, to compare.
  const hemi = query.get('himmel') === 'av' ? new THREE.HemisphereLight() : new SkyLight();
  scene.add(hemi);
  const sun = new THREE.DirectionalLight(0xfff1d6, 2.4);
  sun.castShadow = true;
  const fitShadows = cascadedShadows(sun, camera);
  // The shadow test is offset along the surface normal, so dense irregular meshes (the Blender cars) don't self-shadow in blotches.
  sun.shadow.normalBias = 0.04;
  scene.add(sun, sun.target);

  // ?terrangcache=av bypasses both reads and writes for comparison with ?byggtid.
  const terrain = query.get('terrangcache') === 'av' ? null : groundCache([...STAGES, ...FULL_STAGES, TEST_TRACK]);

  // Before anything reads a record: the menus, and the sync, which would otherwise send records without their ghosts.
  await loadGhosts();
  // The account is created on the first visit; records sync if a sync server is configured.
  startSync();
  // The leaderboards the account leads, fetched while the game loads; a lead lost since is told on the first main menu,
  // never in the middle of a stage.
  let leadsNow: Promise<string[] | null> | null = boardLeads();

  const showAccount = async () => {
    for (;;) {
      const key = recoveryKey(account().secret);
      const { phase, syncedAt } = syncStatus();
      // The sync's state as a tile: what it is now, and what that means.
      const [state, detail] = !syncAvailable
        ? [t('av', 'off'), t('kontot finns bara här', 'the account only lives here')]
        : phase === 'failed'
          ? [t('misslyckades', 'failed'), t('försöker igen om en stund', 'tries again in a while')]
          : syncedAt
            ? [new Date(syncedAt).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' }), t('senast synkat', 'last synced')]
            : [t('synkar…', 'syncing…'), ''];
      const c = await showMenu<'copy' | 'restore' | 'reset' | 'back'>({
        title: t('Konto', 'Account'),
        side: true,
        body: `<div>${t('Ditt konto skapades automatiskt i den här webbläsaren.', 'Your account was created automatically in this browser.')}</div><div class="facts sync"><div${syncAvailable && phase === 'failed' ? ' class="hurt"' : ''}><small>${t('Synk', 'Sync')}</small><b>${state}</b><span>${detail}</span></div></div><div class="section"><h2>${t('Återställningsnyckel', 'Recovery key')}</h2><div class="recovery"><b>${key}</b></div><div class="note-line">${t(
          'Spara nyckeln: med den får du tillbaka dina rekord på en annan enhet, eller om webbläsarens data rensas.',
          "Save the key: with it you get your records back on another device, or if the browser's data is cleared.",
        )}</div></div>`,
        items: [
          { label: t('Kopiera nyckeln', 'Copy the key'), value: 'copy' },
          { label: t('Återställ med nyckel', 'Restore with a key'), value: 'restore' },
          {
            label: t('Nollställ kontot', 'Reset the account'),
            value: 'reset',
            confirm: () => t('Börja om som ny spelare? Spara nyckeln först.', 'Start over as a new player? Save the key first.'),
          },
          backItem('back'),
        ],
        cancel: 'back',
      });
      if (c === 'back') return;
      if (c === 'copy') await navigator.clipboard?.writeText(key).catch(() => {});
      if (c === 'restore') await showRestore();
      if (c === 'reset') {
        await resetAccount();
        location.reload();
        return;
      }
    }
  };

  const showRestore = async () => {
    let problem = '';
    let typed = '';
    for (;;) {
      const c = await showMenu<'ok' | 'cancel'>({
        title: t('Återställ konto', 'Restore account'),
        side: true,
        body: `<div class="key-entry">${t('Skriv in återställningsnyckeln. Rekorden i den här webbläsaren följer med till det återställda kontot.', 'Enter the recovery key. The records in this browser move over to the restored account.')}</div>${
          problem ? `<div class="behind">${problem}</div>` : ''
        }`,
        input: { placeholder: 'XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX', value: typed, onDone: (v) => (typed = v) },
        items: [
          { label: t('Återställ', 'Restore'), value: 'ok' },
          { label: t('Avbryt', 'Cancel'), value: 'cancel' },
        ],
        cancel: 'cancel',
      });
      if (c === 'cancel') return;
      const secret = secretFromKey(typed);
      if (!secret) {
        problem = t('Nyckeln stämmer inte. Kontrollera att alla 28 tecken är rätt.', 'The key is wrong. Check that all 28 characters are right.');
        continue;
      }
      if (await restore(secret)) {
        // The account's leads for the wreaths at once; restore forgot the old ones, so none shows as lost.
        void boardLeads().then((now) => now && takeLeads(now));
        return;
      }
      problem = t('Det gick inte att nå servern, så inget har ändrats. Försök igen om en stund.', "The server couldn't be reached, so nothing has changed. Try again in a while.");
    }
  };

  // The world is only built once the player has chosen in the main menu. ?testbana jumps straight to the test track.
  type MainChoice = 'stage' | 'test' | 'settings' | 'controls' | 'account' | 'career' | 'resume' | 'weekly' | 'party' | 'news' | 'newsMore' | 'newsNext' | 'newsDone';
  /** ?etapp=<name>: free driving on that stage without the stage menu, even if its championship is locked (for testing). */
  let namedStage = [...STAGES, ...FULL_STAGES].find((s) => s.name === query.get('etapp'));
  /**
   * ?egen=<id>: a player's own stage (src/custom/) by its shared link, opened on its stage page. ?bygg builds one on the map
   * first (?bygg=lat,lon opens the map there); it is reached only by that address, not from the menus.
   */
  if (syncAvailable && (query.has('bygg') || query.has('egen'))) {
    const [lat, lon] = (query.get('bygg') ?? '').split(',').map(Number);
    const at: [number, number] | undefined = Number.isFinite(lat) && Number.isFinite(lon) && query.get('bygg') ? [lat!, lon!] : undefined;
    const id = query.get('egen') || (await (await import('./custom/builder')).buildStagePage(at));
    namedStage = await loadStage(id).catch((e: unknown) => {
      console.warn('Own stage', e);
      return undefined;
    });
    if (!namedStage) {
      history.replaceState(null, '', location.pathname + (forceWebGL ? '?webgl' : ''));
      await showMenu({
        title: t('Sträckan finns inte', "The stage doesn't exist"),
        body: t('Länken pekar inte på någon sträcka, eller så går servern inte att nå just nu.', "The link doesn't lead to a stage, or the server can't be reached right now."),
        items: [{ label: t('Till huvudmenyn', 'To the main menu'), value: true }],
        solid: true,
      });
    }
  }
  /**
   * ?at=<metres> (dev server only): the car stands that far along the stage with no car or tyre menu, pan or countdown,
   * to take pictures. ?car=<part of its name> picks the car, and ?cam=x,y,z[,x,y,z] fixes the camera at that offset from
   * the car (x left, y up, z forward) looking at the second offset, with the HUD hidden. ?lampor lights the lamps by
   * day. ?hinder opens the obstacle
   * editor there (src/hazardEditor.ts).
   */
  const photoAt = import.meta.env.DEV && (query.has('at') || query.has('hinder')) ? Number(query.get('at')) || 0 : null;
  /** ?autopilot (dev server only): the speed-profile driver drives from GO to the finish; ?car=<part of its name> picks the car. */
  const autopilotOn = import.meta.env.DEV && query.has('autopilot');
  /** ?party=<code>: a shared link to a party room, or back in one after a reload. */
  let choice: MainChoice = query.has('testbana') ? 'test' : query.has('karriar') ? 'career' : query.has('party') && syncAvailable ? 'party' : namedStage ? 'stage' : 'controls';
  let returning = takeDealerReturn();
  if (returning) choice = 'career';
  let testDrive = false;
  let invitation: Invitation | undefined;
  let returnToTest = query.has('inbjudan');
  /** ?karriar=<kr>: back from a championship or factory test; the cash counts up with the prize money. */
  let gained = Number(query.get('karriar')) || 0;
  // If you reload the page the cash shouldn't count up again.
  if (query.has('karriar')) history.replaceState(null, '', location.pathname + (forceWebGL ? '?webgl' : ''));
  let model = CARS[0]!;
  let stageDef: StageDef = STAGE_GRINSBOL;
  /** Career runs give prize money; free driving doesn't. */
  let careerMode = false;
  /** The weekly challenge being driven; its times go to the week's leaderboard. */
  let weekly: WeeklyChallenge | null = null;
  /** The party room being driven in. */
  let party: PartyLaunch | null = null;
  /** Ongoing championship; ?mastarskap=<tyre> loads its next stage directly with the tyres chosen before the reload. */
  let champ: ChampionshipProgress | null = null;
  /** The car as entered in the career; without one it is a car as sold (free drive, the weekly challenge, Party). */
  let entered: RaceSpec | null = null;
  let weather: Weather = 'clear';
  let tyre: TyreType | null = null;
  const resumedTyre = query.get('mastarskap');
  const resumed = isTyre(resumedTyre) ? resumeChampionship() : null;
  if (resumed && isTyre(resumedTyre)) {
    ({ model, spec: entered, stage: stageDef, championship: champ } = resumed);
    // The weather is randomised per stage; in a championship from its seed, so a reload doesn't give new weather.
    weather = forcedWeather() ?? legWeather(champ!);
    tyre = resumedTyre;
    choice = 'stage';
  } else if (query.has('mastarskap')) choice = 'career';
  /** The player's workshop. */
  const garage = () => showroom(renderer, { garage: CARS.filter((c) => freeCars().includes(c.make().name)).map((c) => c.body) });
  /** The car in the tent at the championship's service, in the season and light of the stage just driven; before the first stage (none driven) in the garage. */
  const showCar = (m: CarModel, d: CarDamage | null, stage?: StageDef) => {
    const room = stage ? showroom(renderer, { tent: serviceTent(!!stage.winter, m.body) }, stage.light ?? 'day') : garage();
    room.show(m, d);
    return room;
  };
  /** The cars you own in the career can be driven freely; without a car only the Kvarn 240 GL. */
  const freeCars = () => {
    const owned = Object.keys(loadCareer().career.garage);
    return owned.length ? owned : ['Kvarn 240 GL'];
  };
  const thisWeek = () => {
    const w = weeklyChallenge(weekOf());
    void weeklyBoard({ week: w.week }).then((r) => {
      if (!('board' in r)) return;
      const place = r.board.you?.place ?? null;
      if (weeklyLeadLost(w.week, place))
        showToast(t('Någon har slagit din tid och tagit ledningen i veckans utmaning.', "Someone has beaten your time and taken the lead in this week's challenge."));
      const el = document.getElementById('weekly-place');
      // The leader's wreath as on Enstaka lopp's championships, the other places as a badge.
      if (el && place) el.innerHTML = place === 1 ? WREATH : posBadge(place);
    });
    return `${tn(w.stage.name)}<br>${w.model.make().name}`;
  };
  const freeDriveDetail = () => {
    const stages = unlockedStageCount(loadCareer().career);
    return t(`${stages} etapper · ${CARS.length} bilar`, `${stages} stages · ${CARS.length} cars`);
  };
  // The menus show a still picture (#menu-picture, index.html) and draw nothing; the 3D scene only behind a car and on the stage.
  const hideScenery = () => document.body.classList.add('scene');
  const scenery = () => document.body.classList.remove('scene');
  // The car selector's turntable takes over the renderer while shown.
  const careerPick = async (models: CarModel[], opts?: PickOptions) => {
    hideScenery();
    const picked = await pickCar(renderer, models, opts);
    // A room of the caller's keeps the renderer until the caller closes it.
    if (!opts?.room) scenery();
    return picked;
  };
  const careerShowCar = (m: CarModel, d: CarDamage | null, stage?: StageDef) => {
    hideScenery();
    const room = showCar(m, d, stage);
    return {
      ...room,
      close() {
        room.close();
        scenery();
      },
    };
  };
  /** The free-drive car selector's showroom, kept open from the car selector until loading starts. */
  let carRoom: Showroom | null = null;
  /** The main menu's choice last highlighted, the news aside, where its highlight is when the player comes back to it. */
  let lastMain: MainChoice | undefined;
  /** Free drive: the weather chosen on the stage's page, and the stage whose page Back from the car selector opens again. */
  const freeChosen: { weather?: Weather } = {};
  let leftStage: StageDef | undefined;
  while (!resumed) {
    if (choice === 'controls') {
      scenery();
      if (settings.firstVisit) await showWelcome();
    }
    while (choice === 'settings' || choice === 'controls' || choice === 'account' || choice === 'news') {
      const news = newsCard('career');
      const ongoing = loadChampionship();
      const resumeLabel = ongoing?.id === MASTERS.id ? t('Fortsätt finalen', 'Continue final')
        : ongoing && isCup(ongoing.id) ? t('Fortsätt cupen', 'Continue cup') : t('Fortsätt mästerskapet', 'Continue championship');
      void leadsNow?.then((now) => now && toastLostLeads(takeLeads(now)));
      leadsNow = null;
      choice = await showMenu<MainChoice>({
        title: '<svg class="wordmark" role="img" aria-label="Rallysim"><use href="#wordmark" /></svg>',
        side: true,
        items: [
          // A championship in progress is one choice away, not behind the career menu's tabs.
          ...(ongoing ? [{ label: resumeLabel, detail: ongoingLeg()!, value: 'resume' as const }] : []),
          { label: t('Karriär', 'Career'), detail: awaitsFirstCar(loadCareer().career) ? undefined : formatMoney(loadCareer().career.money), value: 'career' },
          // The player's place is added after the label when the leaderboard answers.
          { label: `${tn('Veckans utmaning')}<span id="weekly-place"></span>`, detail: thisWeek(), value: 'weekly' },
          ...(syncAvailable ? [{ label: 'Party', detail: t('tävla mot kompisar live', 'race your friends live'), value: 'party' as const }] : []),
          { label: t('Fri körning', 'Free drive'), detail: freeDriveDetail(), value: 'stage' },
          { label: tn('Testbana'), detail: t('← raksträcka med gupp och hopp<br>slinga med alla underlag →', '← straight with bumps and jumps<br>loop with every surface →'), value: 'test' },
          { label: t('Inställningar', 'Settings'), value: 'settings', minor: true },
          { label: t('Kontroller', 'Controls'), value: 'controls', minor: true },
          { label: t('Konto', 'Account'), value: 'account', minor: true },
          { label: t('Nyheter', 'News'), value: 'news', minor: true },
          ...(news?.items ?? []),
        ],
        initial: lastMain,
        news: news?.html,
        onSelect: (v) => {
          // The card's own buttons may be gone the next time; the page of all news has its place in the menu.
          if (v === 'news' || !v.startsWith('news')) lastMain = v;
        },
      });
      if (choice === 'news') await showMenu({ title: t('Nyheter', 'News'), side: true, hero: true, body: allNewsHtml(), items: [backItem(0)], cancel: 0 });
      else lastMain = choice;
      if (choice === 'settings') await showSettings(true);
      if (choice === 'controls') await showControls();
      if (choice === 'account') await showAccount();
    }
    if (choice === 'weekly') {
      for (let w; (w = await weeklyMenu()); ) {
        if ((tyre = await pickTyre(w.stage, w.weather, w.model))) {
          ({ model, stage: stageDef, weather } = w);
          weekly = w;
          break;
        }
      }
      if (weekly) {
        hideScenery();
        choice = 'stage';
        break;
      }
      choice = 'controls';
      continue;
    }
    if (choice === 'party') {
      // Straight here from a link, the picture is not shown yet.
      scenery();
      // A new player on a party link comes here without the main menu, so gets the welcome questions here.
      if (settings.firstVisit) await showWelcome();
      party = await partyMenu(careerPick, query.get('party'));
      if (party) {
        ({ model, stage: stageDef, weather } = party);
        // Everyone is waiting on the start line, so there is no going back from the tyres.
        while (!(tyre = await pickTyre(stageDef, weather, party.model, false, party.leg, party.championship)));
        hideScenery();
        choice = 'stage';
        break;
      }
      choice = 'controls';
      continue;
    }
    // Free driving picks a stage with the picture behind it.
    if (choice !== 'career' && choice !== 'resume' && choice !== 'stage') hideScenery();
    if (choice === 'career' || choice === 'resume') {
      const launch = await careerMenu(careerPick, careerShowCar, garagePhotos(renderer), gained, choice === 'resume', returning, returnToTest);
      returnToTest = false;
      returning = undefined;
      hideScenery();
      gained = 0;
      if (launch && 'loan' in launch) {
        model = launch.model;
        choice = 'test';
        testDrive = true;
        weather = 'clear';
        rememberDealer(launch.loan, location.pathname + (forceWebGL ? '?webgl' : ''));
        break;
      }
      if (launch) {
        ({ model, spec: entered, stage: stageDef, championship: champ, weather, tyre } = launch);
        invitation = launch.invitation;
        if (invitation) history.replaceState(null, '', location.pathname + '?karriar=0&inbjudan' + (forceWebGL ? '&webgl' : ''));
        careerMode = !champ && !invitation;
        choice = 'stage';
        break;
      }
      choice = 'controls';
      continue;
    }
    if (choice === 'stage') {
      // Browse free drive stages with arrows, including custom stages.
      const tiers = TIERS.filter((k) => tierUnlocked(loadCareer().career, k));
      const choose = (c: ChampionshipDef | undefined, stages: StageDef[], start?: StageDef) => stageBoardMenu(c, stages, tiers, freeChosen, start, [t('Fri körning', 'Free drive')]);
      // A player's own stage has the same page, on its own.
      const own = leftStage?.id ? leftStage : namedStage?.id && photoAt === null && !autopilotOn ? namedStage : undefined;
      if (!own && !namedStage) {
        const launch = await singleStageMenu(null, garagePhotos(renderer));
        if (!launch) {
          choice = 'controls';
          continue;
        }
        ({ model, spec: entered, stage: stageDef, weather, tyre } = launch);
        hideScenery();
        break;
      }
      const picked = own ? await choose(undefined, [own], leftStage) : namedStage;
      // A game stage named in the address has no page to go back to.
      leftStage = namedStage && !own ? undefined : (picked ?? undefined);
      namedStage = undefined;
      hideScenery();
      if (!picked) {
        choice = 'controls';
        continue;
      }
      stageDef = picked;
      weather = forcedWeather() ?? freeChosen.weather ?? rollWeather(stageDef, Math.random());
    }
    // The car selector before every start and the tyres after it; Tillbaka goes to the stage's page (the main menu without one) and the car selector respectively.
    let picked: CarModel | null;
    if (photoAt !== null || autopilotOn) model = CARS.find((m) => m.make().name.includes(query.get('car') ?? model.make().name)) ?? model;
    carRoom = query.has('testbana') || photoAt !== null || autopilotOn ? null : garage();
    // The test track keeps no times, so the player's own cars come with their parts, to try them out.
    const owned = choice === 'test' ? ownedModels(loadCareer().career) : [];
    const cars = CARS.map((m) => owned.find((o) => o.make().name === m.make().name) ?? m);
    while ((picked = carRoom ? await pickCar(renderer, cars, { locked: (m) => choice === 'test' && !freeCars().includes(m.make().name), room: carRoom }) : model)) {
      model = picked;
      if (choice === 'test') break;
      if (photoAt !== null) {
        tyre = bestTyre(stageDef, weather);
        break;
      }
      if ((tyre = await pickTyre(stageDef, weather, model, false, 0, null, carRoom))) break;
    }
    if (picked) break;
    carRoom?.close();
    carRoom = null;
    if (choice === 'stage' && leftStage) {
      scenery();
      continue;
    }
    choice = 'controls';
  }
  if (choice === 'test') stageDef = TEST_TRACK;
  // ?ljus=day|dawn|dusk|night (dev server only) lights the stage as at that time, to see a change in every light.
  const forcedLight = import.meta.env.DEV ? query.get('ljus') : null;
  if (forcedLight && forcedLight in LIGHTS) stageDef = { ...stageDef, light: forcedLight as keyof typeof LIGHTS };
  const photoBar = photoAt !== null && query.has('ramp');
  const mount = photoBar ? 'roof' : model.make().lightBar && champ?.damage?.lightBar !== 1 ? stageLights(stageDef) : 'off';
  const lightBar = mount !== 'off';
  carRoom?.close();
  releaseShowroom();
  // The slow-GPU tip (gpuNotice.ts) is for the menus only.
  document.body.classList.add('racing');
  // Removed after the first rendered frame, once the terrain is built and shaders compiled.
  // The stage card stays during loading, with what is being done right now above the progress bar.
  // The heading of the loading screen and pause menu: the rally above the stage, with progress in a championship or party.
  const stageHeading = stageTitle(stageDef, champ ? championshipById(champ.id)! : party?.championship ?? undefined, champ ? champ.leg : party?.championship ? party.leg : -1);
  const special = !!invitation || (!!champ && (isCup(champ.id) || champ.id === MASTERS.id));
  const rivalChoice = !special && !champ && !weekly && !party ? ghostChoice() : 'own';
  const spec = entered ?? raceSpec(model.make().name, levelsOf(model.make().name, { fitted: {} }));
  const tier = spec.tier;
  let best: StageRecord | null = special ? null : loadRecord(stageDef, tier);
  const driveHistory = loadCareer().career.history;
  let firstDrive = !best && !driveHistory?.some((entry) => entry.kind === 'stage' || entry.kind === 'championship');
  try {
    if (localStorage.getItem('rally.driven')) firstDrive = false;
  } catch {
    // When storage is unavailable, rely on the current record and history.
  }
  const device = touchCapable() && settings.touch !== false ? 'touch'
    : deviceInUse() === 'pad' ? 'pad' : 'keyboard';
  const event = champ ? championshipById(champ.id) : party?.championship;
  const firstDark = !!event && isFirstDark(event, champ?.leg ?? party!.leg);
  const tips = loadingTips(device, firstDrive, !!best?.ghost && !party && rivalChoice === 'own', firstDark);
  const tip = tips[Math.floor(Math.random() * tips.length)]!;
  // From the second stage on, how the championship stands before this one.
  const table = champ?.rivals && champ.leg > 0 ? standingsHtml(standings(champ.rivals, champ.times))
    : party?.championship && party.leg > 0 ? partyStandingsHtml(party.client, party.leg) : '';
  const loading = choice === 'test'
    // The test track has no picture of its own: the car's.
    ? showLoading(`${t('Laddar', 'Loading')}: ${tn(stageDef.name)}`, tip, '', '', carImage(model.make().name))
    : showLoading(stageHeading, tip, stagePreviewHtml(stageDef, true, weather), '', stageBackdrop(stageDef.name), table && `<div class="section"><h2>${t('Ställning', 'Standings')}</h2>${table}</div>`);
  let hideLoading: (() => void) | null = loading.hide;
  // The bar: the road to 5 %, the landscape (the bulk) to 80 %, then the car, the ghost and the graphics.
  await loading.status(t('Bygger vägen…', 'Building the road…'), 0.02);
  const started = performance.now();
  const carParams = model.make();
  if (tyre) carParams.tyre = tyre;
  const launchTune = prepareLaunch(carParams, stageDef, weather);
  await loadGround(stageDef.ground);
  const stage = new Stage(stageDef);
  stage.weather = weather;
  // ?fjarrland=av draws the made-up hills beyond the real ground on a stage that has far land.
  const far = query.get('fjarrland') === 'av' ? null : await loadFarLand(stageDef);
  const landscapeStart = performance.now();
  let groundEnd = landscapeStart;
  const cached = await terrain?.read(stageDef, !!far, query.get('terrangcache') === 'mark');
  const sceneryCached = !!cached?.ring;
  const landscape = cached ?? { ground: [] };
  const profile = query.has('byggtid') ? new StageProfile() : undefined;
  const steps = stageSteps(stage, undefined, undefined, far, landscape, profile);
  let built: IteratorResult<number, THREE.Group>;
  // Redrawn at most four times a second: every redraw waits for a frame, which would add up over the stage's tiles.
  let drawn = -Infinity;
  while (!(built = steps.next()).done) {
    // The final yield marks the boundary between the ground grid and the rest of the landscape.
    groundEnd = performance.now();
    if (groundEnd - drawn < 250) continue;
    const pct = Math.round(built.value * 100);
    await loading.status(t(`Bygger landskapet… ${pct} %`, `Building the landscape… ${pct}%`), 0.05 + 0.75 * built.value);
    drawn = performance.now();
  }
  const landscapeEnd = performance.now();
  if (!cached) void terrain?.write(stageDef, landscape).catch(() => {});
  const stageGroup = built.value;
  const sign = champ && rallyGate(stage, championshipById(champ.id)!);
  if (sign) stageGroup.add(sign);
  // Only a stage with a crowd fetches the spectators.
  const spots = crowdSpots(stage);
  const crowd = spots.length ? await import('./render/crowd') : null;
  if (crowd) stageGroup.add(crowd.buildCrowds(stage, spots));
  scene.add(stageGroup);
  // The same road has the same sky in free drive, championships and time trials.
  const rally = stage.def.id ? undefined : CHAMPIONSHIPS.find((c) => c.legs.includes(stage.def.name));
  const light = stageLight(stage.def, weather, rally?.id);
  const daylight = (stage.def.light ?? 'day') === 'day' && !stage.def.winter && (weather === 'clear' || weather === 'wetClear') ? uniform(1) : undefined;
  if (hemi instanceof SkyLight) hemi.shadeBy(stageGroup.userData.trees, stage, !!daylight, light.sunOffset);
  delete stageGroup.userData.trees; // tens of thousands, not needed again
  if (far) {
    camera.far = FAR_PLANE;
    camera.updateProjectionMatrix();
    hazeFarLand(scene, stageGroup);
  }
  const windmills = turbinesOf(stageDef);
  const turbines = windmills.length ? buildTurbines(windmills) : null;
  if (turbines) {
    scene.add(turbines.group);
    camera.far = Math.max(camera.far, TURBINE_FAR);
    camera.updateProjectionMatrix();
  }
  stageGroup.traverse((o) => {
    if (o.userData.groundDetail || o.userData.horizon) mirrorless(o, camera);
  });
  const cullTiles = tileCuller(stageGroup);
  const stones = new RoadStones(stage);
  scene.add(mirrorless(stones.mesh, camera));
  const leaves = new RoadLeaves(stage);
  scene.add(mirrorless(leaves.mesh, camera));
  applyLight(scene, hemi, sun, light);
  // The dark hides what the light bar reaches, so the fog must not; before applyWeather, so rain and fog still close in.
  const fog = scene.fog as THREE.Fog;
  // Only at night: the haze at dusk and dawn is lit by the sky, and no lamp thins it.
  if (lightBar && stage.def.light === 'night') fog.far = Math.max(fog.far, BAR_REACH + 20);
  // Half of foggy stages have the fog thicker in the dips (40–60 % of the road), and three dawns in ten have mist in
  // the dips (20–40 %) whatever the weather.
  const dips = forcedFogKind() ?? (weather === 'fog' ? Math.random() < 0.5 : stage.def.light === 'dawn' && Math.random() < 0.3);
  const fogTest = import.meta.env.DEV && query.has('fogTest');
  const coverage = weather === 'fog' ? 0.4 : 0.2;
  const layer = dips ? fogLayer(stage.ys, coverage + (fogTest ? 0.1 : 0.2 * Math.random())) : undefined;
  const volume = layer || weather === 'fog';
  applyWeather(scene, hemi, sun, weather, layer, stage.def.winter);
  if (daylight) {
    forestDay.value = 1;
    // The existing shadow maps limit the extra direct light to gaps in the canopy.
    sun.intensity *= 1.12;
  }
  setWind(weather);
  const glitter = stage.def.winter && light.headlights && weather === 'clear';
  const precipitation = weather === 'rain' || weather === 'snowfall' ? new Precipitation(weather, light.headlights) : glitter ? new Precipitation('glitter') : null;
  if (precipitation) scene.add(mirrorless(precipitation.mesh, camera));
  // One rainy stage in seven has a thunderstorm; after applyWeather so the flash starts from the dimmed light.
  const lightning = weather === 'rain' && (forcedLightning() || Math.random() < 1 / 7) ? new Lightning(stage.length, hemi) : null;
  // The lamps are always lit. Daytime rain and fog are dark enough that they also light the road and glow out into the picture as at dawn.
  // ?lampor (photo mode) does so in clear daylight too, with the high beam, for the pictures of the cars.
  const weatherLamps = (weather === 'rain' || weather === 'fog' || (photoAt !== null && query.has('lampor'))) && !light.headlights;
  const lampBloom = weatherLamps ? LIGHTS.dawn.bloom : light.bloom;
  // Bloom only on what glows by itself (the lamps' lenses), not on lit snow; none by day, where it would cost for nothing.
  const glow = lampBloom > 0 && !lite;
  // The wet ground mirrors what is on the screen, which needs every pixel's normal and how much of a mirror it is.
  const mirrors = wetness.value > 0;
  // Lakes and rivers mirror the far shore from the screen, which needs the same output.
  const water = !!(stage.lakes?.length || stage.lakeSurface.size || stage.streams.length || stage.courses.length);
  scenePass.setMRT(mrt({ output, ...(glow && { emissive }), velocity: motionOutput(), ...((mirrors || water) && { mirror: mirrorOutput() }) }));
  const cascade = sun.intensity >= SUN_OFF && renderer.shadowMap.enabled ? shaftLight(sun, camera, renderer) : undefined;
  const shadows = volume && renderer.shadowMap.enabled && !query.has('noFogShadows') ? new FogShadows(cascade) : undefined;
  const banks = volume ? new FogBanks(stage, layer, shadows) : undefined;
  const fogLog = import.meta.env.DEV && query.has('fogPerf') && shadows && banks && !lite
    ? (await import('./fogPerf')).fogPerf(renderer, banks.settings, stage.def.name, model.make().name, weather)
    : null;
  const picture = realPicture(scenePass, camera, sunStrength.value > 0 && cascade ? cascade : null, mirrors, water, banks, daylight, budget);
  if (glow) budget.lamps = bloom(scenePass.getTextureNode('emissive'), lampBloom, 0.5, 0);
  const finished = finish(budget.lamps ? picture.add(budget.lamps) : picture);
  pipeline.outputNode = stage.def.light === 'night' ? nightTones(finished) : finished;
  pipeline.needsUpdate = true;
  const effectTimer = timing ? (await import('./effectTimes')).effectTimes(renderer, budget.effects!, sun, stageGroup) : null;
  const barriers = new Barriers(stage);
  const barrierMeshes = buildBarriers(barriers, stageGroup);
  scene.add(barrierMeshes.group);
  /** ?hinder (dev server only): the obstacle editor flies the camera, and the car stays parked. */
  const editor = import.meta.env.DEV && query.has('hinder') ? (await import('./hazardEditor')).hazardEditor(stage, scene, camera, renderer.domElement, photoAt ?? 0) : null;

  await loading.status(t('Hämtar bilen…', 'Fetching the car…'), 0.82);
  await loadCarModel(model);
  const car = new Car(carParams, stage, await launchTune);
  car.params.lightBar = lightBar;
  car.lightMount = mount;
  let beams: Beams = photoAt !== null && query.has('lampor') ? 'high' : startBeams(stage.def.light, weather, mount);
  // Neither assist is offered: the caster (set per frame from the steering source) is what makes keys drivable.
  car.assists.steerAssist = 0;
  car.assists.tc = false;
  const carMesh = new CarMesh(car, model);
  const reflectionExclusions = [...carMesh.wheels, carMesh.fallen];
  carMesh.addTo(scene);
  // Until the stage is left: a restart keeps what the player has switched to.
  const setBeams = (b: Beams) => {
    beams = b;
    // The mesh keeps the mounted lights, lit or not.
    car.params.lightBar = b === 'bar';
  };
  setBeams(beams);
  // ?dirt=1.5 (dev server only) starts dirty, as after that much driving on the stage (CarMesh.soil).
  if (import.meta.env.DEV && query.has('dirt')) carMesh.soil(Number(query.get('dirt')), stage.def.winter ? 'snow' : 'gravel', wetRoad(weather));
  if (import.meta.env.DEV && query.has('perflogs')) {
    trace = (await import('./perfLog')).perfLog(renderer, stage.def.name, car.params.name, weather);
  }
  const controls = new Controls();
  const winterKeys = !autopilotOn && photoAt === null && applyWinterKeyboardDefaults(stage.def, car, controls);
  const gravelSteering = !autopilotOn && photoAt === null ? gravelKeyboardSteering(stage, car) : undefined;
  const keyboardPreset = winterKeys ? 'rwd-snow-v1' : gravelSteering?.preset;
  const log = driveLog({ slushVariant: car.slushPhysics ? 'common-F' : undefined, keyboardPreset, car: car.params.name, tyre: car.params.tyre, frontShare: car.params.frontShare, mass: car.params.mass, upgrades: entered?.parts ?? (stageDef === TEST_TRACK ? fittedLevels(loadCareer().career, car.params.name) : null), stage: stage.def.name, weather });
  // Dry daylight needs lit lenses, but no projected beams, spill lights or bloom.
  const headlights = light.headlights || weatherLamps || lightBar ? new Headlights(stage.def.winter) : null;
  if (headlights) scene.add(headlights.group);
  if (!headlights) carMesh.dropTailGlow();
  const dust = new Dust();
  scene.add(mirrorless(dust.mesh, camera));
  const marks = new TyreMarks();
  scene.add(marks.mesh);
  const snowDents = new SnowDents(scene, (x, z) => stage.groundAt(x, z));
  // What falls lands on the snow as it lies now.
  dust.dented = (x, z) => snowDents.heightAt(x, z);
  carMesh.groundAt = (x, z) => snowDents.heightAt(x, z) ?? stage.heightAt(x, z);
  const sparks = new Sparks(stage.props);
  scene.add(mirrorless(sparks.mesh, camera));
  const debug = new DebugVectors();
  scene.add(debug.lines);
  const view = { vectors: false }; // the F3/GUI toggle, independent of F1 debug mode

  const keyboardLimit = keySpinLimit(car.params.frontShare);
  const touch = new TouchControls();
  controls.touch = touch;
  touch.enable(touchCapable() && settings.touch === true, settings.touchSteer);
  /** Whether there is no question about touch controls left to ask; the countdown waits for the answer. */
  let touchAsked = photoAt !== null || !touchCapable() || settings.touch !== null;
  /** Asked once the stage is on screen, the first time on a touch screen; the answer is kept and can be changed in Settings. */
  const askTouch = async () => {
    const c = await showMenu<SteerMode | 'off'>({
      title: t('Touchkontroller?', 'Touch controls?'),
      body: t(
        'Vill du köra med kontroller på skärmen? Håll telefonen på sidan: höger tumme gasar uppåt och bromsar nedåt, och ett tryck mitt på skärmen drar handbromsen. Styr med vänster tumme åt sidorna, eller genom att vrida telefonen som en ratt. Det går att ändra under Inställningar.',
        'Do you want to drive with on-screen controls? Hold the phone on its side: the right thumb pushes up for throttle and down to brake, and a touch in the middle of the screen pulls the handbrake. Steer with the left thumb sideways, or by turning the phone like a steering wheel. You can change it in Settings.',
      ),
      items: [
        { label: t('Ja, styr med tummen', 'Yes, steer with the thumb'), value: 'slider' },
        { label: t('Ja, styr genom att luta telefonen', 'Yes, steer by tilting the phone'), value: 'tilt' },
        { label: t('Nej, tangentbord eller handkontroll', 'No, keyboard or gamepad'), value: 'off' },
      ],
    });
    const on = c !== 'off';
    settings.touch = on;
    if (on) settings.touchSteer = c;
    touch.enable(on, settings.touchSteer);
    // First, while still inside the tap where the browser allows it (iOS); otherwise a button on the screen asks.
    if (c === 'tilt') void requestTilt();
    if (on) TouchControls.goFullscreen();
    touchAsked = true;
  };
  const hud = new Hud();
  const sound = new Sound(stage.def.winter || stage.surfaces.includes('snow'));
  sound.prepareExhaust(car.params.name);

  type Spawn = { x: number; z: number; heading: number; speed: number };
  const spawns: Record<string, Spawn> = { start: { ...stage.poseAt(START_S - 8), speed: 0 } };
  const places: [string, string][] = [[t('Etappstart', 'Stage start'), 'start']];
  // A jump to where each further surface begins, at 15 m/s.
  for (const surf of new Set(stage.surfaces)) {
    const i = stage.surfaces.indexOf(surf);
    if (i < START_S) continue;
    spawns[surf] = { ...stage.poseAt(Math.max(START_S, i - 30)), speed: 15 };
    places.push([`${tn(SURFACES[surf].name)} (15 m/s)`, surf]);
  }
  let spawn = photoAt === null ? spawns.start! : { ...stage.poseAt(photoAt), speed: 0 };
  /** No countdown: the car is placed to be looked at, not to start a run. */
  let photo = photoAt !== null;
  /** The fixed camera's offset from the car and where it looks, in the car's frame; null = the driving camera. */
  let photoCam = photo && query.has('cam') ? query.get('cam')!.split(',').map(Number) : null;
  const timer = new StageTimer(START_S, stage.finish);
  /** The drivers starting before you in the championship, and their times on the stage. */
  const field = champ ? aheadOnRoad(champ) : [];
  const targets = champ && splitTargets(champ, weather, field, best, timer.splitAt.length);
  let seenSplit = 0;
  /** The best time before the latest run, to show the difference at the finish. */
  let previousBest: StageRecord | null = null;
  let resultSaved = false;
  /** The damage at the finish; whatever happens afterwards doesn't count. */
  let damageAtFinish: CarDamage | null = null;
  // None on the test track, where the driver picks the way.
  const gripAt = (s: number) => car.surfaceGrip(stage.surfaces[Math.max(0, Math.min(stage.surfaces.length - 1, Math.floor(s)))]!);
  const caller = new NoteCaller(stage.def.loop ? [] : generateNotes(stage, START_S, stage.finish, true), gripAt, stage);
  const codriver = new CoDriver(active => sound.focusNotes(active));
  /** Nothing it drives is saved, synced or paid. */
  // Leave braking and cornering margin when comparing the same drive in different weather.
  const steady = import.meta.env.DEV && query.get('autopilot') === 'steady';
  const autopilot = autopilotOn ? new ProfileDriver(stage, car, steady
    ? { ...SORA_PROFILES.Grinsbol!, mu: 0.47, brake: 3.1 }
    : undefined) : null;
  // With the assists it was tuned with (the physics tests' car), which the player's car drives without.
  if (autopilot) Object.assign(car.assists, { steerAssist: 1, tc: true });
  // The whole special stages record at 10 Hz, so a slow 25 km run still fits the account's value limit.
  const recorder = new GhostRecorder(stageDef.legs ? 10 : 20);
  let ghostMesh = buildGhostMesh(car.params);
  scene.add(ghostMesh);
  /**
   * A single stage in the career or free drive races the ghost chosen on its screen: the own best, or a run from the stage's
   * leaderboard in the car's class (null until fetched, and when there is none: then the own best).
   */
  const fromBoard = rivalChoice === 'ahead' || rivalChoice === 'top';
  let rival: BoardGhost | null = null;
  const fetchRival = () => {
    const key = boardKey(stage.def, tier);
    return !fromBoard || !key ? Promise.resolve(null) : boardGhost({ key, ahead: rivalChoice === 'ahead', time: best?.time });
  };
  /** Races `g` from now on, in the shape of its own car. */
  const setRival = (g: BoardGhost | null) => {
    rival = g;
    const params = (g && CARS.find((m) => m.make().name === currentCarName(g.car))?.make()) ?? car.params;
    scene.remove(ghostMesh);
    ghostMesh.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      o.geometry.dispose();
      (o.material as THREE.Material).dispose();
    });
    ghostMesh = buildGhostMesh(params);
    scene.add(ghostMesh);
  };
  /** Whether this run counts for the stage's leaderboard: never in free drive, whose tuning panel changes the car. */
  const counts = !special && (careerMode || !!champ || !!weekly || !!party) && !stage.def.id && !autopilot;
  /** What became of the latest run on the leaderboard, for the finish screen. */
  let submitted: Promise<Submitted> | null = null;
  // In a party the friends are the ghosts, and Ghost av hides it; the own record's ghost is still a G away.
  let showGhost = !party && rivalChoice !== 'off';
  const leadersEl = document.getElementById('leaders')!;
  // The stage line starts below the clock, which grows with a championship's or party's times at each split. Its top is in
  // the HUD's zoomed pixels, the clock's bottom in the window's.
  const timerEl = document.getElementById('timer')!;
  new ResizeObserver(() => (leadersEl.style.top = `${Math.max(200, timerEl.getBoundingClientRect().bottom / hudScale() + 16)}px`)).observe(timerEl);
  const race = party ? new PartyRace(party.client, party.leg, scene, car.params, stage.finish, timer.splitAt) : null;
  if (race) race.onClosing = () => sound.startBeep(3);
  /** Gave up the party stage from the pause menu; the car stays where it is. */
  let retired = false;
  // The co-driver keeps quiet on the start line until the driver first touches the throttle.
  let rolling = false;
  /** false = the camera jumps straight to the car next frame instead of gliding there. */
  let camInit = false;
  const vibration = new ChaseVibration();
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  /** How hard the last hit still shakes the view, 0–1, and for how long it has. */
  let jolt = 0;
  let joltFor = 0;
  /** Time since the finish and whether the finish screen is shown. */
  let finishedFor = 0;
  let finishShown = false;
  /**
   * How fast the simulation runs: 1, then eased to 0 right after the finish, so the car slows to a standstill in slow
   * motion a few metres past the line (wherever it is, in the air too) instead of needing road to brake on.
   */
  let slow = 1;
  /** The angle around the car when the camera circles after the finish; null = normal camera. */
  let orbit: number | null = null;
  /** Solo stages count down from 3 with the car held on the start line, so a slope can't roll it through the start. */
  const countdownEl = document.getElementById('party')!;
  /** When the countdown reaches 0 (rAF time); null = not started yet: it starts once the intro pan is done and the window has focus. */
  let goAt: number | null = null;
  /** A pause on the line before the countdown, so the driver can settle after the intro pan. */
  const COUNT_DELAY_MS = 1000;
  /** The number or GO last shown, to beep once for each. */
  let lastCount = '';
  /** Seconds the car is still held after R: getting back on the road costs more than braking for the corner would have. */
  const RECOVER_HOLD = 5;
  let holdLeft = 0;
  /** When the picture was frozen for a screenshot (rAF time); null = it isn't. */
  let frozenAt: number | null = null;
  const cancelCountdown = () => {
    if (frozenAt !== null || goAt === null || performance.now() >= goAt) return;
    goAt = null;
    countdownEl.innerHTML = '';
  };
  // Losing focus mid-countdown starts it over, so nobody is sent off while looking elsewhere.
  addEventListener('blur', cancelCountdown);
  const place = (s: Spawn, keepDamage: boolean) => {
    camInit = false;
    finishedFor = 0;
    finishShown = false;
    slow = 1;
    sound.setVolume(1);
    orbit = null;
    spawn = s;
    sound.resetDrivingSounds();
    vibration.reset();
    car.reset(s.x, s.z, s.heading, s.speed, keepDamage);
    // A new run starts with cold brakes; recover (R) keeps their heat.
    car.brakeTemp = BRAKE_AMBIENT;
    barriers.reset();
    snowDents.reset();
    timer.reset();
    recorder.reset();
    lightning?.reset();
    codriver.stop();
    caller.seek(stage.project(s.x, s.z).s);
    rolling = s.speed > 0;
    // A party has the room's countdown; a loop and a flying spawn have no start to hold the car at.
    goAt = race || stage.def.loop || s.speed > 0 || photo ? 0 : null;
    resultSaved = false;
    damageAtFinish = null;
    holdLeft = 0;
  };
  // On the stage R puts the car back on the road where it is and holds it there a while, and the clock keeps running.
  const recover = () => {
    // Only against the clock: before the start and on the loop there is nothing to gain.
    if (timer.state === 'running') holdLeft = RECOVER_HOLD;
    const p = stage.poseAt(stage.project(car.pos.x, car.pos.z).s);
    sound.resetDrivingSounds();
    vibration.reset();
    car.reset(p.x, p.z, p.heading, 0, true);
    camInit = false;
    codriver.stop();
    caller.seek(stage.project(p.x, p.z).s);
  };
  const repair = () => {
    for (const k of Object.keys(car.damage) as (keyof typeof car.damage)[]) car.damage[k] = 0;
    car.wheels.forEach((w) => (w.damage = 0));
    car.drivetrain.powerFactor = 1;
    car.lamps = [0, 0];
    car.glass = [0, 0, 0, 0];
    car.lightBarDamage = 0;
    carMesh.repair();
    car.wingLost = false;
  };
  place(spawn, false);
  // The championship's damage carries over from the previous stage, with the hits that made its dents.
  const readDamage = (): CarDamage => ({ body: { ...car.damage }, wheels: car.wheels.map((w) => w.damage), powerFactor: car.drivetrain.powerFactor, lamps: [...car.lamps], glass: carMesh.glassDamage(), lightBar: car.lightBarDamage, lost: carMesh.lost(), bumperClips: carMesh.bumperClips(), hits: carMesh.hitLog() });
  if (champ?.damage) {
    car.lightBarDamage = champ.damage.lightBar ?? 0;
    Object.assign(car.damage, champ.damage.body);
    car.wheels.forEach((w, i) => (w.damage = champ!.damage!.wheels[i] ?? 0));
    car.drivetrain.powerFactor = champ.damage.powerFactor;
    if (champ.damage.lamps) car.lamps = [...champ.damage.lamps];
    carMesh.dentFrom(champ.damage.body, champ.damage.lost, champ.damage.hits, champ.damage.glass);
    car.wingLost = carMesh.wingLost();
  }
  // The tuning panel changes grip and brakes and repairs the car, so it is left out when something is competed for.
  if (!careerMode && !champ && !weekly && !party && !testDrive && !invitation) {
    createGui(car, places, {
      teleport: (name) => place(spawns[name]!, true),
      repair,
    }, view);
  }

  let camMode = Math.max(0, CAMERAS.indexOf(readCamera() as (typeof CAMERAS)[number]));
  const camPos = new THREE.Vector3();
  const camLook = new THREE.Vector3();
  /** The car's position last frame, for the tight camera mode and the finish camera. */
  const camCar = new THREE.Vector3();
  const chaseHeight = new ChaseHeight();
  const tmpDir = new THREE.Vector3();
  const tmpV = new THREE.Vector3();
  const tmpUp = new THREE.Vector3();
  /** How far to the right of the car the finish camera looks; glides in from 0 so the image doesn't jump. */
  let lookShift = 0;
  /** Seconds since the finish camera took over, capped at 1: its glide eases in over that time. */
  let finishEase = 0;

  /** How far the held look keys have turned the view from straight ahead (rad, positive = left), eased so it swings. */
  let lookYaw = 0;
  const updateCamera = (dt: number) => {
    const lookWant = controls.down('lookBehind') ? Math.PI : controls.down('lookLeft') ? Math.PI / 2 : controls.down('lookRight') ? -Math.PI / 2 : 0;
    lookYaw += (lookWant - lookYaw) * (1 - Math.exp(-dt * 10));
    if (editor) {
      editor.update(dt);
      return;
    }
    const mode = CAMERAS[camMode]!;
    const chase = CHASE[mode];
    const fwd = tmpDir.set(0, 0, 1).applyQuaternion(car.quat);
    fwd.y = 0;
    fwd.normalize();
    if (photoCam) {
      const [x = 0, y = 2, z = -6, lx = 0, ly = 0.5, lz = 0, fov = 55] = photoCam;
      camera.position.copy(tmpV.set(x, y, z).applyQuaternion(car.quat).add(car.pos));
      // Straight down has no "up" of its own: the top of the picture is then the way the car points.
      camera.up.copy(x === lx && z === lz ? fwd : tmpV.set(0, 1, 0));
      camera.lookAt(tmpV.set(lx, ly, lz).applyQuaternion(car.quat).add(car.pos));
      camera.fov = fov;
    } else if (finishShown) {
      // Start where the camera is (whatever the camera mode), glide out onto the circle and spin slowly.
      if (orbit === null) {
        // Continue from exactly the same image: the look-at point along the camera's current line of sight.
        camPos.copy(camera.position);
        camLook.copy(camPos).addScaledVector(camera.getWorldDirection(tmpV), camPos.distanceTo(car.pos));
        orbit = Math.atan2(camPos.x - car.pos.x, camPos.z - car.pos.z);
        lookShift = 0;
        finishEase = 0;
      }
      // Ride along with a car that is still rolling, as the close chase camera does, so the speed doesn't jump.
      const moved = tmpDir.subVectors(car.pos, camCar);
      camPos.add(moved);
      camLook.add(moved);
      // The glide starts from rest and reaches full pace after a second, instead of starting at full speed.
      finishEase = Math.min(1, finishEase + dt);
      const ease = finishEase * finishEase * (3 - 2 * finishEase);
      orbit += dt * 0.25 * ease;
      const want = tmpV.set(car.pos.x + Math.sin(orbit) * 7.5, car.pos.y + 2.2, car.pos.z + Math.cos(orbit) * 7.5);
      camPos.lerp(want, 1 - Math.exp(-dt * 2 * ease));
      camLook.lerp(car.pos, 1 - Math.exp(-dt * 3 * ease));
      camera.position.copy(camPos);
      camera.up.set(0, 1, 0);
      // Look a little to the right of the car so it ends up left of the result panel.
      lookShift += (2.2 - lookShift) * (1 - Math.exp(-dt * 2 * ease));
      const right = tmpDir.subVectors(camLook, camPos).cross(camera.up).normalize();
      camera.lookAt(tmpV.copy(camLook).addScaledVector(right, lookShift));
      camera.fov += (50 - camera.fov) * (1 - Math.exp(-dt * 2 * ease));
    } else if (chase) {
      // Blend the car's heading with the direction of travel so slides show clearly.
      if (car.speed > 6) {
        tmpV.copy(car.vel);
        tmpV.y = 0;
        tmpV.normalize();
        fwd.lerp(tmpV, 0.45).normalize();
      }
      fwd.applyAxisAngle(tmpUp.set(0, 1, 0), lookYaw);
      // At speed the view widens and the camera shakes a little; it doesn't pull back, since that shrinks the sense of speed.
      const fast = Math.min(1, car.speed / 40);
      // How far the road drops over the next 15 m (0 uphill, capped so a crest or a jump doesn't swing the view):
      // downhill the camera rises and looks down along the slope so the road ahead stays in view.
      const ground = stage.heightAt(car.pos.x, car.pos.z);
      const drop = Math.min(4, Math.max(0, ground - stage.heightAt(car.pos.x + fwd.x * 15, car.pos.z + fwd.z * 15)));
      const wantPos = tmpV.copy(car.pos).addScaledVector(fwd, -chase.back);
      // Never below the ground behind the car, e.g. in a dip or heading up towards a crest.
      const floorY = stage.heightAt(wantPos.x, wantPos.z) + 0.9;
      wantPos.y = Math.max(car.pos.y + chase.up + drop * 0.25, floorY);
      const lookX = car.pos.x + fwd.x * 5;
      const lookZ = car.pos.z + fwd.z * 5;
      const lookY = car.pos.y + 0.5 - drop * 0.5;
      let heightOffset = 0;
      if (!camInit) {
        chaseHeight.reset();
        camPos.copy(wantPos);
        camLook.set(lookX, lookY, lookZ);
        camInit = true;
      } else if (chase.tight) {
        const moved = tmpDir.subVectors(car.pos, camCar);
        camPos.add(moved);
        camLook.add(moved);
        heightOffset = chaseHeight.update(moved.y, dt);
      }
      camPos.lerp(wantPos, 1 - Math.exp(-dt * 5));
      camLook.lerp(tmpV.set(lookX, lookY, lookZ), 1 - Math.exp(-dt * 9));
      // Translate eye and aim together so suspension motion doesn't pitch the horizon.
      if (chase.tight) heightOffset = Math.max(heightOffset, Math.min(0, floorY - camPos.y));
      camera.position.copy(camPos);
      camera.position.y += heightOffset;
      camera.up.set(0, 1, 0);
      if (!reducedMotion.matches) {
        camera.position.y += vibration.y * slow;
        camera.position.x += vibration.x * slow;
      }
      camera.lookAt(camLook.x, camLook.y + heightOffset, camLook.z);
      camera.fov = 58 + fast * 16;
    } else if (mode === 'motorhuv') {
      camera.position.copy(tmpV.set(0, 0.55, 1.5).applyQuaternion(car.quat).add(car.pos));
      camera.up.set(0, 1, 0).applyQuaternion(car.quat);
      camera.lookAt(tmpV.set(Math.sin(lookYaw) * 12, 0.5, Math.cos(lookYaw) * 12).applyQuaternion(car.quat).add(car.pos));
      camera.fov = 70;
    } else if (mode === 'förarvy') {
      camera.position.copy(tmpV.copy(carMesh.eye).applyQuaternion(car.quat).add(car.pos));
      camera.up.set(0, 1, 0);
      camera.lookAt(tmpV.set(Math.sin(lookYaw) * 12, carMesh.eye.y - 0.07, Math.cos(lookYaw) * 12).applyQuaternion(car.quat).add(car.pos));
      camera.fov = 75;
    } else if (mode === 'sidovy (skador)') {
      camera.position.copy(tmpV.set(5.0, 1.5, 0.8).applyQuaternion(car.quat).add(car.pos));
      camera.up.set(0, 1, 0);
      camera.lookAt(tmpV.set(0, 0.1, 1.0).applyQuaternion(car.quat).add(car.pos));
      camera.fov = 55;
    } else {
      camera.position.set(car.pos.x, car.pos.y + 32, car.pos.z - 0.01);
      camera.up.copy(fwd);
      camera.lookAt(car.pos);
      camera.fov = 50;
    }
    // A hit shakes the view for half a second, in every camera: without it the picture shows the car bounce off but not
    // the blow. Up and down, half as much sideways, and a little about the line of sight.
    if (jolt > 0.002) {
      joltFor += dt;
      camera.translateY(Math.sin(joltFor * 82) * jolt * JOLT.shift);
      camera.translateX(Math.sin(joltFor * 61) * jolt * JOLT.shift * 0.5);
      camera.rotateZ(Math.sin(joltFor * 71) * jolt * JOLT.roll);
      jolt *= Math.exp(-dt * JOLT.fade);
    }
    camCar.copy(car.pos);
    camera.updateProjectionMatrix();
  };

  /** How far the pan before the start has come, 0–1. The HUD is hidden until it is done. Only the first start has one. */
  let intro = photo ? 1 : 0;
  /** Set by the first throttle press: the pan then finishes at full speed even if the pedal is released. */
  let introHurry = false;
  document.body.classList.toggle('intro', !photo || !!photoCam || !!editor);
  /** `__photo(at, [x, y, z])` from the console: ?at and ?cam without a reload. */
  const movePhoto = (at: number, cam: number[] | null = null) => {
    photo = true;
    photoCam = cam;
    intro = 1;
    document.body.classList.toggle('intro', !!cam);
    place({ ...stage.poseAt(at), speed: 0 }, true);
  };
  if (import.meta.env.DEV) Object.assign(window, { __photo: movePhoto });
  if (fogTest && banks && layer) {
    const test: FogPreview = {
      settings: banks.settings,
      nextDip: (at) => {
        // Stop on the approach so the bank is visible ahead of the car.
        for (let i = 65; i < stage.finish; i++) {
          const s = Math.floor(at + i) % Math.floor(stage.finish);
          if (stage.ys[s]! < layer.level(s) && stage.ys[s - 1]! >= layer.level(s - 1)) return Math.max(0, s - 45);
        }
        return 0;
      },
      length: Math.floor(stage.finish),
      stages: [...STAGES, ...FULL_STAGES].map((s) => s.name),
      compare: (previous: boolean) => {
        banks.enabled = !previous;
        followFog(previous ? layer : undefined, photoAt ?? 0);
      },
      move: movePhoto,
    };
    window.frameElement?.dispatchEvent(new CustomEvent('fog-ready', { detail: test }));
  }
  const endQuat = new THREE.Quaternion();
  /** Moves the camera updateCamera has just placed back along the pan, so it ends exactly there in every camera mode. */
  const sweepIntro = () => {
    const k = intro * intro * (3 - 2 * intro);
    const rest = 1 - k;
    endQuat.copy(camera.quaternion);
    const end = tmpV.subVectors(camera.position, car.pos);
    const endAngle = Math.atan2(end.x, end.z);
    const nose = tmpDir.set(0, 0, 1).applyQuaternion(car.quat);
    const turn = Math.atan2(-nose.x, -nose.z) + INTRO.angle - endAngle;
    // The short way round to where the driving camera is, behind the car or inside it.
    const angle = endAngle + Math.atan2(Math.sin(turn), Math.cos(turn)) * rest;
    const radius = Math.hypot(end.x, end.z) * k + INTRO.radius * rest;
    camera.position.set(Math.sin(angle) * radius, end.y * k + INTRO.height * rest, Math.cos(angle) * radius).add(car.pos);
    camera.position.y = Math.max(camera.position.y, stage.heightAt(camera.position.x, camera.position.z) + 0.9 * rest);
    camera.up.set(0, 1, 0);
    camera.lookAt(car.pos);
    camera.quaternion.slerp(endQuat, k);
    camera.fov = 50 * rest + camera.fov * k;
    camera.updateProjectionMatrix();
  };

  addEventListener('resize', () => {
    renderer.setSize(innerWidth, innerHeight);
    camera.aspect = innerWidth / innerHeight;
    camera.updateProjectionMatrix();
  });
  // The viewport can change without a resize event (embedded panes, zoom, some fullscreen toggles); <html> is 100% high, so it tracks the viewport.
  new ResizeObserver(() => dispatchEvent(new Event('resize'))).observe(document.documentElement);

  const restart = () => {
    // A better record may have come from another device since the last run.
    best = special ? null : loadRecord(stage.def, tier);
    // Beaten the one just ahead: the next one up, once it has come and if the run hasn't started.
    if (rivalChoice === 'ahead' && rival && best && best.time < rival.time) void fetchRival().then((g) => g && timer.state === 'ready' && setRival(g));
    repair();
    carMesh.soil(0, 'gravel', false);
    place(spawns.start!, true);
  };

  // Changing world while driving isn't supported; the main menu reloads the page.
  const goToMainMenu = () => void (location.href = location.pathname + (forceWebGL ? '?webgl' : ''));
  const goToCareer = (prize = 0, toTest = false) => void (location.href = `${location.pathname}?karriar=${prize}${toTest ? '&inbjudan' : ''}${forceWebGL ? '&webgl' : ''}`);
  const goToNextLeg = (t: TyreType) => void (location.href = `${location.pathname}?mastarskap=${t}${forceWebGL ? '&webgl' : ''}`);

  /** The prize money from the latest run, for the finish screen. */
  let prizeHtml = '';
  /** What the factory test just won paid, for the career menu. */
  let testPrize = 0;
  /** The leaderboard after the latest weekly challenge run was submitted. */
  let weeklyResult: Promise<WeeklyResult> | null = null;
  /** On to the party's next stage; the reload rejoins the room (see partyMenu). */
  const goToParty = (code: string) => void (location.href = `${location.pathname}?party=${code}${forceWebGL ? '&webgl' : ''}`);
  /** The party championship's end is counted in the career once, though its final standings may be shown again. */
  let partyCounted = false;
  /**
   * The party stage's finish: the times so far, updated as the others come in; then the stage result with the
   * standings and, for the host, the next stage; after the last stage the final standings, and from them back
   * to the room's lobby for another round.
   */
  const showPartyFinish = async (race: PartyRace) => {
    const stages = race.room.config!.stages.length;
    const title = tn(party!.championship?.name ?? stageDef.name);
    for (;;) {
      if (race.moved) return goToParty(race.client.code);
      const { phase } = race.room;
      const over = race.over;
      const final = phase === 'final';
      const host = race.isHost;
      // Redrawn when the stage ends, the room goes on, or this player becomes the host. The final standings stay
      // as they are until a new round starts from the lobby.
      const changed = new Promise<'redraw'>((resolve) => {
        race.onRoom = () => {
          const el = document.getElementById('party-results');
          if (el) el.innerHTML = race.resultsHtml();
          const now = race.room.phase;
          if (final ? now !== 'final' && now !== 'lobby' : race.over !== over || race.moved || race.isHost !== host || now !== phase) resolve('redraw');
        };
      });
      const own = timer.state === 'finished' ? resultHtml(timer, previousBest) : retired ? `<div>${t('Du bröt etappen.', 'You retired from the stage.')}</div>` : `<div>${t('Du hann inte i mål i tid.', "You didn't make it to the finish in time.")}</div>`;
      const place = race.place;
      if (final) {
        // A party championship driven to the end counts once in the career, whatever the place.
        if (party!.championship && !partyCounted && timer.state === 'finished') {
          partyCounted = true;
          void recordOutside(null, 'parties');
        }
        // A screen of its own, as at the end of a championship in the career.
        document.body.classList.add('final-results');
        applause();
        if (place === 1 && race.room.players.length > 1) confetti();
      }
      const c = await showMenu<'leave' | 'next' | 'room' | 'redraw'>({
        title: final ? title : over ? t(`Etapp ${race.leg + 1} av ${stages}`, `Stage ${race.leg + 1} of ${stages}`) : timer.state === 'finished' ? t('Mål', 'Finish') : retired ? t('Bröt', 'Retired') : t('Tiden ute', 'Out of time'),
        subtitle: final ? t('Slutresultat', 'Final result') : over ? tn(stageDef.name) : undefined,
        side: true,
        hero: true,
        body: final
          ? `${placingHtml(place, race.room.players.length, t('Du kom', 'You finished'), t('Du vann!', 'You won!'))}${stages > 1 ? race.standingsHtml() : race.resultsHtml()}`
          : `${own}${over ? '' : `<div>${t('Väntar på de andra…', 'Waiting for the others…')}</div>`}<div id="party-results">${race.resultsHtml()}</div>${over && !host ? `<div>${t('Värden startar nästa etapp.', 'The host starts the next stage.')}</div>` : ''}`,
        aside: over && !final && stages > 1 ? `<h1>${t('Ställning', 'Standings')}</h1><div class="subtitle">${t(`efter ${race.leg + 1} av ${stages} etapper`, `after ${race.leg + 1} of ${stages} stages`)}</div><div class="body">${race.standingsHtml()}</div>` : undefined,
        items: [
          ...(over && !final && host
            ? [{ label: t('Nästa etapp', 'Next stage'), value: 'next' as const, denied: () => (race.nextInMs > 0 ? t(`Alla ser resultatet ${Math.ceil(race.nextInMs / 1000)} s till`, `Everyone sees the result for ${Math.ceil(race.nextInMs / 1000)} s more`) : false) }]
            : []),
          ...(final ? [{ label: t('Till rummet', 'Back to the room'), detail: t('kör mer med samma gäng', 'drive more with the same crowd'), value: 'room' as const }] : []),
          { label: t('Lämna rummet', 'Leave the room'), value: 'leave' as const, confirm: () => t('Lämna rummet?', 'Leave the room?') },
        ],
        until: changed,
      });
      document.body.classList.remove('final-results');
      if (c === 'next') race.next();
      // The reload lands in the room's lobby (see lobby() in party/menus.ts), or in the round already started from it.
      if (c === 'room' || (final && c === 'redraw')) return goToParty(race.client.code);
      if (c === 'leave') {
        race.leave();
        return goToMainMenu();
      }
    }
  };
  const showFinish = async () => {
    releaseNotices();
    if (race) return showPartyFinish(race);
    if (invitation) {
      const again = await testResultMenu(invitation.id, prizeHtml);
      return goToCareer(testPrize, again);
    }
    if (champ) {
      const next = await championshipLegDone(champ, timer.time, resultHtml(timer, previousBest, !special), !special && !previousBest, damageAtFinish ?? readDamage(), (d) => {
        // The turntable takes over the renderer, so the stage's sound would hang on its last frame. Every way out reloads the page.
        sound.close();
        return showCar(model, d, stageDef);
      });
      return 'tyre' in next ? goToNextLeg(next.tyre) : goToCareer(next.prize);
    }
    const finishMenu = showMenu<'again' | 'career' | 'menu'>({
      title: `<span class="rally-name">${tn(stageDef.name)}</span><span class="rally-leg"><span class="chip">${t('Mål', 'Finish')}</span>${model.make().name}</span>`,
      side: true,
      hero: true,
      body: resultHtml(timer, previousBest) + prizeHtml + (weeklyResult ? RUN_RESULT_PENDING : submitted ? BOARD_RESULT_PENDING : ''),
      items: [
        { label: t('Kör igen', 'Drive again'), value: 'again' },
        ...(careerMode ? [{ label: t('Till karriären', 'To the career'), value: 'career' as const }] : []),
        { label: t('Huvudmeny', 'Main menu'), value: 'menu' },
      ],
    });
    if (weeklyResult) showRunResult(document.querySelector('#menu .body'), weeklyResult, timer.time);
    else if (submitted) showBoardResult(document.querySelector('#menu .body'), submitted);
    const c = await finishMenu;
    if (c === 'menu') return goToMainMenu();
    if (c === 'career') return goToCareer();
    restart();
  };

  const stageCard = choice === 'test' ? undefined : stagePreviewHtml(stageDef, true, weather);

  let paused = false;
  /** Frames for the anti-aliasing to settle on a still picture. */
  const SETTLE = upscale ? 40 : 12;
  /** Frames of the paused picture left to draw. Setting the canvas's size clears it, even to the same size (a resize, or the resolution in Settings). */
  let toDraw = 0;
  renderer.getCanvasTarget().addEventListener('resize', () => (toDraw = SETTLE));
  followSceneScale(() => (toDraw = SETTLE));
  /** Where the driving camera is, and how far it has stepped to the left of it for the pause menu's map, 0-1. */
  const camHome = new THREE.Vector3();
  let aside = 0;
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  /** Moves the camera some steps to the left while a map covers the left half of the picture, so the car stands in the middle of the other half. */
  const stepAside = (dt: number) => {
    const map = paused && document.querySelector('#menu.over .stagemap.real > .map');
    const to = map && getComputedStyle(map).position === 'absolute' ? 1 : 0;
    if (aside !== to) {
      aside = calm.matches || Math.abs(to - aside) < 0.002 ? to : to + (aside - to) * Math.exp(-dt * 6);
      toDraw = SETTLE;
    }
    camera.position.copy(camHome);
    // The finish camera starts from where this one stood.
    if (finishShown) aside = 0;
    if (!aside) return;
    camera.updateMatrixWorld();
    const seen = tmpV.copy(car.pos).applyMatrix4(camera.matrixWorldInverse);
    // Inside the car or on its bonnet there is nothing to step aside from.
    if (seen.z > -2) return;
    const middle = -seen.z * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * camera.aspect * 0.5;
    camera.translateX(-Math.max(0, middle - seen.x) * aside);
    camera.position.y = Math.max(camera.position.y, stage.heightAt(camera.position.x, camera.position.z) + 0.6);
  };
  /** What the picture takes from where the camera is. */
  const aim = () => {
    placeSun(camera, sun);
    aimSpeedBlur(camera, car.pos, car.quat, tmpV.copy(car.vel).multiplyScalar(slow), carMesh.wheels);
  };
  const pause = async () => {
    paused = true;
    toDraw = SETTLE;
    cancelCountdown();
    codriver.stop();
    sound.setPaused(true);
    // The pace note, the key help and the dials give way to the menu (index.html).
    document.body.classList.add('paused');
    for (;;) {
      // There's no restart in the championship; leaving it means retiring.
      // In a party the clock keeps going (the others are driving), so there is no restart either.
      const over = race ? ('running' as const) : ('paused' as const);
      const pauseTitle = race ? t('Meny', 'Menu') : t('Paus', 'Paused');
      const pauseSubtitle = invitation ? testTitle() + ' · ' + targetText(invitation.id) : testDrive ? t(`Provkörning · ${car.params.name}`, `Test drive · ${car.params.name}`) : race ? t('Klockan går medan du är här.', 'The clock keeps running while you are here.') : undefined;
      // The test track is a loop, not a stage.
      const onTestTrack = stageDef === TEST_TRACK;
      type Pause = 'invitation' | 'dealer' | 'resume' | 'restart' | 'settings' | 'controls' | 'menu' | 'abort' | 'retire' | 'leave';
      const pauseItems: Pick<MenuOptions<Pause>, 'items' | 'cancel'> = {
        items: [
          { label: t('Fortsätt', 'Resume'), value: 'resume' },
          ...(!champ && !race ? [{ label: onTestTrack ? t('Starta om', 'Restart') : t('Starta om etappen', 'Restart the stage'), value: 'restart' as const, confirm: () => (onTestTrack ? t('Starta om?', 'Restart?') : t('Starta om etappen?', 'Restart the stage?')) }] : []),
          { label: t('Inställningar', 'Settings'), value: 'settings' },
          { label: t('Kontroller', 'Controls'), value: 'controls' },
          ...(race
            ? [
                { label: t('Bryt etappen', 'Retire from the stage'), value: 'retire' as const, confirm: () => t('Bryta etappen?', 'Retire from the stage?') },
                { label: t('Lämna rummet', 'Leave the room'), value: 'leave' as const, confirm: () => t('Lämna rummet?', 'Leave the room?') },
              ]
            : invitation ? [{ label: t('Till inbjudan', 'Back to invitation'), value: 'invitation' as const }]
            : testDrive ? [{ label: t('Tillbaka till bilhandlaren', 'Back to the dealer'), value: 'dealer' as const }]
            : [champ ? { label: champ.id === MASTERS.id ? t('Avbryt finalen', 'Retire from the final') : isCup(champ.id) ? t('Avbryt cupen', 'Retire from the cup') : t('Avbryt mästerskapet', 'Retire from the championship'), value: 'abort' as const } : { label: t('Huvudmeny', 'Main menu'), value: 'menu' as const, confirm: () => (onTestTrack ? t('Lämna testbanan för huvudmenyn?', 'Leave the test track for the main menu?') : t('Lämna etappen för huvudmenyn?', 'Leave the stage for the main menu?')) }]),
        ],
        cancel: 'resume',
      };
      // With a stage card the page is the stage's: the card at the left, as on the loading screen, and the choices at the right.
      const page = { title: stageHeading, subtitle: pauseSubtitle ? `${pauseTitle} · ${pauseSubtitle}` : pauseTitle, card: stageCard, over };
      // Settings and controls on the same page: their title under the stage's, and what they show beside the choices.
      const onPage: ShowMenu | undefined = stageCard
        ? ({ title, body, side: _, ...rest }) => showStagePage(stageDef, { ...page, ...rest, backWithItems: true, subtitle: `${pauseTitle} · ${title}`, aside: body && `<div class="body">${body}</div>` })
        : undefined;
      const c = stageCard
        ? await showStagePage<Pause>(stageDef, { ...page, ...pauseItems })
        : await showMenu<Pause>({ side: true, over, title: pauseTitle, subtitle: pauseSubtitle, ...pauseItems });
      if (c === 'settings') {
        await showSettings(false, onPage);
        touch.enable(touchCapable() && settings.touch === true, settings.touchSteer);
        continue;
      }
      if (c === 'controls') {
        await showControls(onPage);
        continue;
      }
      if (c === 'dealer' || c === 'invitation') return location.reload();
      if (c === 'menu') return goToMainMenu();
      if (c === 'abort') {
        if (await confirmAbort((choices) => showStagePage(stageDef, { ...page, ...choices }))) return goToCareer();
        continue;
      }
      if (c === 'restart') restart();
      if (c === 'leave') {
        race!.leave();
        return goToMainMenu();
      }
      if (c === 'retire') {
        race!.retire();
        retired = true;
        finishShown = true;
        void showFinish();
      }
      break;
    }
    sound.setPaused(false);
    document.body.classList.remove('paused');
    paused = false;
  };

  /** Stops the game with the picture and the HUD as they are, for screenshots, or lets it go on. */
  const freeze = (now: number | null) => {
    // The countdown goes by the clock.
    if (frozenAt !== null && goAt !== null) goAt += last - frozenAt;
    frozenAt = now;
    toDraw = 0;
    if (now !== null) codriver.stop();
    sound.setPaused(now !== null);
    document.body.classList.toggle('frozen', now !== null);
  };

  // The leaderboard's ghost before the start, so it is there from the countdown; the own one if it takes too long.
  if (fromBoard) {
    await loading.status(t('Hämtar spökbilen…', 'Fetching the ghost…'), 0.88);
    const g = await Promise.race([fetchRival(), new Promise<null>((r) => setTimeout(() => r(null), 8000))]);
    if (g) setRival(g);
  }
  // The first frame compiles shaders, which can take a while.
  await loading.status(t('Förbereder grafiken…', 'Preparing the graphics…'), 0.94);
  const graphicsStart = performance.now();
  let acc = 0;
  let last = performance.now();
  /** The car's box for the speed blur is measured once its wheels stand where they belong, after its first update. */
  let blurBoxed = false;
  // The first reflection precedes the scene pass. Its shadow uniforms can still have a
  // different layout, so prepare the driving variants on the second frame under the cover.
  const queue = (renderer.backend as unknown as { device?: GPUDevice }).device?.queue;
  let warmup: 'initial' | 'prepare' | 'waiting' | 'done' = queue ? 'initial' : 'done';
  renderer.setAnimationLoop((now: number) => {
    if (warmup === 'waiting' || effectTimer?.busy()) return;
    // rAF's timestamp can be earlier than performance.now() from when the loop was created.
    const frameDt = Math.max(0, Math.min(0.05, (now - last) / 1000));
    last = now;
    trace?.begin(now);
    perf?.begin();
    // A car from the service tent may still be compiling, which leaves its target set between steps (showroom's compile, carSelect.ts).
    renderer.setRenderTarget(null);
    renderer.setMRT(null);
    // The sliders hide behind the menus and the finish screen.
    touch.setVisible(!paused && !finishShown && !retired);
    // A party keeps running behind its menu: the others are driving and the clock is shared.
    // A still picture behind the menu.
    if (paused && !race) {
      trace?.stop();
      fogLog?.stop();
      stepAside(frameDt);
      if (toDraw-- > 0) {
        aim();
        pipeline.render();
      }
      return;
    }
    // Not in a party, whose clock is shared.
    if (controls.wasAction('freeze') && !race && !finishShown) freeze(frozenAt === null ? now : null);
    if (frozenAt !== null) {
      trace?.stop();
      fogLog?.stop();
      if (controls.wasAction('menu')) {
        freeze(null);
        void pause();
      } else if (toDraw-- > 0) pipeline.render();
      controls.endFrame();
      return;
    }
    // After the finish the autopilot steers; the finish screen takes over the keys when shown.
    const finished = timer.state === 'finished';
    // Before the actions below take their presses; not behind a party's menu or the finish screen.
    if (!paused && !finishShown && intro === 1 && goAt !== null && now >= goAt) hud.drivingHelp.update(controls.usedActions(), frameDt);
    if (controls.wasAction('menu') && !finishShown) void pause();
    // Turned upright mid-run: the sliders are gone under the rotate prompt, so stop rather than drive blind.
    else if (touch.on && portrait() && goAt !== null && !paused && !finishShown && !retired) void pause();

    // Sim time, so a pause doesn't wait the hold out.
    holdLeft = Math.max(0, holdLeft - frameDt);
    if (controls.wasAction('recover') && !finished && !holdLeft) recover();
    // The first press leaves a fixed camera from ?cam for the one chosen last; the next ones go round the cameras.
    const cameraKey = controls.wasAction('camera');
    if (cameraKey && photoCam) {
      photoCam = null;
      camInit = false;
      document.body.classList.toggle('intro', !photo || !!editor);
    } else if (cameraKey) {
      camMode = (camMode + 1) % CAMERAS.length;
      camInit = false;
      try {
        localStorage.setItem(CAMERA_KEY, CAMERAS[camMode]!);
      } catch {
        // Private mode: the choice only applies to this session.
      }
    }
    if (controls.wasAction('debug')) {
      const on = document.body.classList.toggle('debug');
      perf ??= perfPanel(renderer);
      perf.show(on);
    }
    if (controls.wasAction('vectors')) view.vectors = !view.vectors;
    if (controls.wasAction('help')) hud.drivingHelp.toggle();
    if (controls.wasAction('mute')) {
      sound.toggleMute();
      if (sound.muted) codriver.stop();
    }
    if (controls.wasAction('ghost')) showGhost = !showGhost;
    if (slow && controls.wasAction('lightBar')) setBeams(nextBeams(beams, lightBar && car.lightBarDamage < LAMP_BROKEN));
    if (controls.wasAction('manual')) car.drivetrain.autoShift = !car.drivetrain.autoShift;
    const dtn = car.drivetrain;
    if (!dtn.autoShift) {
      if (controls.wasAction('shiftUp')) {
        if (dtn.gear < 1) dtn.gear += 1;
        else dtn.shiftUp();
      }
      if (controls.wasAction('shiftDown')) {
        if (dtn.gear <= 1) dtn.gear = Math.max(-1, dtn.gear - 1);
        else dtn.shiftDown();
      }
    }

    // On a touch screen the countdown also waits for the touch question and, with the controls on, for landscape.
    if (goAt === null && intro === 1 && document.hasFocus() && touchAsked && !touch.waiting && !(touch.on && portrait())) goAt = now + COUNT_DELAY_MS + COUNTDOWN_MS;
    const left = goAt === null ? Infinity : goAt - now;
    if (gravelSteering) controls.schoolSteering = gravelSteering.select();
    const driver = controls.sample(frameDt, car.speed);
    // A wheel held in the centre is held straight; only then is the caster off. Otherwise the F1 panel may tune it.
    if (settings.wheel) car.assists.caster = controls.steerSource === 'pad' ? 0 : LOOSE_CASTER;
    // A throttle key is all or nothing; a trigger, pedal or touch slider can be eased.
    car.assists.spinLimit = controls.throttleSource === 'keys' && !autopilot ? keyboardLimit : 0;
    const steering = controls.steerSource === 'keys' ? controls.schoolSteering : undefined;
    // During the countdown the driver can rev with the clutch down; at GO it bites (an automatic goes into drive).
    const counting = left > 0 || !!race?.holding || holdLeft > 0;
    const input = finished
      ? { ...driver, throttle: 0 }
      : counting
        ? { ...HOLD, throttle: driver.throttle, neutral: true }
        : race && (paused || retired || race.over)
          ? HOLD
          : (photo || (timer.state === 'ready' && !autopilot)) && !rolling && (!!editor || (!driver.throttle && !driver.brake))
            ? // Parked for the picture, or on the line after GO (a start uphill would roll back off the road), until the
              // driver wants to move; the handbrake alone, so the brake lights stay off.
              { ...HOLD, brake: 0 }
            : driver;
    if (!race && !holdLeft) {
      const banner =
        goAt === null
          ? intro === 1
            ? `<div class="small">${t('Klicka i fönstret för att starta', 'Click the window to start')}</div>`
            : ''
          : left > COUNTDOWN_MS
            ? ''
            : left > 0
              ? `<div class="count">${Math.ceil(left / 1000)}</div>`
              : left > -GO_MS && !finished
              ? `<div class="count go">${t('KÖR!', 'GO!')}</div>`
              : '';
      if (countdownEl.innerHTML !== banner) countdownEl.innerHTML = banner;
    }
    trace?.lap();
    perf?.lap(t('inmatning', 'input'));
    acc += frameDt;
    // In slow motion the steps keep their pace but each covers less time; nothing after the finish counts.
    const dt = DT * slow;
    for (; acc >= DT; acc -= DT) {
      if (!dt) continue;
      if (steering && input === driver) steering.step(car, input, dt, steering.tune);
      else car.step(dt, autopilot && input === driver ? autopilot.input(car) : input);
      vibration.step(car, dt);
      sound.stepRoad(car, dt);
      const felled = barriers.flattened.size;
      barriers.update(car, dt);
      if (barriers.flattened.size > felled) sound.sapling(car.speed);
      const s = stage.def.loop ? 0 : stage.project(car.pos.x, car.pos.z).s;
      if (!stage.def.loop) timer.update(s, dt);
      log?.record(dt, car, input, s, steering?.key, controls.usingSoftThrottle, steering?.profile);
      if (timer.state === 'running') recorder.record(timer.time, car.pos, car.quat);
    }
    trace?.lap();
    perf?.lap(t('fysik', 'physics'));
    if (timer.state === 'finished' && !resultSaved) {
      resultSaved = true;
      race?.finish(timer.time);
      damageAtFinish = readDamage();
      previousBest = best;
      // What a run outside the career earns (a car's level, achievements) is shown with the finish screen, not over the clock.
      holdNotices();
      if (invitation && !autopilot) ({ html: prizeHtml, prize: testPrize } = testResult(invitation, timer.time));
      else prizeHtml = careerMode && !autopilot ? awardPrize(stage.def.name, timer.time, spec, damageAtFinish) : '';
      if (weekly) weeklyResult = weeklyBoard({ week: weekly.week, time: timer.time, name: loadCareer().career.driver, trace: traceOf(recorder.data()) });
      // The weekly challenge and Party add to the car's experience too; every stage starts with the car intact.
      if (weekly || party) void recordOutside({ mode: weekly ? 'weekly' : 'party', stage: stage.def.name, car: car.params.name, time: timer.time, before: null, after: damageAtFinish });
      // The autopilot's time is not the driver's: never saved or synced.
      const record = !special && !autopilot && (!best || timer.time < best.time);
      if (counts) submitted = submitRun(stage.def, tier, { time: timer.time, splits: [...timer.splits], car: car.params.name, ghost: recorder.data(), ...runBuild(spec) }, record);
      if (record) {
        best = { time: timer.time, splits: [...timer.splits], ghost: recorder.data(), car: car.params.name, ...(counts && runBuild(spec)) };
        saveRecord(stage.def, tier, best);
        void syncNow();
      }
    }
    // The finish window closed before this car got there (shown once its menu is closed, if open).
    if (race?.over && timer.state !== 'finished' && !finishShown && !paused) {
      finishShown = true;
      void showFinish();
    }
    if (finished && !finishShown) {
      finishedFor += frameDt;
      // About 0.35 s of the car's own time passes in all: 14 m at 140 km/h. The sound fades with it.
      slow = finishedFor > 1.2 ? 0 : Math.exp(-finishedFor / 0.35);
      sound.setVolume(slow);
      if (!slow) {
        finishShown = true;
        void showFinish();
      }
    }
    controls.endFrame();

    if (car.damageEvents.length) {
      carMesh.applyDamage(car.damageEvents);
      car.wingLost = carMesh.wingLost();
      sound.impact(car.damageEvents);
      // The hardest hit's share of the crash sound's loudest, a car stopped dead: a light touch barely stirs the view.
      const hit = Math.min(1, Math.max(...car.damageEvents.map((e) => e.impulse)) / CRASH.full);
      rumble(hit);
      if (hit > jolt && !reducedMotion.matches) {
        jolt = hit;
        joltFor = 0;
      }
      sparks.emit(car, car.damageEvents);
      car.damageEvents.length = 0;
    }
    // If the car ends up in an impossible state (down through the world) we restart. Towards the ground, since real stages lie below y = 0.
    if (!Number.isFinite(car.pos.y) || car.pos.y < stage.heightAt(car.pos.x, car.pos.z) - 20) place(spawn, true);

    // After the finish the car's time stands still, so its frozen revs and boost must not keep the anti-lag banging.
    if (slow) sound.update(car, input.throttle, { stage, onStartLine: counting && !holdLeft && !finished });
    if (sound.flame) {
      carMesh.flame(sound.flame);
      sound.flame = 0;
    }
    // The finish camera keeps orbiting on frameDt. Freeze even effects that
    // pick a new random value each frame, such as the exhaust flame.
    const sceneDt = frameDt * slow;
    if (slow) {
      snowDents.update(car); // before the parts that fall onto the snow
      carMesh.update(sceneDt);
      updatePlantMask(car, BODIES[model.body]);
      if (!blurBoxed) speedBlurBox(carMesh.group, carMesh.wheels);
      blurBoxed = true;
      dust.update(car, stage, sceneDt, camera.position, carMesh);
      marks.update(car, sceneDt);
      sparks.update(sceneDt);
      precipitation?.update(sceneDt, camera.position);
      barrierMeshes.update();
    }
    // The ghost waits at the start line before the start and disappears once you've finished.
    const ghost = rival?.ghost ?? best?.ghost;
    ghostMesh.visible =
      showGhost &&
      !!ghost &&
      timer.state !== 'finished' &&
      sampleGhost(ghost, timer.state === 'running' ? timer.time : 0, ghostMesh.position, ghostMesh.quaternion);
    debug.lines.visible = view.vectors;
    debug.update(car);
    updateCamera(frameDt);
    if (intro < 1) {
      // Throttle hurries the pan along (for good, once pressed), so nobody has to drive off without the gauges.
      if (driver.throttle > 0) introHurry = true;
      intro = Math.min(1, intro + (frameDt / INTRO.time) * (introHurry ? 4 : 1));
      sweepIntro();
      if (intro === 1) document.body.classList.remove('intro');
    }
    // Which way the car lies in the picture, so its left and right, nose and tail are heard where they are seen.
    const toRight = tmpDir.set(1, 0, 0).applyQuaternion(camera.quaternion);
    sound.setView(intro < 1 || finishShown ? 'bakifrån nära' : CAMERAS[camMode]!, -toRight.dot(tmpV.set(1, 0, 0).applyQuaternion(car.quat)), toRight.dot(tmpV.set(0, 0, 1).applyQuaternion(car.quat)));
    sound.wipe(carMesh.rain.wipers.speed);
    camHome.copy(camera.position);
    stepAside(frameDt);
    trace?.lap();
    perf?.lap(t('scen', 'scene'));
    sun.position.set(car.pos.x + light.sunOffset[0], car.pos.y + light.sunOffset[1], car.pos.z + light.sunOffset[2]);
    headlights?.update(car, carMesh.lampWarmth, carMesh.frontBeam, beams === 'low');
    // In reverse the pedals swap: the brake key is the throttle (Car.step).
    const reversing = car.drivetrain.gear < 0;
    if (slow) carMesh.setLamps(beams === 'low' ? 'dipped' : true, car.lamps, (reversing ? input.throttle : input.brake) > 0.05, reversing);
    sun.target.position.copy(car.pos);
    hud.update(car, input, CAMERAS[camMode]!, settings.compactGauges);
    hud.showDrivingHud(!finishShown);
    const cue = targets && settings.splitMode !== 'off' ? splitCue(targets, timer) : undefined;
    if (!stage.def.loop) hud.updateTimer(timer, best, field, race?.leaderSplits ?? rival?.splits, rival, cue);
    const along = stage.project(car.pos.x, car.pos.z).s;
    // What the paint and glass mirror follows the forest the car drives into and out of, over half a second.
    canopy.value += ((+stage.wooded(along, 1, 6) + +stage.wooded(along, -1, 6)) / 2 - canopy.value) * Math.min(1, sceneDt * 2);
    // Meter sky visibility already computed for the road. No frame readback or extra pass.
    if (daylight && hemi instanceof SkyLight) {
      const target = 1 + 0.27 * (1 - THREE.MathUtils.smoothstep(hemi.roadSky(along), 0.32, 0.93));
      daylight.value = THREE.MathUtils.damp(daylight.value, target, 1.8, sceneDt);
    }
    stones.update(along);
    leaves.update(along, car);
    const { near, loud } = crowdNear(spots, along);
    sound.crowd(loud);
    if (crowd) crowd.cheer.value = near;
    race?.update(car, along, slow === 0);
    if (holdLeft && !finished) {
      // After the party's own banner, which shares the element.
      const banner = `<div class="small">${t(`Tillbaka på vägen om ${Math.ceil(holdLeft)}`, `Back on the road in ${Math.ceil(holdLeft)}`)}</div>`;
      if (countdownEl.innerHTML !== banner) countdownEl.innerHTML = banner;
    }
    // A beep with each new number and GO, solo or party (both draw them in #party); the numbers before a party's finish closes too.
    const shown = countdownEl.querySelector('.count')?.textContent ?? '';
    if (shown !== lastCount) {
      lastCount = shown;
      if (shown) sound.startBeep(/^\d$/.test(shown) ? 3 - Number(shown) : 3);
    }
    if (!race && !stage.def.loop) {
      const line = finished ? '' : progressLine([{ s: along, name: '', cls: 'me' }], stage.finish, timer.splitAt);
      if (leadersEl.innerHTML !== line) leadersEl.innerHTML = line;
    }
    lightning?.update(sceneDt, along);
    turbines?.update(sceneDt);
    advanceSceneTime(sceneDt);
    const logging = timer.state === 'running' && !paused && !finishShown;
    fogLog?.begin(now, logging);
    if (banks) {
      banks.update(sceneDt, headlights, carMesh, beams === 'low');
      if (!banks.enabled) followFog(layer, along);
    }
    if (input.throttle > 0 && !counting) rolling = true;
    if (firstDrive && rolling && !photo && !autopilot && car.speed > 1) {
      firstDrive = false;
      try {
        localStorage.setItem('rally.driven', '1');
      } catch {
        // Private mode may block storage.
      }
    }
    const called = rolling ? caller.update(along, car.speed, codriver.queuedSeconds) : [];
    if (called.length && !sound.muted) codriver.say(called);
    if (timer.splits.length !== seenSplit) {
      seenSplit = timer.splits.length;
      if (cue && settings.splitMode === 'voice' && !sound.muted && !paused && !called.length &&
          !caller.active(along).length && clearForSplit(caller.notes, along, car.speed, gripAt)) codriver.reportSplit(cue.speech);
    }
    // From GO until the start line, where the clock used to say it.
    const atStart = !stage.def.loop && !counting && timer.state === 'ready';
    hud.updateNotes(finished || retired ? [] : caller.active(along), settings.voice && codriver.missingVoice, atStart);
    trace?.lap();
    perf?.lap('hud');
    const finishSample = measure?.(perf?.visible() || resolutionMonitor.needsTiming());
    cullTiles(camera.position, (scene.fog as THREE.Fog).far);
    if (shadows && headlights) {
      const lens = carMesh.headlampPositions[0] ?? headlights.spots[0]!.position;
      shadows.draw(renderer, scene, carMesh.group, lens, carMesh.tailLights[0]!.position);
    }
    const effectTier = resolutionMonitor.effectTier();
    const reduced = effectTier === 'reduced';
    budget.update(effectTier);
    const defer = fitShadows(reduced);
    aim();
    // As at 90 km/h.
    if (effectTimer) aimSpeedBlur(camera, car.pos, car.quat, tmpV.set(0, 0, 25).applyQuaternion(car.quat), carMesh.wheels);
    const unmirrored = effectTimer?.begin();
    const restoreStage = warmup === 'prepare' ? prepareStagePipelines(stageGroup) : undefined;
    // The cube face and the main camera share transforms. Only visibility
    // changes between them. Avoid walking the entire stage twice per frame.
    const updateWorld = scene.matrixWorldAutoUpdate;
    try {
      if (updateWorld) scene.updateMatrixWorld();
      scene.matrixWorldAutoUpdate = false;
      mirrorSurroundings(renderer, scene, sun, camera, tmpV.copy(car.pos).setY(car.pos.y + 0.6), carMesh.group, reflectionExclusions, defer || unmirrored);
      pipeline.render();
    } finally {
      scene.matrixWorldAutoUpdate = updateWorld;
      restoreStage?.();
    }
    effectTimer?.end();
    resolutionMonitor.drawn(now);
    finishSample?.();
    perf?.lap(t('rendering', 'render'));
    trace?.end(along, car.speed, camMode, logging, effectTier, !!finishSample);
    perf?.end();
    fogLog?.end(logging, along, car.speed, CAMERAS[camMode]!);
    if (warmup === 'initial') {
      warmup = 'prepare';
      return;
    }
    if (warmup === 'prepare' && queue) {
      // Submission can return while the driver is still compiling. Keep the loading screen
      // and the party's ready signal back until the GPU has finished this one frame.
      warmup = 'waiting';
      const resume = () => { warmup = 'done'; };
      void queue.onSubmittedWorkDone().then(resume, resume);
      return;
    }
    // The start line and stage pipelines are ready.
    if (hideLoading) race?.ready();
    const firstFrame = !!hideLoading;
    if (firstFrame && profile) {
      const now = performance.now();
      console.log('byggtid', JSON.stringify({
        stage: stageDef.name, cached: !!cached, sceneryCached, road: landscapeStart - started, ground: groundEnd - landscapeStart,
        landscape: landscapeEnd - groundEnd, setup: graphicsStart - landscapeEnd,
        graphics: now - graphicsStart, total: now - started, parts: profile.parts,
      }));
    }
    hideLoading?.();
    hideLoading = null;
    // After the loading screen is gone, since both use the menu's panel.
    if (firstFrame && !touchAsked) void askTouch();
    (window as unknown as { __afterRender?: () => void }).__afterRender?.();
  });
}

main();
