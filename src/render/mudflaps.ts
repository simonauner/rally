import type { CarModel } from '../physics/params';

/** Fraction of wheel spray that gets past a fitted flap. */
export const FLAP_SPRAY = 0.45;

/** Millimetres in body space. Each row follows the back wall of the wheel well
 * from the inner edge to the outer edge. The last row is the free lower edge. */
type Row = [y: number, innerZ: number, outerZ?: number, bendScale?: number];
export interface FlapMount {
  inner: number;
  outer: number;
  /** Bends across the width, measured from the inner profile towards the tyre. */
  bends?: [x: number, forward: number][];
  rows: Row[];
  /** Folded clips: panel width, height, sheet depth and slope dz/dy. */
  clips?: [x: number, y: number, z: number, slope: number][];
}
export interface FlapPair {
  factoryColour?: number;
  front: FlapMount;
  rear: FlapMount;
}

const kvarn: FlapPair = {
  front: { inner: 606, outer: 817, bends: [[755, 0], [777, 7], [805, 8]], rows: [[-190, 694], [-230, 698], [-290, 699], [-460, 672]] },
  rear: { inner: 609, outer: 813, bends: [[633, 0], [662, 16], [715, 20], [750, 0]], rows: [[-190, -1879], [-230, -1874], [-285, -1874], [-460, -1895]] },
};

export const FLAP_MOUNTS = {
  kvarn240: kvarn,
  kvarn240Turbo: kvarn,
  ljung1600: {
    front: { inner: 625, outer: 828, bends: [[789, 0], [811, 13]], rows: [[-190, 583], [-230, 590], [-280, 596], [-410, 574]] },
    rear: { inner: 620, outer: 808, bends: [[746, 0], [769, 19], [799, 31]], rows: [[-190, -1893], [-230, -1885], [-280, -1880], [-410, -1900]] },
  },
  corbeauGt: {
    front: { inner: 605, outer: 791, bends: [[750, 0], [773, 10]], rows: [[-150, 571], [-190, 572], [-230, 582], [-280, 583], [-390, 568]] },
    rear: { inner: 610, outer: 787, bends: [[745, 0], [766, 25], [780, 37]], rows: [[-150, -1849], [-190, -1848], [-230, -1838], [-280, -1837], [-390, -1854]] },
  },
  nami16: {
    front: { inner: 598, outer: 781, rows: [[-110, 821, 799], [-150, 827, 806], [-210, 837, 815], [-240, 833, 810], [-380, 805, 756]] },
    rear: { inner: 600, outer: 785, rows: [[-110, -1533, -1558], [-150, -1527, -1558], [-210, -1514, -1542], [-380, -1546, -1585]] },
  },
  kaze18r: {
    front: { inner: 660, outer: 837, rows: [[-150, 632], [-190, 632], [-230, 640], [-280, 642], [-370, 626]] },
    rear: { inner: 649, outer: 826, rows: [[-150, -1938], [-190, -1937], [-230, -1933], [-280, -1928], [-365, -1943]] },
  },
  bayern3: {
    front: { inner: 605, outer: 820, bends: [[742, 0], [776, 19], [805, 30]], rows: [[-150, 873], [-190, 876], [-230, 878], [-280, 887], [-378, 869]] },
    rear: { inner: 609, outer: 815, rows: [[-150, -1688], [-190, -1685], [-235, -1680], [-270, -1681], [-378, -1702]] },
  },
  henryTurbo4x4: {
    front: { inner: 617, outer: 836, rows: [[-190, 756], [-230, 747], [-270, 741], [-330, 745], [-375, 742], [-460, 724]] },
    rear: { inner: 611, outer: 815, rows: [[-190, -1857], [-230, -1862], [-270, -1868], [-325, -1863], [-375, -1865], [-460, -1886]] },
  },
  hoshi4wd: {
    front: { inner: 651, outer: 864, rows: [[-150, 693], [-190, 701], [-245, 708], [-390, 684]] },
    rear: { inner: 651, outer: 862, rows: [[-150, -1841], [-190, -1831], [-245, -1828], [-390, -1850]] },
  },
  soraTurbo: {
    front: { inner: 644, outer: 851, bends: [[712, 0], [724, 10]], rows: [[-150, 709], [-190, 714], [-230, 721], [-265, 726], [-380, 711]] },
    rear: { inner: 673, outer: 835, rows: [[-150, -1815], [-190, -1807], [-230, -1796], [-271, -1779], [-380, -1803]] },
  },
  arashiTurbo: {
    front: { inner: 625, outer: 832, rows: [[-190, 629], [-230, 637], [-270, 645], [-315, 647], [-430, 626]] },
    rear: { inner: 625, outer: 836, bends: [[790, 0], [812, 12], [831, 20]], rows: [[-150, -1873], [-190, -1856], [-230, -1861], [-280, -1867], [-430, -1891]] },
  },
  // img-rally-splash-guard-2 and front-fender-detail-2. The outer strip
  // bends forward around the arch return, then hangs clear of the sill.
  volpeTurbo: {
    factoryColour: 0xc8141c,
    front: {
      inner: 609, outer: 856, bends: [[695, 0], [719, 43], [796, 37], [832, 34]],
      // Keep the inner sheet just clear of the wheel tub. Ease the bend
      // gradually so the opposing diagonals stay within the 10 mm sheet.
      rows: [
        [-128, 703], [-150, 700], [-190, 696, 696, 0.9], [-240, 700, 700, 0.74],
        [-298, 707, 707, 0.45], [-320, 702, 702, 0.45], [-477, 675, 675, 0.3],
      ],
      clips: [[815, -153, 735, 0.21], [797, -227, 728, 0.08]],
    },
    rear: {
      inner: 581, outer: 883, bends: [[688, 0], [714, 53], [804, 36]],
      rows: [
        [-70, -1765, -1765, 1], [-110, -1770, -1770, 0.8], [-150, -1779, -1779, 0.65],
        [-200, -1785, -1785, 0.59], [-222, -1782, -1782, 0.51], [-249, -1779, -1779, 0.32],
        [-290, -1770, -1770, 0.2], [-360, -1789, -1789, 0.2], [-477, -1819, -1819, 0],
      ],
      clips: [[824, -103, -1739, 0.5], [792, -181, -1757, 0.17]],
    },
  },
  soraRally: {
    front: { inner: 653, outer: 885, rows: [[-190, 749], [-215, 756], [-240, 759], [-425, 718]] },
    rear: { inner: 659, outer: 908, bends: [[865, 0], [900, 12]], rows: [[-150, -1781], [-190, -1772], [-235, -1749], [-385, -1776]] },
  },
  henryHatch: {
    front: { inner: 650, outer: 871, rows: [[-110, 848], [-150, 853], [-195, 858], [-270, 850], [-420, 826]] },
    rear: { inner: 660, outer: 875, bends: [[762, 0], [800, 14], [825, 21]], rows: [[-110, -1754], [-150, -1751], [-195, -1747], [-420, -1783]] },
  },
} satisfies Partial<Record<CarModel['body'], FlapPair>>;
