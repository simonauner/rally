import { t, tn } from '../i18n';
import { STAGE_LENGTHS } from '../physics/real/lengths';
import { stageByName, surfaceShares } from '../physics/stage';
import { SURFACES, type SurfaceId } from '../physics/surfaces';
import type { ChampionshipDef } from './championship';
import { hasServiceBefore } from './eventRules';

/** A shared silhouette on the event poster, the start banner and the cabinet trophy. */
export function rallyMark(id: string) {
  switch (id) {
    case 'forsrallyt':
      return { ink: '#4ff5d5', local: 'r05', path: 'M12 1H22L14 10H20L4 23L10 13H3Z' };
    case 'vasterbottensrallyt':
      return { ink: '#ffc469', local: 'r07', path: 'M12 0L13 5L18 6L13 7L12 12L11 7L6 6L11 5ZM0 22L7 9L13 18L17 11L24 22Z' };
  }
}

/** What to plan for before the weather is rolled. Keep the names and route data in the calendar. */
function introduction(id: string) {
  switch (id) {
    case 'skogsrallyt': return t('Hitta rytmen i skogen. Du får prova Åsterud åt båda håll.', 'Find your rhythm in the forest. You’ll drive Åsterud both ways.');
    case 'tallmoklassikern': return t('Teknikprov i dagsljus. Minns du kurvorna i Lindås efter Lungsund?', 'A daylight test of technique. Will you remember the bends of Lindås after Lungsund?');
    case 'myrkullarallyt': return t('Två långa öppningssträckor. Hitta farten redan i gryningen.', 'Two long opening stages. Find your pace at first light.');
    case 'ljunghedsrallyt': return t('Spara lite kraft till Broby. Där vänder du i skymningen.', 'Save some energy for Broby. You turn around there at dusk.');
    case 'vinterrallyt': return t('Snöspecialisternas favorit. Håll lyktorna hela till nattfinalen.', 'A favourite with snow specialists. Protect your headlights for the night finale.');
    case 'forsrallyt': return t('Snösprint. Fyra korta sträckor och ont om tid att ta igen en miss.', 'Snow sprint. Four short stages leave little time to recover from a mistake.');
    case 'sommarrallyt': return t('Efter Stora-Åsa krymper sträckorna till nästan halva längden.', 'After Stora-Åsa the stages shrink to nearly half the distance.');
    case 'israllyt': return t('Precision på snö. Sätt bromspunkterna åt båda håll vid Flarkån.', 'Precision on snow. Nail your braking points both ways at Flarkån.');
    case 'sjorallyt': return t('Sju sjönära sträckor. Håll jämn fart från gryning till skymning.', 'Seven lakeside stages. Hold a steady pace from dawn to dusk.');
    case 'kustrallyt': return t('En hel dag på snö. Håll en ren linje på returen i Ristråsk.', 'A full day on snow. Keep a clean line on the return through Ristråsk.');
    case 'hostrallyt': return t('Höstvädret kan slå om. Se upp för regn och dimma.', 'Autumn weather can turn. Watch out for rain and fog.');
    case 'sormlandsrallyt': return t('Asfalt i öppningen, sedan tre långa grussträckor på slutet.', 'Tarmac on the opener, then three long gravel runs to finish.');
    case 'varmlandsrallyt': return t('Första långprovet. Från Grinsbol kör du ända till Åsterud utan service.', 'Your first endurance test. From Grinsbol you run all the way to Åsterud without service.');
    case 'vanerrallyt': return t('Kort uppvärmning till Ölmskog. Sedan nästan två mil till nästa service.', 'A short warm-up to Ölmskog. Then nearly 20 km to the next service.');
    case 'malardalsrallyt': return t('Underlaget skiftar. En femtedel av fjärde sträckan är asfalt.', 'Grip changes. A fifth of stage four is tarmac.');
    case 'vasterbottensrallyt': return t('Snömaraton. Både första och sista sträckan är över 25 km.', 'Snow marathon. The first and last stages each run over 25 km.');
    case 'dalarnarallyt': return t('Tempoväxling. Efter korta Nya Larsbo väntar 23 km till Matsbo.', 'A change of pace. The short Nya Larsbo sprint leads into 23 km to Matsbo.');
    case 'midsommarrallyt': return t('Prestige över nio sträckor. Allt kan avgöras på drygt två kilometer i Knutsberg.', 'Nine stages for top honours. It could all come down to two kilometres in Knutsberg.');
    default: return '';
  }
}

export function championshipPreview(def: ChampionshipDef) {
  const surfaces = new Set<string>();
  const lights = { day: t('dag', 'day'), dawn: t('gryning', 'dawn'), dusk: t('skymning', 'dusk'), night: t('natt', 'night') };
  const legs = def.legs.map((name, i) => {
    const stage = stageByName(name)!;
    for (const [id] of Object.entries(surfaceShares(stage)).sort((a, b) => b[1] - a[1]))
      surfaces.add(tn(SURFACES[id as SurfaceId].name).toLowerCase());
    return { name, km: STAGE_LENGTHS[name]! / 1000, light: lights[stage.light ?? 'day'], service: hasServiceBefore(def, i + 1) };
  });
  const first = legs[0]!.light;
  const last = legs[legs.length - 1]!.light;
  return { legs, intro: introduction(def.id), surface: [...surfaces].join(' / '), light: first === last ? first : first + ' → ' + last };
}
