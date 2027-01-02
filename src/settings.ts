import { channels, changeVolume, volume, type Channel } from './volume';
/** The player's settings, saved in the browser, and their menu. */

import { keyTip } from './keybinds';
import { lang, languagePicked, locale, saveLanguage, t } from './i18n';
import { backItem, onOff, showMenu, stepValue, type MenuOptions, type ShowMenu } from './menu';
import { DIFFICULTIES, DIFFICULTY_PACE, type Difficulty } from './career/championship';
import type { LightBarMode } from './physics/params';
import type { Light } from './physics/stage';
import type { Lang } from './physics/pacenotes';
import { autoScale, resolution, RESOLUTIONS, setResolution } from './resolution';
import { requestTilt, touchCapable, type SteerMode } from './touch';
import { codriverVoices, previewVoice } from './codriver';

const VOICE_KEY = 'rally.codriver';
const SOUND_KEY = 'rally.sound';
const MENU_SOUND_KEY = 'rally.menusound';
const DIFFICULTY_KEY = 'rally.difficulty';
const GAUGES_KEY = 'rally.gauges';
const SPLIT_KEY = 'rally.championshipSplits';
const SPLIT_MODES = ['off', 'hud', 'voice'] as const;
type SplitMode = typeof SPLIT_MODES[number];
const WHEEL_KEY = 'rally.wheel';
const TOUCH_KEY = 'rally.touch';
const TOUCH_STEER_KEY = 'rally.touchsteer';
const LIGHT_BAR_KEY = 'rally.lightbar.';
const lightBars: Partial<Record<Light, LightBarMode>> = {};
/** The low-light times of day. */
const DARK_LIGHTS = ['dawn', 'dusk', 'night'] as const;
export const DARK_LIGHT_NAMES: Record<(typeof DARK_LIGHTS)[number], string> = { dawn: t('gryning', 'dawn'), dusk: t('skymning', 'dusk'), night: t('natt', 'night') };

function read(key: string) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function write(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Private mode: only applies to this session.
  }
}

let codriver = read(VOICE_KEY) ?? 'on';
let sound = read(SOUND_KEY);
let menuSound = read(MENU_SOUND_KEY) !== 'off';
const savedSplit = read(SPLIT_KEY);
let splitMode: SplitMode = SPLIT_MODES.find(mode => mode === savedSplit) ?? 'hud';
// Classic when nothing is saved: a player from before the choice keeps the gauges they know (new ones get compact, showWelcome).
let compact = read(GAUGES_KEY) === 'compact';
let wheel = read(WHEEL_KEY) === 'on';
const savedTouch = read(TOUCH_KEY);
let touch: boolean | null = savedTouch === 'on' ? true : savedTouch === 'off' ? false : null;
let touchSteer: SteerMode = read(TOUCH_STEER_KEY) === 'tilt' ? 'tilt' : 'slider';
const savedDifficulty = read(DIFFICULTY_KEY);
let difficulty: Difficulty = savedDifficulty && Object.hasOwn(DIFFICULTY_PACE, savedDifficulty) ? (savedDifficulty as Difficulty) : 'easy';

/** Set at build time in vite.config.ts. */
const VERSION = `version ${import.meta.env.VITE_COMMIT} · ${t('byggd', 'built')} ${new Date(import.meta.env.VITE_BUILT_AT).toLocaleString(locale, { dateStyle: 'medium', timeStyle: 'short' })}`;

export const DIFFICULTY_LABEL: Record<Difficulty, string> = { easy: t('lätt', 'easy'), medium: t('medel', 'medium'), hard: t('svår', 'hard'), elite: t('elit', 'elite') };

