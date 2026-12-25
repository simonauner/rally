import mistImg from './assets/mist.webp';
import skogsrallytImg from './assets/champ-skogsrallyt.webp';
import myrkullarallytImg from './assets/champ-myrkullarallyt.webp';
import vinterrallytImg from './assets/champ-vinterrallyt.webp';
import forsrallytImg from './assets/champ-forsrallyt.webp';
import tallmoklassikernImg from './assets/champ-tallmoklassikern.webp';
import ljunghedsrallytImg from './assets/champ-ljunghedsrallyt.webp';
import israllytImg from './assets/champ-israllyt.webp';
import hostrallytImg from './assets/champ-hostrallyt.webp';
import sjorallytImg from './assets/champ-sjorallyt.webp';
import kustrallytImg from './assets/champ-kustrallyt.webp';
import sormlandsrallytImg from './assets/champ-sormlandsrallyt.webp';
import sommarrallytImg from './assets/champ-sommarrallyt.webp';
import malardalsrallytImg from './assets/champ-malardalsrallyt.webp';
import dalarnarallytImg from './assets/champ-dalarnarallyt.webp';
// The long championships show one of their stages' pictures.
import larssaterImg from './assets/stage-larssater.webp';
import svartanaImg from './assets/stage-svartana.webp';
import olofslundImg from './assets/stage-olofslund.webp';
import bergtjarnenImg from './assets/stage-bergtjarnen.webp';

/**
 * The championships' images, the same in career and free driving: a view from one of its stages that tells it
 * from the others, captured in game in dry weather (tools/stagePhotos.html).
 */
export const CHAMPIONSHIP_IMAGES: Record<string, string> = {
  skogsrallyt: skogsrallytImg,
  myrkullarallyt: myrkullarallytImg,
  vinterrallyt: vinterrallytImg,
  forsrallyt: forsrallytImg,
  tallmoklassikern: tallmoklassikernImg,
  ljunghedsrallyt: ljunghedsrallytImg,
  israllyt: israllytImg,
  hostrallyt: hostrallytImg,
  sjorallyt: sjorallytImg,
  kustrallyt: kustrallytImg,
  sormlandsrallyt: sormlandsrallytImg,
  sommarrallyt: sommarrallytImg,
  varmlandsrallyt: larssaterImg,
  vanerrallyt: svartanaImg,
  midsommarrallyt: olofslundImg,
  vasterbottensrallyt: bergtjarnenImg,
  malardalsrallyt: malardalsrallytImg,
  dalarnarallyt: dalarnarallytImg,
};

const classFiles = import.meta.glob<string>('./assets/class-*.webp', { eager: true, import: 'default' });

/**
 * A car class's picture, behind the career's tabs and a class without a car built for it: one of its cars on a stage at dusk (see "Menus" in README.md). A 4K
 * screen gets the 4K version (index.html decides), others the smaller one so they need not load it.
 */
export const classImage = (tier: number): string | undefined =>
  (document.documentElement.dataset.pictureSize === '4k' ? classFiles[`./assets/class-${tier}-4k.webp`] : undefined) ?? classFiles[`./assets/class-${tier}.webp`];

const carFiles = import.meta.glob<string>('./assets/car-*.webp', { eager: true, import: 'default' });

/** A car's own picture on a stage at dusk, placed clear of the class page's text panels (tools/stagePhotos.html); the 4K version as for `classImage`. */
export const carImage = (car: string, highRes = document.documentElement.dataset.pictureSize === '4k'): string | undefined =>
  (highRes ? carFiles[`./assets/${carFile(car)}-4k.webp`] : undefined) ?? carFiles[`./assets/${carFile(car)}.webp`];

/** Its file in src/assets, without .webp: car-<name lowercased, accents dropped, other characters as dashes>. */
export const carFile = (car: string) => `car-${car.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-')}`;

const stageFiles = import.meta.glob<string>('./assets/stage-*.webp', { eager: true, import: 'default' });

/** The stage's image: what makes it distinctive (bridge, farm, lake, view …), in dry weather. */
export const stageImage = (name: string): string | undefined => stageFiles[`./assets/${stageFile(name)}.webp`];

/** What a page about a stage lies over: its image, or for a stage without one the mist its map from the air comes out of (index.html, .stagemap.real). */
export const stageBackdrop = (name: string): string => stageImage(name) ?? mistImg;

/** Its file in src/assets, without .webp: stage-<name without å, ä, ö>. */
export const stageFile = (name: string) => `stage-${name.toLowerCase().replace(/[åä]/g, 'a').replace(/ö/g, 'o').replace(/ /g, '-')}`;

const mapFiles = import.meta.glob<string>('./assets/map-*.json', { eager: true, import: 'default', query: '?url' });

/** The file with the land around a stage (tools/stages/maps.py), which aerial.ts paints and STAGE_MAPS places. */
export const mapData = (name: string): string | undefined => mapFiles[`./assets/${stageFile(name).replace('stage-', 'map-').replace(/–/g, '-')}.json`];
