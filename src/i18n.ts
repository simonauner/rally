/**
 * The UI language. A change reloads the page, so texts can be picked once, when the modules load.
 *
 * Texts are written in both languages where they are used, with t(). Names that are also identifiers (saved in
 * the history, records or party rooms, or compared in code) stay Swedish in the data and are translated by tn()
 * only when shown, so a career synced between devices in different languages stays the same.
 */

import type { Lang } from './physics/pacenotes';

const KEY = 'rally.lang';

interface Store {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}
// Reached through globalThis.window: the sync server (no DOM) imports this through the career rules, and the tests run in Node.
const storage = () => (globalThis as { window?: { localStorage: Store } }).window?.localStorage;

function read(): Lang | null {
  try {
    const v = storage()?.getItem(KEY);
    return v === 'sv' || v === 'en' ? v : null;
  } catch {
    return null;
  }
}

/** Swedish until picked, so players from before the choice keep it. */
export const lang: Lang = read() ?? 'sv';
/** Read each time: picking the language already shown saves it without a reload. */
export const languagePicked = () => read() !== null;

/** Saves the choice; true if the page must be reloaded to show it. False in private mode, where it can't be kept. */
export function saveLanguage(l: Lang): boolean {
  try {
    storage()!.setItem(KEY, l);
  } catch {
    return false;
  }
  return l !== lang;
}

export const t = <T>(sv: T, en: T): T => (lang === 'en' ? en : sv);

export const locale = t('sv-SE', 'en-GB');

/** A number with the language's decimal mark and a fixed number of decimals. */
export const decimal = (x: number, digits = 1) => t(x.toFixed(digits).replace('.', ','), x.toFixed(digits));

/** A place in a result: "3:a" or "3rd". */
export function ordinal(n: number) {
  const suffix = n % 100 >= 11 && n % 100 <= 13 ? 'th' : (['th', 'st', 'nd', 'rd'][n % 10] ?? 'th');
  return t(`${n}:a`, `${n}${suffix}`);
}