export const settings = {
  get splitMode(): SplitMode {
    return splitMode;
  },
  set splitMode(mode: SplitMode) {
    splitMode = mode;
    write(SPLIT_KEY, mode);
  },
  get compactGauges() {
    return compact;
  },
  set compactGauges(on: boolean) {
    compact = on;
    write(GAUGES_KEY, on ? 'compact' : 'classic');
  },
  /** Whether the co-driver reads the notes aloud; they are shown on screen anyway. */
  get voice() {
    return codriver !== 'off';
  },
  /** 'off', 'on' (the first voice that fits) or the voiceURI of the voice chosen in the menu. */
  get codriver() {
    return codriver;
  },
  set codriver(v: string) {
    codriver = v;
    write(VOICE_KEY, v);
  },
  /** All sound; N toggles it while driving. */
  get sound() {
    // Off until the player has said yes on the welcome screen.
    return sound === 'on';
  },
  set sound(on: boolean) {
    sound = on ? 'on' : 'off';
    write(SOUND_KEY, sound);
  },
  /** Click when moving and choosing in the menus; only heard with sound on. */
  get menuSound() {
    return menuSound;
  },
  set menuSound(on: boolean) {
    menuSound = on;
    write(MENU_SOUND_KEY, on ? 'on' : 'off');
  },
  /** Opponents' pace in new championships. */
  get difficulty() {
    return difficulty;
  },
  set difficulty(d: Difficulty) {
    difficulty = d;
    write(DIFFICULTY_KEY, d);
  },
  /** A steering wheel on the gamepad's stick axis: held in the centre it means held straight, so the caster is off for it. */
  get wheel() {
    return wheel;
  },
  set wheel(on: boolean) {
    wheel = on;
    write(WHEEL_KEY, on ? 'on' : 'off');
  },
  /** The on-screen touch controls; null = not answered yet, asked when a stage has loaded on a touch screen. */
  get touch() {
    return touch;
  },
  set touch(on: boolean | null) {
    touch = on;
    write(TOUCH_KEY, on ? 'on' : 'off');
  },
  /** How the touch controls steer: the left thumb's slider, or by tilting the phone like a steering wheel. */
  get touchSteer() {
    return touchSteer;
  },
  set touchSteer(m: SteerMode) {
    touchSteer = m;
    write(TOUCH_STEER_KEY, m);
  },
  /** Older saves used 'on' for the roof bar. Keep the daylight default off. */
  lightBar(light: Light): LightBarMode {
    const saved = lightBars[light] ?? read(LIGHT_BAR_KEY + light);
    if (saved === 'front' || saved === 'off') return saved;
    return saved === 'roof' || saved === 'on' || light !== 'day' ? 'roof' : 'off';
  },
  setLightBar(light: Light, mode: LightBarMode) {
    lightBars[light] = mode;
    write(LIGHT_BAR_KEY + light, mode);
  },
  /** Nobody has answered the welcome questions yet. */
  get firstVisit() {
    return sound === null;
  },
};

/** Flags as SVG: Windows has no flag emoji. */
const flag = (shapes: string) => `<svg viewBox="0 0 60 36" width="30" height="18" aria-hidden="true" style="vertical-align: -3px; margin-right: 10px">${shapes}</svg>`;
const LANGUAGES: Record<Lang, { name: string; flag: string }> = {
  sv: { name: 'Svenska', flag: flag('<path fill="#006aa7" d="M0 0h60v36H0z"/><path fill="#fecc02" d="M18 0h8v36h-8zM0 14h60v8H0z"/>') },
  en: {
    name: 'English',
    flag: flag('<path fill="#012169" d="M0 0h60v36H0z"/><path stroke="#fff" stroke-width="7" d="m0 0 60 36M60 0 0 36"/><path stroke="#c8102e" stroke-width="3" d="m0 0 60 36M60 0 0 36"/><path stroke="#fff" stroke-width="12" d="M30 0v36M0 18h60"/><path stroke="#c8102e" stroke-width="7" d="M30 0v36M0 18h60"/>'),
  },
};

const languageLabel = (l: Lang) => LANGUAGES[l].flag + LANGUAGES[l].name;

/** Changes the language. The page reloads to show it, so then this never returns. */
async function switchLanguage(l: Lang) {
  if (!saveLanguage(l)) return;
  location.reload();
  await new Promise<never>(() => {});
}

/** The first question to a new player, unless a language is picked already; in both languages. */
async function askLanguage() {
  if (languagePicked()) return;
  await switchLanguage(
    await showMenu<Lang>({
      title: 'Språk · Language',
      solid: true,
      items: (Object.keys(LANGUAGES) as Lang[]).map((l) => ({ label: languageLabel(l), value: l })),
      initial: navigator.language.startsWith('sv') ? 'sv' : 'en',
    }),
  );
}

