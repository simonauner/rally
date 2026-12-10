/**
 * The menus' display face (Barlow Condensed, OFL), for labels, values and times; the big outlined headings stay the
 * system's. Only woff2 and only the weights in use, since build:single inlines every font file it is pointed at.
 */
import semibold from '@fontsource/barlow-condensed/files/barlow-condensed-latin-600-normal.woff2';
import boldItalic from '@fontsource/barlow-condensed/files/barlow-condensed-latin-700-italic.woff2';
import extrabold from '@fontsource/barlow-condensed/files/barlow-condensed-latin-800-normal.woff2';

for (const [url, weight, style] of [
  [semibold, '600', 'normal'],
  [boldItalic, '700', 'italic'],
  [extrabold, '800', 'normal'],
] as const)
  document.fonts.add(new FontFace('Barlow Condensed', `url(${url}) format('woff2')`, { weight, style, display: 'swap' }));
