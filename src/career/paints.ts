/**
 * What each road car can be painted (docs/garage/13.md): the colours its real counterpart was sold in, which it has from the
 * start, and those from its other years and special editions, which it earns by its level. Pure data, without imports from
 * career.ts, which sells them. The names are ours, never the makers', and are identifiers with English in EN_NAMES.
 */

import { CARS } from '../physics/params';

export interface Paint {
  name: string;
  color: number;
  /** Drawn as metallic (CarModel.metallic): the factory's metallic, mica and pearl paints. */
  metallic?: true;
}

const plain = (name: string, color: number): Paint => ({ name, color });
const metallic = (name: string, color: number): Paint => ({ name, color, metallic: true });

export const VICTORY_PAINT = { name: 'Segerblå', color: 0x173965, metallic: true, wins: 25 } as const;

/**
 * By car: `own` are the factory's, the first of them the car's original (the same as in CARS), and `earned` the rest by the
 * level that opens each. A car whose counterpart came in few colours has none at some levels. A colour is saved by its
 * value (OwnedCar.paint), so one that has been out is not changed but added anew.
 */
export const CAR_PAINTS: Record<string, { own: [Paint, ...Paint[]]; earned: Record<number, Paint> }> = {
  'Kvarn 240 GL': {
    own: [plain('Mörkröd', 0x761911), plain('Vit', 0xeeefea), plain('Röd', 0xb01010), plain('Svart', 0x121314), metallic('Silver', 0xb5bbbe), metallic('Blå', 0x1f5c82)],
    earned: { 2: plain('Sandbeige', 0xb48a4f), 3: metallic('Isblå', 0x2f82a9), 4: metallic('Mässing', 0xb9954b), 7: plain('Rostorange', 0xa62a14) },
  },
  'Kvarn 240 Turbo': {
    own: [metallic('Silver', 0xc4cdd4), metallic('Vinröd', 0x5e1216), plain('Röd', 0xb01010), plain('Svart', 0x121314)],
    earned: { 2: plain('Kritvit', 0xeeefea), 3: metallic('Silvergrön', 0xa3aba0), 4: metallic('Kastanjebrun', 0x6f2a1e), 7: metallic('Djupblå', 0x17315f) },
  },
  'Ljung 1600 S': {
    own: [plain('Röd', 0xc02529), plain('Vit', 0xe3e4dc), metallic('Blå', 0x2f3c59), metallic('Silver', 0xa7aaaf), plain('Svart', 0x1f1f21)],
    // The yellow was its original until its paints were the factory's (migrateCareer).
    earned: { 2: metallic('Jadegrön', 0x7c9667), 3: plain('Sandbeige', 0xd1b58e), 4: plain('Senapsgul', 0xd9b22e), 7: metallic('Mörkviolett', 0x3a2440) },
  },
  'Corbeau 5 1.6 GTi': {
    own: [metallic('Silver', 0xa3abb4), plain('Röd', 0xc4161c), plain('Vit', 0xecebe3), metallic('Mörkgrå', 0x4a4b4f), plain('Svart', 0x15161a)],
    earned: { 2: metallic('Dimblå', 0x6f86a8), 3: metallic('Smaragdgrön', 0x1f8f7c), 4: metallic('Klarblå', 0x1f4e96), 7: metallic('Flaskgrön', 0x123a38) },
  },
  'Nami 1.6 Roadster': {
    own: [plain('Röd', 0xb51a22), plain('Vit', 0xf4f5ef), plain('Blå', 0x1b50a8), metallic('Silver', 0xa3a8a6)],
    earned: { 2: plain('Djupsvart', 0x0e0e10), 3: plain('Flaskgrön', 0x12331f), 4: plain('Solgul', 0xf7d417), 7: metallic('Körsbärsröd', 0x4d1424) },
  },
  'Kaze 1.8 R': {
    own: [plain('Gräddvit', 0xf2f0e0), plain('Röd', 0xb5121b), metallic('Svart', 0x0c0d10)],
    earned: { 2: metallic('Silvergrå', 0xb9bcbe), 3: plain('Solgul', 0xf6cf12) },
  },
  'Bayern 3 Sport': {
    own: [metallic('Kolgrå', 0x34363a), plain('Vit', 0xebe9e0), metallic('Varmsilver', 0xa9aaa7), plain('Röd', 0xb3121a), plain('Tegelröd', 0xc22410)],
    earned: { 2: metallic('Stålgrå', 0x7c8080), 3: plain('Djupsvart', 0x0b0b0d), 4: plain('Banröd', 0xc01016), 7: metallic('Djupblå', 0x252c4a) },
  },
  'Henry Mesa 2.0 Turbo 4x4': {
    own: [metallic('Blågrå', 0x8f9cab), plain('Vit', 0xecece4), metallic('Kolgrå', 0x34393d), metallic('Vinröd', 0x4d1a20)],
    earned: { 2: metallic('Silvergrå', 0xb9b9b8), 3: plain('Djupsvart', 0x0b0b0d), 4: plain('Banröd', 0xc8141f), 7: metallic('Flaskgrön', 0x17383a) },
  },
  'Hoshi 2.0 4WD': {
    own: [plain('Vit', 0xf1f2ee), plain('Röd', 0xb3151c), plain('Svart', 0x0f1011), metallic('Silver', 0xb9bebf)],
    earned: { 2: metallic('Djupblå', 0x17456f), 3: metallic('Flaskgrön', 0x1f3a34), 4: metallic('Havsturkos', 0x3a7c88), 7: plain('Solgul', 0xf0c41c) },
  },
  'Sora 2.0 Turbo': {
    own: [metallic('Blå', 0x1f55a0), plain('Vit', 0xf0f2ec), plain('Gul', 0xf2c200)],
    earned: { 2: metallic('Silvergrå', 0xbfc2c4), 3: metallic('Djupsvart', 0x141519), 4: metallic('Stålgrå', 0x4f585d), 7: metallic('Djupblå', 0x22305a) },
  },
  'Arashi III 2.0 Turbo': {
    own: [plain('Röd', 0xb01c22), plain('Vit', 0xeeeee6), metallic('Silver', 0xbfc1bd), metallic('Svart', 0x131516), plain('Gul', 0xf5c21f)],
    earned: { 2: metallic('Nattblå', 0x22335f), 3: metallic('Smaragdgrön', 0x1f6b5a) },
  },
};

/** Whether the car's paint is a metallic of the factory's; without a colour, whether its original is. */
export function isMetallic(car: string, color: number | undefined = CARS.find((m) => m.make().name === car)?.paint): boolean {
  const paints = CAR_PAINTS[car];
  return !!paints && [VICTORY_PAINT, ...paints.own, ...Object.values(paints.earned)].some((p) => p.color === color && p.metallic);
}
