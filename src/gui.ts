import GUI from 'lil-gui';
import { t, tn } from './i18n';
import type { Car } from './physics/car';
import type { TyreType } from './physics/surfaces';

export interface GuiActions {
  teleport: (name: string) => void;
  repair: () => void;
}

/** Tuning panel: everything can be changed while driving. */
export function createGui(car: Car, places: [label: string, key: string][], actions: GuiActions, view: { vectors: boolean }) {
  const gui = new GUI({ title: t('Trimning', 'Tuning'), width: 290 });
  const p = car.params;

  const tyre = gui.addFolder(tn('Däck'));
  const tyreChoices: Record<string, TyreType> = { [tn('Grusdäck')]: 'gravel', [tn('Asfaltsdäck')]: 'tarmac', [tn('Vinterdäck')]: 'snow' };
  tyre.add(p, 'tyre', tyreChoices).name(t('Typ', 'Type'));
  tyre.add(p, 'gripScale', 0.4, 1.6, 0.01).name(t('Gripmultiplikator', 'Grip multiplier'));

  const susp = gui.addFolder(tn('Fjädring'));
  susp.add(p.susp, 'kFront', 12000, 60000, 500).name(t('Fjäder fram (N/m)', 'Front spring (N/m)'));
  susp.add(p.susp, 'kRear', 12000, 60000, 500).name(t('Fjäder bak (N/m)', 'Rear spring (N/m)'));
  susp.add(p.susp, 'bump', 500, 6000, 50).name(t('Dämpning ihop', 'Bump damping'));
  susp.add(p.susp, 'rebound', 500, 8000, 50).name(t('Dämpning isär', 'Rebound damping'));
  susp.add(p.susp, 'arbFront', 0, 40000, 500).name(t('Krängn.hämmare fram', 'Front anti-roll bar'));
  susp.add(p.susp, 'arbRear', 0, 40000, 500).name(t('Krängn.hämmare bak', 'Rear anti-roll bar'));

  const brakes = gui.addFolder(tn('Bromsar'));
  brakes.add(p.brake, 'total', 1500, 9000, 50).name(t('Bromsmoment', 'Brake torque'));
  brakes.add(p.brake, 'bias', 0.35, 0.85, 0.01).name(t('Balans fram', 'Front bias'));

  const drive = gui.addFolder(tn('Drivlina'));
  drive.add(p, 'frontShare', 0, 1, 0.05).name(t('Moment till fram (0 = RWD)', 'Torque to front (0 = RWD)'));
  drive.add(p.diff, 'lock', 0, 1, 0.01).name(t('Differentialspärr', 'Diff lock'));
  drive.add(p.diff, 'preload', 0, 300, 5).name(t('Förspänning (Nm)', 'Preload (Nm)'));

  const assists = gui.addFolder(t('Hjälpmedel', 'Assists'));
  assists.add(car.assists, 'abs').name('ABS');
  assists.add(car.assists, 'tc').name(t('Antispinn', 'Traction control'));
  assists.add(car.assists, 'steerAssist', 0, 1, 0.05).name(t('Motstyrning', 'Countersteering'));
  assists.add(car.assists, 'caster', 0, 1, 0.05).name(t('Caster (släppt ratt)', 'Caster (hands off)'));

  const test = gui.addFolder(t('Testplatser', 'Test spots'));
  for (const [label, key] of places) test.add({ go: () => actions.teleport(key) }, 'go').name(label);
  test.add({ repair: actions.repair }, 'repair').name(t('Reparera bilen', 'Repair the car'));

  // listen() keeps the box in step when F3 flips the value.
  gui.addFolder(t('Visa', 'Show')).add(view, 'vectors').name(t('Kraftvektorer (F3)', 'Force vectors (F3)')).listen();

  gui.close();
  gui.open();
  tyre.open();
  return gui;
}
