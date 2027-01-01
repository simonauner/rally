import { DAILY_BONUS, formatMoney } from './career/career';
import { t } from './i18n';
import { keyTip, type Action } from './keybinds';
import { padButtonsFor } from './gamepad';

type Device = 'keyboard' | 'pad' | 'touch';

/** The tip about the lamps, always shown before a championship's first dark stage. */
const lampTip = (keyTip: (action: Action) => string | null) => {
  const l = keyTip('lightBar');
  return l && t(`Skifta lampor med ${l}: halvljus, helljus och extraljus om bilen har en ramp.`, `Switch lamps with ${l}: low beam, high beam, and the light bar if the car has one.`);
};

/** One of these shows at random on the loading screen; a tip about keys the player has unbound is left out. */
const TIPS: ((keyTip: (action: Action) => string | null) => string | null)[] = [
  () => t('Släpp gasen och tryck den i botten igen, så växlar automatlådan ner (kickdown).', 'Lift off the throttle and floor it again, and the automatic shifts down (kickdown).'),
  (keyTip) => {
    const hb = keyTip('handbrake');
    return hb && t(`Dra handbromsen (${hb}) i snäva kurvor för att få bakvagnen att svänga.`, `Pull the handbrake (${hb}) in tight corners to swing the rear round.`);
  },
  (keyTip) => {
    const r = keyTip('recover');
    return r && t(`Hamnat i diket? Tryck ${r} för att komma tillbaka på vägen.`, `In the ditch? Press ${r} to get back on the road.`);
  },
  () => t('Rätt däck för underlaget gör stor skillnad. Däcken väljs före start.', 'The right tyres for the surface make a big difference. You pick them before the start.'),
  () => t('Lyssna på kartläsaren: 1 är den snävaste kurvan, 6 den mildaste.', 'Listen to the co-driver: 1 is the tightest corner, 6 the gentlest.'),
  (keyTip) => {
    const g = keyTip('ghost');
    return g && t(`Spökbilen visar ditt bästa åk. Slå av och på den med ${g}.`, `The ghost shows your best run. Toggle it with ${g}.`);
  },
  (keyTip) => {
    const [m, up, down] = [keyTip('manual'), keyTip('shiftUp'), keyTip('shiftDown')];
    return m && up && down && t(`Tryck ${m} för manuell låda och växla med ${up} och ${down}.`, `Press ${m} for a manual gearbox and shift with ${up} and ${down}.`);
  },
  () => t(`Kom tillbaka varje dag för en bonus på ${formatMoney(DAILY_BONUS)}.`, `Come back every day for a bonus of ${formatMoney(DAILY_BONUS)}.`),
  (keyTip) => {
    const c = keyTip('camera');
    return c && t(`Tryck ${c} för att byta kameravinkel.`, `Press ${c} to change the camera angle.`);
  },
  lampTip,
  (keyTip) => {
    const b = keyTip('lookBehind');
    return b && t(`Håll in ${b} för att titta bakåt.`, `Hold ${b} to look behind.`);
  },
];

export function loadingTips(device: Device, firstDrive: boolean, ownGhost: boolean, firstDark = false): string[] {
  const button = (action: Action) => {
    if (device === 'touch' || (action === 'ghost' && !ownGhost)) return null;
    return device === 'pad' ? padButtonsFor(action).join('/') || null : keyTip(action);
  };
  if (firstDrive && device === 'touch') {
    return [t(
      'Dra höger tumme uppåt för gas och nedåt för broms. Styr med vänster tumme eller luta telefonen.',
      'Slide your right thumb up to accelerate and down to brake. Steer with your left thumb or tilt your phone.',
    )];
  }
  if (firstDrive) {
    const basics = ([
      ['throttle', t('Gas', 'Throttle')],
      ['left', t('Vänster', 'Left')],
      ['right', t('Höger', 'Right')],
      ['brake', t('Broms', 'Brake')],
    ] as const).flatMap(([action, label]) => {
      const key = button(action);
      return key ? [label + ' ' + key] : [];
    });
    return [basics.join(' · ') || t('Bromsa före kurvan, styr in och öka gasen försiktigt på vägen ut.', 'Brake before the turn, steer in and ease onto the throttle on exit.')];
  }
  const lamps = firstDark && lampTip(button);
  if (lamps) return [lamps];
  return TIPS.map((f) => f(button)).filter((s): s is string => !!s);
}
