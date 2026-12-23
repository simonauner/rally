/** The countries' flags beside the crew's names, drawn as plain shapes: an emoji flag is only two letters on Windows. */

type C = CanvasRenderingContext2D;

const WHITE = '#ffffff';
const rows = (...colors: string[]) => (c: C, w: number, h: number) => colors.forEach((color, i) => ((c.fillStyle = color), c.fillRect(0, (i * h) / colors.length, w, h / colors.length)));
const columns = (...colors: string[]) => (c: C, w: number, h: number) => colors.forEach((color, i) => ((c.fillStyle = color), c.fillRect((i * w) / colors.length, 0, w / colors.length, h)));
/** A cross with its upright nearer the hoist, one colour over the other as [colour, width in shares of the height]. */
const cross = (field: string, ...arms: [string, number][]) => (c: C, w: number, h: number) => {
  c.fillStyle = field;
  c.fillRect(0, 0, w, h);
  for (const [color, k] of arms) {
    c.fillStyle = color;
    c.fillRect(0, (h - k * h) / 2, w, k * h);
    c.fillRect(w * 0.38 - (k * h) / 2, 0, k * h, h);
  }
};
const line = (c: C, color: string, width: number, ...at: number[]) => {
  c.strokeStyle = color;
  c.lineWidth = width;
  c.beginPath();
  for (let i = 0; i < at.length; i += 4) (c.moveTo(at[i]!, at[i + 1]!), c.lineTo(at[i + 2]!, at[i + 3]!));
  c.stroke();
};

/** By country code. `name` is Swedish, with English in EN_NAMES. */
export const FLAGS: Record<string, { name: string; draw: (c: C, w: number, h: number) => void }> = {
  SE: { name: 'Sverige', draw: cross('#006aa7', ['#fecc02', 0.2]) },
  NO: { name: 'Norge', draw: cross('#ba0c2f', [WHITE, 0.25], ['#00205b', 0.125]) },
  FI: { name: 'Finland', draw: cross(WHITE, ['#002f6c', 0.27]) },
  DK: { name: 'Danmark', draw: cross('#c8102e', [WHITE, 0.15]) },
  IS: { name: 'Island', draw: cross('#02529c', [WHITE, 0.22], ['#dc1e35', 0.11]) },
  EE: { name: 'Estland', draw: rows('#0072ce', '#000000', WHITE) },
  LV: { name: 'Lettland', draw: rows('#9e3039', '#9e3039', WHITE, '#9e3039', '#9e3039') },
  LT: { name: 'Litauen', draw: rows('#fdb913', '#006a44', '#c1272d') },
  PL: { name: 'Polen', draw: rows(WHITE, '#dc143c') },
  DE: { name: 'Tyskland', draw: rows('#000000', '#dd0000', '#ffce00') },
  NL: { name: 'Nederländerna', draw: rows('#ae1c28', WHITE, '#21468b') },
  AT: { name: 'Österrike', draw: rows('#ed2939', WHITE, '#ed2939') },
  BE: { name: 'Belgien', draw: columns('#000000', '#fae042', '#ed2939') },
  FR: { name: 'Frankrike', draw: columns('#0055a4', WHITE, '#ef4135') },
  IT: { name: 'Italien', draw: columns('#009246', WHITE, '#ce2b37') },
  IE: { name: 'Irland', draw: columns('#169b62', WHITE, '#ff883e') },
  ES: { name: 'Spanien', draw: rows('#aa151b', '#f1bf00', '#f1bf00', '#aa151b') },
  GB: {
    name: 'Storbritannien',
    draw: (c, w, h) => {
      c.fillStyle = '#012169';
      c.fillRect(0, 0, w, h);
      line(c, WHITE, h * 0.2, 0, 0, w, h, 0, h, w, 0);
      line(c, '#c8102e', h * 0.08, 0, 0, w, h, 0, h, w, 0);
      line(c, WHITE, h * 0.34, w / 2, 0, w / 2, h, 0, h / 2, w, h / 2);
      line(c, '#c8102e', h * 0.2, w / 2, 0, w / 2, h, 0, h / 2, w, h / 2);
    },
  },
  JP: {
    name: 'Japan',
    draw: (c, w, h) => {
      c.fillStyle = WHITE;
      c.fillRect(0, 0, w, h);
      c.fillStyle = '#bc002d';
      c.beginPath();
      c.arc(w / 2, h / 2, h * 0.3, 0, 2 * Math.PI);
      c.fill();
    },
  },
};
