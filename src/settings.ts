/** The player's settings, saved in the browser, and their menu. */

import { lang, languagePicked, saveLanguage, t } from './i18n';
import { showMenu } from './menu';
import { DIFFICULTY_PACE, type Difficulty } from './career/championship';
import type { Light } from './physics/stage';
import type { Lang } from './physics/pacenotes';
import { autoScale, resolution, RESOLUTIONS, setResolution } from './resolution';
import { requestTilt, touchCapable, type SteerMode } from './touch';

const VOICE_KEY = 'rally.codriver';
const SOUND_KEY = 'rally.sound';
const MENU_SOUND_KEY = 'rally.menusound';
const MENU_CARS_KEY = 'rally.menucars';
const DIFFICULTY_KEY = 'rally.difficulty';
const STEER_ASSIST_KEY = 'rally.steerassist';
const TC_KEY = 'rally.tc';
const TOUCH_KEY = 'rally.touch';
const TOUCH_STEER_KEY = 'rally.touchsteer';
const LIGHT_BAR_KEY = 'rally.lightbar.';
/** The times of day the roof light bar is asked about. */
export const DARK_LIGHTS = ['dawn', 'dusk', 'night'] as const;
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

let voice = read(VOICE_KEY) !== 'off';
let sound = read(SOUND_KEY);
let menuSound = read(MENU_SOUND_KEY) !== 'off';
let menuCars = read(MENU_CARS_KEY) !== 'off';
let tc = read(TC_KEY) === 'on';
const savedTouch = read(TOUCH_KEY);
let touch: boolean | null = savedTouch === 'on' ? true : savedTouch === 'off' ? false : null;
let touchSteer: SteerMode = read(TOUCH_STEER_KEY) === 'tilt' ? 'tilt' : 'slider';
const savedDifficulty = read(DIFFICULTY_KEY);
let difficulty: Difficulty = savedDifficulty && savedDifficulty in DIFFICULTY_PACE ? (savedDifficulty as Difficulty) : 'easy';

const STEER_ASSISTS = [0, 0.5, 1];
const STEER_ASSIST_LABEL = t(['av', 'halv', 'full'], ['off', 'half', 'full']);
const savedSteerAssist = Number(read(STEER_ASSIST_KEY) ?? 0.5);
let steerAssist = STEER_ASSISTS.includes(savedSteerAssist) ? savedSteerAssist : 0.5;

const DIFFICULTIES: Difficulty[] = ['easy', 'medium', 'hard'];
export const DIFFICULTY_LABEL: Record<Difficulty, string> = { easy: t('lätt', 'easy'), medium: t('medel', 'medium'), hard: t('svår', 'hard') };