/** The welcome screen the first time the game starts. */
export async function showWelcome() {
  if (read(GAUGES_KEY) === null) settings.compactGauges = true;
  await askLanguage();
  const mute = keyTip('mute');
  settings.sound = await showMenu({
    title: t('Välkommen!', 'Welcome!'),
    solid: true,
    body: t(
      `Vill du ha ljud på? Du kan ändra det i Inställningar${mute ? ` eller med ${mute} när du kör` : ''}.`,
      `Would you like sound on? You can change this in Settings${mute ? ` or with ${mute} while driving` : ''}.`,
    ),
    items: [
      { label: t('Ja, ljud på', 'Yes, sound on'), value: true },
      { label: t('Nej, inget ljud', 'No, no sound'), value: false },
    ],
  });
  if (settings.sound) {
    settings.menuSound = await showMenu({
      title: t('Välkommen!', 'Welcome!'),
      solid: true,
      body: t('Vill du ha ljudeffekter i menyerna?', 'Do you want sound effects in the menus?'),
      items: [
        { label: t('Ja, menyljud på', 'Yes, menu sounds on'), value: true },
        { label: t('Nej, bara i spelet', 'No, only in the game'), value: false },
      ],
    });
  }
}

const percent = (share: number) => t(`${Math.round(share * 100)}\u00a0%`, `${Math.round(share * 100)}%`);

function resolutionLabel() {
  const r = resolution();
  return r !== 'auto' ? percent(r) : autoScale() < 1 ? `auto (${percent(autoScale())})` : 'auto';
}

function touchLabel() {
  if (!settings.touch) return t('av', 'off');
  return settings.touchSteer === 'tilt' ? t('lutning', 'tilt') : t('reglage', 'slider');
}

async function showVolumes(show: ShowMenu) {
  type Row = Channel | 'reset' | 'back';
  const labels: Record<Channel, string> = {
    master: t('Huvudvolym', 'Master volume'),
    voice: t('Kartläsare', 'Co-driver'),
    effects: t('Ljudeffekter', 'Sound effects'),
    menu: t('Menyljud', 'Menu sounds'),
  };
  let initial: Row | undefined;
  for (;;) {
    let dir: -1 | 0 | 1 = 0;
    const row: Row = await show<Row>({
      title: show === showMenu ? t('Inställningar', 'Settings') : t('Ljudnivåer', 'Volume levels'),
      ...(show === showMenu ? { hero: true, calendar: 'stage' as const,
        body: `<div class="rally-preview"><strong>${t('Ljud', 'Audio')}</strong><h2>${t('Ljudnivåer', 'Volume levels')}</h2>
          <div class="route-facts">${channels.map(channel => `<div class="volume-bar"><span>${labels[channel]}</span><meter min="0" max="1" value="${volume(channel)}"></meter></div>`).join('')}</div></div>` } : {}),
      side: true, still: !!initial, initial, cancel: 'back',
      items: [
        ...channels.map(value => ({
          label: labels[value], value, detail: stepValue(percent(volume(value))),
          step: (d: -1 | 1) => { dir = d; },
        })),
        { label: t('Återställ nivåer', 'Reset levels'), value: 'reset' },
        backItem('back'),
      ],
    });
    if ('speechSynthesis' in window) speechSynthesis.cancel();
    if (row === 'back') return;
    initial = row;
    if (row === 'reset') changeVolume();
    else changeVolume(row, dir);
    if (row === 'voice' && settings.voice && settings.sound) {
      const voices = codriverVoices();
      const voice = voices.find(v => v.voiceURI === settings.codriver) ?? voices[0];
      if (voice) previewVoice(voice);
    }
  }
}

