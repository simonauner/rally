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
import traforsrallytImg from './assets/champ-traforsrallyt.webp';
import sormlandsrallytImg from './assets/champ-sormlandsrallyt.webp';
import sommarrallytImg from './assets/champ-sommarrallyt.webp';
import malardalsrallytImg from './assets/champ-malardalsrallyt.webp';
import dalarnarallytImg from './assets/champ-dalarnarallyt.webp';
// The long championships show one of their stages' pictures.
import larssaterImg from './assets/stage-larssater.webp';
import svartanaImg from './assets/stage-svartana.webp';
import stocksjoImg from './assets/stage-stocksjo.webp';
import bergtjarnenImg from './assets/stage-bergtjarnen.webp';

/**
 * The championships' images, the same in career and free driving: the view from the bonnet at the start of a
 * stage in each championship, captured in game in dry weather.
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
  traforsrallyt: traforsrallytImg,
  sormlandsrallyt: sormlandsrallytImg,
  sommarrallyt: sommarrallytImg,
  varmlandsrallyt: larssaterImg,
  vanerrallyt: svartanaImg,
  midsommarrallyt: stocksjoImg,
  vasterbottensrallyt: bergtjarnenImg,
  malardalsrallyt: malardalsrallytImg,
  dalarnarallyt: dalarnarallytImg,
};

const stageFiles = import.meta.glob<string>('./assets/stage-*.webp', { eager: true, import: 'default' });

/**
 * The stage's image: the bonnet view in dry weather just before what makes it distinctive (farm, lake,
 * power line, crest …), in src/assets/stage-<name without å, ä, ö>.webp.
 */
export function stageImage(name: string): string | undefined {
  const slug = name.toLowerCase().replace(/[åä]/g, 'a').replace(/ö/g, 'o').replace(/ /g, '-');
  return stageFiles[`./assets/stage-${slug}.webp`];
}