export const settings = {
  /** Whether the co-driver reads the notes aloud; they are shown on screen anyway. */
  get voice() {
    return voice;
  },
  set voice(on: boolean) {
    voice = on;
    write(VOICE_KEY, on ? 'on' : 'off');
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
  /** Engine sound from the cars behind the main menu; the speaker at the top left toggles it. */
  get menuCars() {
    return menuCars;
  },
  set menuCars(on: boolean) {
    menuCars = on;
    write(MENU_CARS_KEY, on ? 'on' : 'off');
  },
  /** Opponents' pace in new championships. */
  get difficulty() {
    return difficulty;
  },
  set difficulty(d: Difficulty) {
    difficulty = d;
    write(DIFFICULTY_KEY, d);
  },
  /** How much the car countersteers by itself in a slide: 0 off, 1 full. */
  get steerAssist() {
    return steerAssist;
  },
  set steerAssist(v: number) {
    steerAssist = v;
    write(STEER_ASSIST_KEY, String(v));
  },
  /** Traction control: cuts the throttle when the driven wheels start spinning. */
  get tc() {
    return tc;
  },
  set tc(on: boolean) {
    tc = on;
    write(TC_KEY, on ? 'on' : 'off');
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
  /** A saved answer to whether the roof light bar goes on at this time of day; null = ask before each stage. */
  lightBar(light: Light): boolean | null {
    const v = read(LIGHT_BAR_KEY + light);
    return v === 'on' ? true : v === 'off' ? false : null;
  },
  setLightBar(light: Light, on: boolean | null) {
    if (on !== null) write(LIGHT_BAR_KEY + light, on ? 'on' : 'off');
    else {
      try {
        localStorage.removeItem(LIGHT_BAR_KEY + light);
      } catch {
        // Private mode: nothing saved.
      }
    }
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
  await askLanguage();
  settings.sound = await showMenu({
    title: t('Välkommen!', 'Welcome!'),
    solid: true,
    body: t(
      'Hej och välkommen till rally direkt i webbläsaren! Först en fråga: vill du ha ljud på? Det går att ändra under Inställningar, eller med N när du kör.',
      'Hi and welcome to rallying right in your browser! First a question: do you want sound? You can change it in Settings, or with N while driving.',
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
  let c: 'steerAssist' | 'done' | undefined;
  for (;;) {
    c = await showMenu<'steerAssist' | 'done'>({
      title: t('Hur mycket hjälpmedel vill du ha?', 'How much assistance do you want?'),
      solid: true,
      body: t(
        'Förvalt är halv motstyrning, full är enklast. Välj raden för att ändra den. Det går att ändra under Inställningar senare.',
        'Half countersteering is the default, full is the easiest. Choose the row to change it. You can change it later in Settings.',
      ),
      items: [
        { label: t('Motstyrning', 'Countersteering'), detail: steerAssistLabel(), note: t('Bilen styr själv emot i sladd.', 'The car countersteers by itself in a slide.'), value: 'steerAssist' },
        { label: t('Klart', 'Done'), value: 'done' },
      ],
      cancel: 'done',
      initial: c,
    });
    if (c === 'done') return;
    cycleSteerAssist();
  }
}

const percent = (share: number) => t(`${Math.round(share * 100)}\u00a0%`, `${Math.round(share * 100)}%`);

function resolutionLabel() {
  const r = resolution();
  return r !== 'auto' ? percent(r) : autoScale() < 1 ? `auto (${percent(autoScale())})` : 'auto';
}

function steerAssistLabel() {
  const i = STEER_ASSISTS.indexOf(settings.steerAssist);
  return STEER_ASSIST_LABEL[i] + (i === STEER_ASSISTS.length - 1 ? t(' (enklast)', ' (easiest)') : '');
}

function touchLabel() {
  if (!settings.touch) return t('av', 'off');
  return settings.touchSteer === 'tilt' ? t('lutning', 'tilt') : t('reglage', 'slider');
}

function cycleSteerAssist() {
  settings.steerAssist = STEER_ASSISTS[(STEER_ASSISTS.indexOf(settings.steerAssist) + 1) % STEER_ASSISTS.length]!;
}

/** The settings menu, from both the main (to the side) and pause menus. */
export async function showSettings(side: boolean) {
  type Row = 'sound' | 'menuSound' | 'voice' | 'difficulty' | 'steerAssist' | 'tc' | 'touch' | 'lightBar' | 'resolution' | 'language' | 'back';
  let c: Row | undefined;
  const onOff = (on: boolean) => (on ? t('på', 'on') : t('av', 'off'));
  for (;;) {
    const saved = DARK_LIGHTS.filter((l) => settings.lightBar(l) !== null);
    c = await showMenu<Row>({
      title: t('Inställningar', 'Settings'),
      side,
      items: [
        { label: t('Ljud', 'Sound'), detail: onOff(settings.sound), value: 'sound' },
        { label: t('Menyljud', 'Menu sounds'), detail: onOff(settings.menuSound), value: 'menuSound' },
        { label: t('Kartläsarens röst', 'Co-driver voice'), detail: onOff(settings.voice), note: t('Noterna visas på skärmen ändå.', 'The notes are shown on screen anyway.'), value: 'voice' },
        { label: t('Motståndare', 'Opponents'), detail: DIFFICULTY_LABEL[settings.difficulty], note: t('Gäller mästerskap som startas efter ändringen.', 'Applies to championships started after the change.'), value: 'difficulty' },
        { label: t('Motstyrning', 'Countersteering'), detail: steerAssistLabel(), note: t('Bilen styr själv emot i sladd.', 'The car countersteers by itself in a slide.'), value: 'steerAssist' },
        { label: t('Antispinn', 'Traction control'), detail: settings.tc ? t('på (enklast)', 'on (easiest)') : onOff(false), note: t('Drar ner gasen när drivhjulen spinner.', 'Cuts the throttle when the driven wheels spin.'), value: 'tc' },
        ...(touchCapable()
          ? [{ label: t('Touchkontroller', 'Touch controls'), detail: touchLabel(), note: t('Gasa och bromsa med höger tumme. Styr med vänster tumme eller genom att vrida telefonen som en ratt.', 'Throttle and brake with the right thumb. Steer with the left thumb or by turning the phone like a steering wheel.'), value: 'touch' as const }]
          : []),
        // Only while an "always" or "never" is saved; choosing it asks before each stage again.
        ...(saved.length
          ? [{ label: t('Ljusramp på taket', 'Roof light bar'), detail: saved.map((l) => `${DARK_LIGHT_NAMES[l]}: ${settings.lightBar(l) ? t('alltid', 'always') : t('aldrig', 'never')}`).join(' · '), note: t('Välj för att få frågan före varje etapp igen.', 'Choose to be asked before each stage again.'), value: 'lightBar' as const }]
          : []),
        {
          label: t('Upplösning', 'Resolution'),
          detail: resolutionLabel(),
          note: t('Lägre ger fler bilder per sekund på ett svagt grafikkort. Auto sänker den när kortet inte hinner med.', "Lower gives more frames per second on a weak graphics card. Auto lowers it when the card can't keep up."),
          value: 'resolution',
        },
        // Only in the main menu (to the side): the reload would throw away a run in progress. In both languages, to be found in either.
        ...(side
          ? [
              {
                label: 'Språk · Language',
                detail: languageLabel(lang),
                value: 'language' as const,
                alternatives: { labels: [languageLabel('sv'), languageLabel('en')] as [string, string], current: lang === 'sv' ? (0 as const) : (1 as const) },
              },
            ]
          : []),
        { label: t('← Tillbaka', '← Back'), value: 'back' },
      ],
      cancel: 'back',
      // The highlight stays on the row you just changed.
      initial: c,
    });
    if (c === 'back') return;
    if (c === 'language') await switchLanguage(lang === 'sv' ? 'en' : 'sv');
    else if (c === 'difficulty') settings.difficulty = DIFFICULTIES[(DIFFICULTIES.indexOf(settings.difficulty) + 1) % DIFFICULTIES.length]!;
    else if (c === 'steerAssist') cycleSteerAssist();
    else if (c === 'tc') settings.tc = !settings.tc;
    else if (c === 'touch') {
      // Off → slider → tilt → off.
      if (!settings.touch) {
        settings.touch = true;
        settings.touchSteer = 'slider';
      } else if (settings.touchSteer === 'slider') {
        settings.touchSteer = 'tilt';
        // The menu tap is the gesture iOS wants before the sensors may be read.
        void requestTilt();
      } else settings.touch = false;
    }
    else if (c === 'resolution') setResolution(RESOLUTIONS[(RESOLUTIONS.indexOf(resolution()) + 1) % RESOLUTIONS.length]!);
    else if (c === 'lightBar') DARK_LIGHTS.forEach((l) => settings.setLightBar(l, null));
    else if (c === 'sound') settings.sound = !settings.sound;
    else if (c === 'menuSound') settings.menuSound = !settings.menuSound;
    else settings.voice = !settings.voice;
  }
}