/** The settings menu, from both the main and pause menus; `mainMenu` adds what would throw away a run in progress. `show` draws it on a page of its own (the pause menu's stage). */
export async function showSettings(mainMenu: boolean, show: ShowMenu = showMenu) {
  type Row = 'levels' | 'splitMode' | 'gauges' | 'sound' | 'menuSound' | 'voice' | 'difficulty' | 'wheel' | 'touch' | 'resolution' | 'language' | 'back';
  const groups: { label: string; rows: Row[] }[] = [
    { label: t('Ljud', 'Audio'), rows: ['sound', 'levels', 'menuSound', 'voice'] },
    { label: t('Körning', 'Driving'), rows: ['difficulty', 'splitMode', 'wheel', 'touch'] },
    { label: mainMenu ? t('Bild och språk', 'Display & language') : t('Bild', 'Display'), rows: ['gauges', 'resolution', 'language'] },
  ];
  let group = 0;
  let c: Row | number | undefined;
  // Which way the chosen row steps: ← and its ‹ give -1, → and › 1, Enter and a click on the row 0 (on/off flips, the rest go forward).
  let dir: -1 | 0 | 1 = 0;
  const step = (d: -1 | 1) => (dir = d);
  const flip = (on: boolean) => (dir === 0 ? !on : dir > 0);
  const next = <V>(list: readonly V[], cur: V) => list[(list.indexOf(cur) + (dir || 1) + list.length) % list.length]!;
  for (;;) {
    dir = 0;
    // Off, then each voice; before the browser has loaded its voices just off and on. Two of them are a switch as the others.
    const voices = codriverVoices();
    const voiceIds = ['off', ...(voices.length ? voices.map((v) => v.voiceURI) : ['on'])];
    const voiceId = voiceIds.includes(settings.codriver) ? settings.codriver : settings.voice ? voiceIds[1]! : 'off';
    const voice = voices.find((v) => v.voiceURI === voiceId);
    // The mouse highlights its row again as it moves over it; speak only when the highlight comes to the row, or the menu opens on it after a change.
    let highlighted: Row | undefined;
    const voiceLabel = voiceId === 'off' ? t('av', 'off') : (voice?.name ?? t('på', 'on'));
    const rows: MenuOptions<Row>['items'] = [
      { label: t('Ljud', 'Sound'), detail: onOff(settings.sound), value: 'sound', step },
      { label: t('Ljudnivåer', 'Volume levels'), value: 'levels' },
      { label: t('Menyljud', 'Menu sounds'), detail: onOff(settings.menuSound, !settings.sound), value: 'menuSound', step },
      { label: t('Kartläsarens röst', 'Co-driver voice'), detail: voiceIds.length === 2 ? onOff(voiceId !== 'off') : stepValue(voiceLabel), note: t('Noterna visas på skärmen ändå.', 'The notes are shown on screen anyway.'), value: 'voice', step },
      { label: t('Motståndare', 'Opponents'), detail: stepValue(DIFFICULTY_LABEL[settings.difficulty]), note: settings.difficulty === 'elite' ? t('Snabbt, jämnt tempo som inte anpassas efter dig. Gäller nya mästerskap.', 'Fast, consistent pace unaffected by your times. Applies to new championships.') : t('Gäller mästerskap som startas efter ändringen.', 'Applies to championships started after the change.'), value: 'difficulty', step },
      { label: t('Sista etappen', 'Final stage'), detail: stepValue(settings.splitMode === 'off' ? t('av', 'off') : settings.splitMode === 'hud' ? t('bild', 'HUD') : t('bild och röst', 'HUD and voice')),
        note: t('Uppskattat läge i mästerskapet vid mellantiderna. Kartläsaren kan ge besked mellan noterna.', 'Estimate of the championship standings at each split. The co-driver can call it between notes.'), value: 'splitMode', step },
      { label: t('Instrument', 'Gauges'), detail: stepValue(settings.compactGauges ? t('kompakt', 'compact') : t('klassisk', 'classic')), value: 'gauges', step },
      { label: t('Ratt', 'Steering wheel'), detail: onOff(settings.wheel), step, note: t('Styr du med ratt håller du själv framhjulen när du släpper den. Med tangenter och handkontroll vrider de in i sladden.', 'With a steering wheel you hold the front wheels yourself when you let go. With keys and a gamepad they turn into the slide.'), value: 'wheel' },
      ...(touchCapable()
        ? [{ label: t('Touchkontroller', 'Touch controls'), detail: stepValue(touchLabel()), step, note: t('Gasa och bromsa med höger tumme. Styr med vänster tumme eller genom att vrida telefonen som en ratt.', 'Throttle and brake with the right thumb. Steer with the left thumb or by turning the phone like a steering wheel.'), value: 'touch' as const }]
        : []),
      {
        label: t('Upplösning', 'Resolution'),
        detail: stepValue(resolutionLabel()),
        step,
        note: t('Auto prioriterar jämnt flyt. Välj 100 % för högsta upplösning.', "Auto prioritises smooth frame rates. Choose 100% for full resolution."),
        value: 'resolution',
      },
      // Only in the main menu: the reload would throw away a run in progress. In both languages, to be found in either.
      ...(mainMenu
        ? [
            {
              label: 'Språk · Language',
              detail: stepValue(languageLabel(lang)),
              // Either way is the other language: the row flips to ask, as on Enter.
              step: () => {},
              value: 'language' as const,
              alternatives: { labels: [languageLabel('sv'), languageLabel('en')] as [string, string], current: lang === 'sv' ? (0 as const) : (1 as const) },
            },
          ]
        : []),
    ];
    // The pause menu supplies its own stage layout and uses all rows in a single list.
    const grouped = show === showMenu;
    const active = groups[group]!;
    const visible = grouped ? rows.filter(row => active.rows.includes(row.value)) : rows;
    const help: Partial<Record<Row, string>> = {
      sound: t('Slå på eller av allt ljud. Dina valda ljudnivåer sparas.', 'Turn all sound on or off. Your volume levels are kept.'),
      levels: t('Justera huvudvolym, kartläsare, ljudeffekter och menyljud var för sig.', 'Adjust master volume, co-driver, sound effects and menu sounds separately.'),
      menuSound: t('Spela ljud när du bläddrar och väljer i menyerna.', 'Play sounds when navigating menus and choosing options.'),
      gauges: t('Välj kompakt eller klassisk instrumentvisning under körning.', 'Choose compact or classic gauges while driving.'),
      language: t('Spelet laddas om när du byter språk.', 'Changing language reloads the game.'),
    };
    const preview = (value: Row | number | undefined) => {
      const row = visible.find(item => item.value === value);
      const section = typeof value === 'number' ? groups[value]! : active;
      const summary = rows.filter(item => section.rows.includes(item.value)).map(item => item.label).join(' · ');
      return `<strong>${section.label}</strong><h2>${row?.label ?? t('Inställningar', 'Settings')}</h2>
        <div class="route-facts">${row ? row.note ?? help[row.value] ?? summary : summary}</div>`;
    };
    c = await show<Row | number>({
      title: t('Inställningar', 'Settings'), side: true, still: c !== undefined,
      ...(grouped ? { hero: true, calendar: 'stage' as const,
        body: `<div class="rally-preview" id="settings-preview">${preview(c)}</div>` } : {}),
      items: [
        ...(grouped ? groups.map(({ label }, value) => ({
          label, value, selector: true, chosen: value === group,
          heading: value ? undefined : t('Kategori', 'Category'),
        })) : []),
        ...visible,
        backItem('back'),
      ],
      cancel: 'back',
      footer: mainMenu ? VERSION : undefined,
      // The highlight stays on the row you just changed.
      initial: c ?? visible[0]!.value,
      onSelect: (v) => {
        const panel = document.getElementById('settings-preview');
        if (panel && v !== 'back') panel.innerHTML = preview(v);
        if (typeof v === 'number') return;
        if (v === 'voice' && highlighted !== 'voice' && voice && settings.sound) previewVoice(voice);
        highlighted = v;
      },
    });
    if ('speechSynthesis' in window) speechSynthesis.cancel();
    if (typeof c === 'number') {
      group = c;
      c = groups[group]!.rows[0];
      continue;
    }
    if (c === 'back') return;
    if (c === 'levels') await showVolumes(show);
    else if (c === 'language') await switchLanguage(lang === 'sv' ? 'en' : 'sv');
    else if (c === 'difficulty') settings.difficulty = next(DIFFICULTIES, settings.difficulty);
    else if (c === 'splitMode') settings.splitMode = next(SPLIT_MODES, settings.splitMode);
    else if (c === 'gauges') settings.compactGauges = flip(settings.compactGauges);
    else if (c === 'wheel') settings.wheel = flip(settings.wheel);
    else if (c === 'touch') {
      // Off → slider → tilt → off.
      const mode = next(['off', 'slider', 'tilt'] as const, !settings.touch ? 'off' : settings.touchSteer);
      settings.touch = mode !== 'off';
      if (mode !== 'off') settings.touchSteer = mode;
      // The menu tap is the gesture iOS wants before the sensors may be read.
      if (mode === 'tilt') void requestTilt();
    }
    else if (c === 'resolution') setResolution(next(RESOLUTIONS, resolution()));
    else if (c === 'sound') settings.sound = flip(settings.sound);
    else if (c === 'menuSound') settings.menuSound = flip(settings.menuSound);
    else settings.codriver = voiceIds.length === 2 ? voiceIds[flip(voiceId !== 'off') ? 1 : 0]! : next(voiceIds, voiceId);
  }
}
