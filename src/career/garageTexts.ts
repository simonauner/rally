/** What the garage's menu (garageMenu.ts) says, in both languages. */

import { t } from '../i18n';

/** The places a mechanical part goes (Upgrade.slot), as the player reads them. */
const SLOTS: Record<string, string> = {
  intake: t('Luftintag', 'Air intake'),
  exhaust: t('Avgassystem', 'Exhaust system'),
  catalyst: t('Katalysator', 'Catalytic converter'),
  headers: t('Grenrör', 'Exhaust manifold'),
  cams: t('Kamaxlar', 'Camshafts'),
  camchange: t('Kamväxling', 'Cam change'),
  bottomend: t('Bottendel', 'Bottom end'),
  wastegate: 'Wastegate',
  turbohose: t('Turboslangar', 'Turbo hoses'),
  bov: t('Laddtrycksventil', 'Boost relief valve'),
  flywheel: t('Svänghjul', 'Flywheel'),
  displacement: t('Slagvolym', 'Displacement'),
  intercooler: t('Laddluftkylning', 'Charge cooling'),
  scoopduct: t('Luftkanal till laddluftkylaren', 'Duct to the intercooler'),
  induction: t('Förgasare och spjäll', 'Carburettors and throttles'),
  head: t('Topplock', 'Cylinder head'),
  ecu: t('Motorstyrning', 'Engine management'),
  downpipe: t('Nedrör', 'Downpipe'),
  boost: t('Laddtryck', 'Boost pressure'),
  antilag: t('Antilagsystem', 'Anti-lag system'),
  turbo: t('Turbo', 'Turbo'),
  turbokit: t('Turbosats', 'Turbo kit'),
  valvesprings: t('Ventilfjädrar', 'Valve springs'),
  gearbox: t('Växellåda', 'Gearbox'),
  ratios: t('Utväxling', 'Gear ratios'),
  final: t('Slutväxel', 'Final drive'),
  reardiff: t('Differential', 'Differential'),
  centerdiff: t('Mittdifferential', 'Centre differential'),
  launch: t('Starthjälp', 'Launch aid'),
  pads: t('Bromsbelägg', 'Brake pads'),
  brakecooling: t('Bromskylning', 'Brake cooling'),
  discs: t('Bromsskivor', 'Brake discs'),
  calipers: t('Bromsok', 'Brake calipers'),
  handbrake: t('Handbroms', 'Handbrake'),
  brakebias: t('Bromsbalans', 'Brake bias'),
  dampers: t('Stötdämpare', 'Dampers'),
  springs: t('Fjädrar', 'Springs'),
  coilovers: t('Fjädring och dämpning', 'Springs and dampers'),
  rearaxle: t('Bakaxel', 'Rear axle'),
  bracing: t('Chassistag', 'Chassis braces'),
  arb: t('Krängningshämmare', 'Anti-roll bars'),
  steering: t('Styrväxel', 'Steering rack'),
  tyres: t('Däckgummi', 'Tyre compound'),
  lightrims: t('Fälgarnas vikt', 'Rim weight'),
  strongrims: t('Fälgarnas styrka', 'Rim strength'),
  battery: t('Batteri', 'Battery'),
  interior: t('Inredning', 'Interior'),
  panels: t('Karosspaneler', 'Body panels'),
  bonnet: t('Motorhuv', 'Bonnet'),
  roof: t('Tak', 'Roof'),
  lid: t('Baklucka', 'Boot lid'),
  lightbar: t('Extraljus', 'Extra lights'),
  wing: t('Vinge', 'Wing'),
  sumpguard: t('Underredsskydd', 'Underbody guard'),
};
export const slotName = (slot: string) => SLOTS[slot] ?? slot;