/** English for the Swedish names that are identifiers. Place, car, sponsor and driver names stay as they are. */
export const EN_NAMES: Record<string, string> = {
  // The player among the rivals.
  Du: 'You',
  // Championships.
  Ljungpokalen: 'Ljung Cup',
  Bakvagnscupen: 'Rear-drive Cup',
  Turbopokalen: 'Turbo Cup',
  Lättviktscupen: 'Lightweight Cup',
  Veteranpokalen: 'Vintage Cup',
  Fabriksmästarna: 'Works Masters',
  Midnattsjakten: 'Midnight Chase',
  Sladdorange: 'Drift orange',
  'Turboröda fälgar': 'Turbo red rims',
  'Mintgröna fälgar': 'Mint green rims',
  'Rallyockra': 'Rally ochre',
  'Isblå fälgar': 'Ice blue rims',
  Originalcupen: 'Stock Cup',
  Skogsrallyt: 'Forest Rally',
  Myrkullarallyt: 'Anthill Rally',
  Vinterrallyt: 'Winter Rally',
  Tallmoklassikern: 'Pine Heath Classic',
  Ljunghedsrallyt: 'Heather Moor Rally',
  Israllyt: 'Ice Rally',
  Höstrallyt: 'Autumn Rally',
  Kustrallyt: 'Coast Rally',
  Forsrallyt: 'Rapids Rally',
  Sjörallyt: 'Lake Rally',
  Sörmlandsrallyt: 'Sörmland Rally',
  Sommarrallyt: 'Summer Rally',
  Värmlandsrallyt: 'Värmland Rally',
  Vänerrallyt: 'Lake Vänern Rally',
  Midsommarrallyt: 'Midsummer Rally',
  Mästarfinalen: 'Masters Final',
  Västerbottensrallyt: 'Västerbotten Rally',
  Mälardalsrallyt: 'Mälardalen Rally',
  Dalarnarallyt: 'Dalarna Rally',
  // Stages that aren't places.
  Testbana: 'Test track',
  'Veckans utmaning': 'Weekly challenge',
  // Upgrade groups.
  Motor: 'Engine',
  Drivlina: 'Drivetrain',
  Bromsar: 'Brakes',
  Fjädring: 'Suspension',
  Kaross: 'Body',
  Däck: 'Tyres',
  // Parts.
  Sportluftfilter: 'Sports air filter',
  Sportavgassystem: 'Sports exhaust',
  Racekatalysator: 'Race catalytic converter',
  Sportgrenrör: 'Sports headers',
  Tävlingsavgassystem: 'Competition exhaust',
  Tävlingsgrenrör: 'Competition headers',
  Nedrör: 'Downpipe',
  'Vassare kamaxlar': 'Hotter camshafts',
  'Smidda kolvar': 'Forged pistons',
  Racelåda: 'Race gearbox',
  Spärrdiff: 'Limited-slip diff',
  Racebelägg: 'Race brake pads',
  'Borrade bromsskivor': 'Drilled brake discs',
  'Större bromsskivor': 'Bigger brake discs',
  'Ställbara gasstötdämpare': 'Adjustable gas dampers',
  Sportfjädrar: 'Sports springs',
  'Ställbara krängningshämmare': 'Adjustable anti-roll bars',
  Rallydäck: 'Rally tyres',
  'Justerbar wastegate': 'Adjustable wastegate',
  'Kortare turboslangar': 'Shorter turbo hoses',
  'Blow-off-ventil': 'Blow-off valve',
  'Lättat svänghjul': 'Lightened flywheel',
  'Större motorblock': 'Bigger engine block',
  Laddluftkylare: 'Intercooler',
  'Dubbla förgasare': 'Twin carburettors',
  'Vevaxel med längre slag': 'Long-stroke crankshaft',
  'Portat topplock': 'Ported cylinder head',
  'Svetsad diff': 'Welded diff',
  'Förstärkt handbroms': 'Uprated handbrake',
  'Snabbare styrväxel': 'Quicker steering rack',
  // A removed part, still named in saved history.
  'Bakre krängningshämmare': 'Rear anti-roll bar',
  'Urplockad inredning': 'Stripped interior',
  'Motorhuv i kolfiber': 'Carbon fibre bonnet',
  'Tak i kolfiber': 'Carbon fibre roof',
  'Baklucka i kolfiber': 'Carbon fibre boot lid',
  'Plastrutor och glasfiberluckor': 'Plastic windows and glass-fibre lids',
  Hasplåt: 'Sump guard',
  'Förstärkta fälgar': 'Reinforced rims',
  'Lätta fälgar': 'Light wheels',
  Extraljus: 'Auxiliary lights',
  Takvinge: 'Roof wing',
  Bakluckevinge: 'Boot lid wing',
  'Programmerbar motorstyrning': 'Programmable ECU',
  Tävlingsinsug: 'Competition intake',
  'Lätt svänghjul': 'Light flywheel',
  Klolåda: 'Dog box',
  Lamellspärr: 'Plate diff',
  Fyrkolvsok: 'Four-pot calipers',
  'Hydraulisk handbroms': 'Hydraulic handbrake',
  'Justerbara coilovers': 'Adjustable coilovers',
  Lättviktskaross: 'Lightweight body',
  Tävlingsdäck: 'Competition tyres',
  'Närstegad låda': 'Close-ratio gearbox',
  'Launch control': 'Launch control',
  'Separata gasspjäll': 'Individual throttle bodies',
  'Större laddluftkylare': 'Bigger intercooler',
  'Högre laddtryck': 'More boost',
  Antilag: 'Anti-lag',
  'Justerbar mittdiff': 'Adjustable centre diff',
  Bromsbalansventil: 'Brake bias valve',
  // A removed part, still named in saved history.
  Torrsumpssmörjning: 'Dry-sump lubrication',
  Tävlingskammar: 'Racing camshafts',
  'Lätt turbohjul': 'Light turbo wheel',
  'Lika långa grenrör': 'Equal-length headers',
  'Kort slutväxelpaket': 'Short final drive',
  'Lätt bakparti': 'Light rear end',
  'Sekventiell låda': 'Sequential gearbox',
  'Hårdare ventilfjädrar': 'Stiffer valve springs',
  '20-ventilstopp': '20-valve head',
  'Stor tävlingsturbo': 'Big competition turbo',
  Kevlarkaross: 'Kevlar body',
  'Luftburk med kalluft': 'Cold-air box',
  'Rostfritt avgassystem': 'Stainless exhaust',
  Rallykammar: 'Rally camshafts',
  'Förstärkta vevstakar': 'Reinforced rods',
  'Balanserad bottendel': 'Balanced bottom end',
  Tävlingssvänghjul: 'Competition flywheel',
  'Ställbar slutväxel': 'Adjustable final drive',
  Sportstolar: 'Sports seats',
  Tävlingsinredning: 'Competition interior',
  Turbosats: 'Turbo kit',
  'Extrem turbosats': 'Extreme turbo kit',
  'Större turbo': 'Bigger turbo',
  'Förstärkt låda med täta växlar': 'Reinforced close-ratio gearbox',
  Högkompressionsmotor: 'High-compression engine',
  'Korta rallyväxlar': 'Short rally gears',
  'Ställbar bakaxel': 'Adjustable rear axle',
  Chassistag: 'Chassis braces',
  Bromskylning: 'Brake cooling',
  'Ställbar kamväxling': 'Adjustable cam change',
  Högkompressionskolvar: 'High-compression pistons',
  'Avstämda insugsrör': 'Tuned intake trumpets',
  'Grenrör för höga varv': 'High-rev headers',
  'Stort kylpaket': 'Big cooling pack',
  'Liten snabb turbo': 'Small quick turbo',
  'Lätt batteri i bagaget': 'Light battery in the boot',
  'Större kanal till laddluftkylaren': 'Bigger duct to the intercooler',
  'Fjädring för grova vägar': 'Rough-road suspension',
  'Ställbar bakdiff': 'Adjustable rear diff',
  'Ställbar vinge': 'Adjustable wing',
  // Paints: the factory's by car and level (CAR_PAINTS), then those for every car.
  Mörkröd: 'Dark red',
  Silver: 'Silver',
  Vinröd: 'Wine red',
  Mörkgrå: 'Dark grey',
  Gräddvit: 'Cream white',
  Kolgrå: 'Charcoal',
  Varmsilver: 'Warm silver',
  Tegelröd: 'Brick red',
  Blågrå: 'Blue grey',
  Sandbeige: 'Sand beige',
  Isblå: 'Ice blue',
  Mässing: 'Brass',
  Rostorange: 'Rust orange',
  Kritvit: 'Chalk white',
  Silvergrön: 'Silver green',
  Kastanjebrun: 'Chestnut brown',
  Djupblå: 'Deep blue',
  Jadegrön: 'Jade green',
  Senapsgul: 'Mustard yellow',
  Mörkviolett: 'Dark violet',
  Dimblå: 'Mist blue',
  Smaragdgrön: 'Emerald green',
  Klarblå: 'Bright blue',
  Flaskgrön: 'Bottle green',
  Djupsvart: 'Deep black',
  Solgul: 'Sun yellow',
  Körsbärsröd: 'Cherry red',
  Silvergrå: 'Silver grey',
  Stålgrå: 'Steel grey',
  Banröd: 'Track red',
  Havsturkos: 'Sea turquoise',
  Nattblå: 'Night blue',
  'Fria kulörer': 'Free colours',
  'Tävlingsbilarnas fälgar': "The rally cars' rims",
  Polarvit: 'Polar white',
  Midnattsblå: 'Midnight blue',
  Racinggrön: 'Racing green',
  Signalgul: 'Signal yellow',
  Tävlingsröd: 'Competition red',
  Lavaorange: 'Lava orange',
  Mattsvart: 'Matt black',
  Guld: 'Gold',
  // Paints earned by a car's level.
  Grafit: 'Graphite',
  Silverpil: 'Silver arrow',
  Mästarpurpur: 'Champion purple',
  Veteranlack: 'Veteran paint',
  'Elitvioletta fälgar': 'Elite violet rims',
  'Hoshiblå fälgar': 'Hoshi blue rims',
  'Vita fälgar': 'White rims',
  Bronsfälgar: 'Bronze rims',
  'Svarta fälgar': 'Black rims',
  // Achievements, saved in the history as "Prestation: <name>", or "Prestationer" for several at once.
  Prestationer: 'Achievements',
  'Hundra kilometer': 'A hundred kilometres',
  'Tusen kilometer': 'A thousand kilometres',
  'Femtusen kilometer': 'Five thousand kilometres',
  Trogen: 'Loyal',
  'Första guldet': 'First gold',
  Guldsamlare: 'Gold collector',
  Guldgruva: 'Gold mine',
  'Guld rakt igenom': 'Gold all the way',
  'Felfri etapp': 'Flawless stage',
  Varsam: 'Gentle touch',
  'Felfritt mästerskap': 'Flawless championship',
  'Ingen service': 'No service',
  'Första segern': 'First win',
  'Klass 1 avklarad': 'Class 1 completed',
  'Klass 2 avklarad': 'Class 2 completed',
  'Klass 3 avklarad': 'Class 3 completed',
  'Klass 4 avklarad': 'Class 4 completed',
  Långdistans: 'Long haul',
  Guldpokaler: 'Gold trophies',
  Samlare: 'Collector',
  'Fullt garage': 'Full garage',
  Allround: 'All-rounder',
  Veteran: 'Veteran',
  Stamgäst: 'Regular',
  Pallen: 'Podium',
  Partyprisse: 'Party animal',
  Underdog: 'Underdog',
  Original: 'Original',
  // What the garage changes on a car.
  Lack: 'Paint',
  Fälgar: 'Rims',
  Fälgfärg: 'Rim colour',
  'Motorhuvens yta': 'Bonnet finish',
  'Takets yta': 'Roof finish',
  'Bakluckans yta': 'Boot lid finish',
  'Synlig kolfiberväv': 'Visible carbon weave',
  'Lackerad motorhuv': 'Painted bonnet',
  'Lackerat tak': 'Painted roof',
  'Lackerad baklucka': 'Painted boot lid',
  // Decor (docs/garage/10.md).
  Lackfinish: 'Paint finish',
  'Matt lack': 'Matt',
  Metallic: 'Metallic',
  Ränder: 'Stripes',
  'Inga ränder': 'No stripes',
  Sidorand: 'Side stripe',
  'Bred rand': 'Wide stripe',
  'Dubbla ränder': 'Double stripes',
  Randfärg: 'Stripe colour',
  'Klassiska rallyränder': 'Classic rally stripes',
  'Historiska ränder': 'Historic stripes',
  'Turkosa stänklappar': 'Turquoise mud flaps',
  Dörrskylt: 'Door plate',
  Modellskylt: 'Model plate',
  Jubileumsdekal: 'Anniversary strip',
  Tävlingsidentitet: 'Race identity',
  Startnummer: 'Start number',
  Förare: 'Driver',
  Kartläsare: 'Co-driver',
  'Förarens flagga': "Driver's flag",
  'Kartläsarens flagga': "Co-driver's flag",
  'Ingen flagga': 'No flag',
  Detaljer: 'Details',
  Stänklappar: 'Mud flaps',
  'Stänklapparnas färg': 'Mud flap colour',
  Bogseröglor: 'Tow hooks',
  Huvlås: 'Bonnet pins',
  Vindrutedekal: 'Windscreen strip',
  'Vindrutedekalens färg': 'Windscreen strip colour',
  Strålkastartejp: 'Headlamp tape',
  'Tejpade strålkastare': 'Taped headlamps',
  Vit: 'White',
  Svart: 'Black',
  Röd: 'Red',
  Blå: 'Blue',
  Gul: 'Yellow',
  Orange: 'Orange',
  Grön: 'Green',
  Grå: 'Grey',
  Sverige: 'Sweden',
  Norge: 'Norway',
  Finland: 'Finland',
  Danmark: 'Denmark',
  Island: 'Iceland',
  Estland: 'Estonia',
  Lettland: 'Latvia',
  Litauen: 'Lithuania',
  Polen: 'Poland',
  Tyskland: 'Germany',
  Nederländerna: 'Netherlands',
  Österrike: 'Austria',
  Belgien: 'Belgium',
  Frankrike: 'France',
  Italien: 'Italy',
  Irland: 'Ireland',
  Spanien: 'Spain',
  Storbritannien: 'United Kingdom',
  Japan: 'Japan',
  // Liveries.
  Fabriksteamet: 'Works team',
  'Svarta turbon': 'The black turbo',
  Bruksteamet: 'Ironworks team',
  Kitcar: 'Kit car',
  Tricolore: 'Tricolour',
  Klassiker: 'Classic',
  'Grupp A': 'Group A',
  'Tre ränder': 'Three stripes',
  'Grupp B': 'Group B',
  Stjärnblå: 'Star blue',
  // Medals.
  guld: 'gold',
  silver: 'silver',
  brons: 'bronze',
  // Surfaces, tyres and weather.
  Asfalt: 'Tarmac',
  Grus: 'Gravel',
  Lera: 'Mud',
  Snö: 'Snow',
  Snövall: 'Snowbank',
  Vatten: 'Water',
  Asfaltsdäck: 'Tarmac tyres',
  Grusdäck: 'Gravel tyres',
  Friktionsdäck: 'Friction tyres',
  Dubbdäck: 'Studded tyres',
  soligt: 'sunny',
  klart: 'clear',
  'soligt, våta vägar': 'sunny, wet roads',
  'klart, våta vägar': 'clear, wet roads',
  'mulet, våta vägar': 'overcast, wet roads',
  regn: 'rain',
  dimma: 'fog',
  mulet: 'overcast',
  snöfall: 'snowfall',
  tö: 'thaw',
  // Cameras.
  'bakifrån nära': 'chase, close',
  'bakifrån långt': 'chase, far',
  motorhuv: 'bonnet',
  förarvy: 'driver view',
  uppifrån: 'top down',
  'sidovy (skador)': 'side (damage)',
};

/**
 * An identifier as shown to the player: a name in EN_NAMES, or a text built from them the way the history saves
 * it (a reversed stage, a paint, rims, a livery or achievement, a car's level, a weekly placing). Anything else, such as a place name, is returned as it is.
 */
export function tn(name: string): string {
  if (lang === 'sv') return name;
  const known = Object.hasOwn(EN_NAMES, name) ? EN_NAMES[name] : undefined;
  if (known) return known;
  const prefixed = /^(Lack|Fälgar|Tävlingsdekor|Prestation): (.*)$/.exec(name);
  if (prefixed) return `${{ Lack: 'Paint', Fälgar: 'Rims', Tävlingsdekor: 'Livery', Prestation: 'Achievement' }[prefixed[1]!]}: ${tn(prefixed[2]!)}`;
  const level = /^Nivå (\d+)$/.exec(name);
  if (level) return `Level ${level[1]}`;
  const placing = /^(\d+):a av (\d+)$/.exec(name);
  if (placing) return `${ordinal(Number(placing[1]))} of ${placing[2]}`;
  return name.replace(/ baklänges$/, ' reverse');
}