/** The numbers a part can move (STATS in garageChoices.ts). */
export const STAT_NAMES = {
  power: t('Effekt', 'Power'),
  torque: t('Vridmoment', 'Torque'),
  mass: t('Vikt', 'Weight'),
  topSpeed: t('Toppfart, uppskattad', 'Top speed, estimated'),
  zeroTo100: t('0–100 km/h på grus', '0–100 km/h on gravel'),
  shift: t('Växlingstid', 'Shift time'),
  limiter: t('Varvtak', 'Rev limit'),
  spool: t('Turbohål', 'Turbo lag'),
  boost: t('Laddtryck', 'Boost pressure'),
  antilag: t('Laddtryck kvar utan gas', 'Boost kept off the throttle'),
  flywheel: t('Motorns tröghet', 'Engine inertia'),
  first: t('Högsta fart på ettan', 'Top speed in first gear'),
  launch: t('Startvarv med pedal', 'Pedal launch revs'),
  lock: t('Diffspärr', 'Diff lock'),
  centre: t('Mittdiffens spärr', 'Centre diff lock'),
  front: t('Drivkraft fram', 'Drive to the front'),
  grip: t('Grepp', 'Grip'),
  traction: t('0–60 km/h på snö', '0–60 km/h on snow'),
  stops: t('Hårda inbromsningar i rad', 'Hard stops in a row'),
  fade: t('Bromsarna tål', 'Brakes withstand'),
  cooling: t('Bromskylning', 'Brake cooling'),
  handbrake: t('Handbroms', 'Handbrake'),
  bias: t('Bromskraft fram', 'Braking at the front'),
  steer: t('Styrningens fart', 'Steering speed'),
  turnIn: t('Tid att svänga 45°', 'Time to turn 45°'),
  slide: t('Sladd i snabb vänster-höger', 'Slide in a quick left-right'),
  spring: t('Fjädrarnas styvhet', 'Spring stiffness'),
  damping: t('Dämpning', 'Damping'),
  arbFront: t('Krängningshämmare fram', 'Front anti-roll bar'),
  arbRear: t('Krängningshämmare bak', 'Rear anti-roll bar'),
  wheel: t('Hjulens tröghet', 'Wheel inertia'),
  downforce: t('Tryck bak i 100 km/h', 'Rear downforce at 100 km/h'),
  ground: t('Skada av markkänningar', 'Damage from ground hits'),
  wheelHit: t('Skada på hjul', 'Damage to wheels'),
};

export const BUY_AND_FIT = t('Köp och montera', 'Buy and fit');
export const FIT_FREE = t('Montera gratis', 'Fit for free');
export const CANCEL = t('Avbryt', 'Cancel');
export const RESTORE = t('Återställ original', 'Restore original');
export const FITTED = t('monterad', 'fitted');
export const OWNED = t('ägd', 'owned');
export const LOCKED = t('låst', 'locked');
export const ORIGINAL = t('Original', 'Original');

export const TABS = { performance: t('Prestanda', 'Performance'), looks: t('Utseende', 'Appearance'), builds: t('Sparade byggen', 'Saved builds') };

/** The class before and after, and what a change means for the car's next competition. */
export const classTitle = (from: number, to: number) => `${t('Klass', 'Class')} ${from === to ? from : `${from} → ${to}`}`;
export const classAbout = (from: number, to: number) =>
  to > from
    ? t('Bilen möter snabbare motstånd från nästa tävling. Du kan återgå gratis.', 'The car meets faster rivals from the next competition. You can go back for free.')
    : t('Bilen möter långsammare motstånd från nästa tävling. Du kan återgå gratis.', 'The car meets slower rivals from the next competition. You can go back for free.');

export const inChampionship = (where: string) =>
  t(`Bilen kör ett mästerskap: ${where}. Delar och inställningar är låsta som de anmäldes tills det är slut. Prova gärna, och ändra utseendet fritt.`, `The car is in a championship: ${where}. Parts and settings are locked as entered until it ends. Try things on, and change the looks freely.`);
export const RACING = t('Låst tills mästerskapet är slut eller avbrutet.', 'Locked until the championship is finished or retired from.');

export const buildAbout = t('Ett bygge sparar delar och inställningar, inte utseendet. Att byta är gratis och köper aldrig något.', 'A build saves parts and settings, not the looks. Changing is free and never buys anything.');

/** Suggested names: saved in Swedish, shown with tn(). */
export const BUILD_NAMES = ['Grus', 'Asfalt', 'Snö'];
