import { Vector3 } from 'three';
import type { SurfaceId } from './surfaces';
import type { Weather } from './weather';

interface Box {
  minX: number;
  minY: number;
  minZ: number;
  maxX: number;
  maxY: number;
  maxZ: number;
}

/** Smoothstep: 0 at a, 1 at b, eased in between; a may be above b for a falling edge. */
export const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Height of the top of a normal tree (scale 1) in the graphics (m). */
export const TREE_TOP = 6.5;

/** A tree trunk: vertical cylinder from the ground. The car bounces off it like a wall. */
export interface Trunk {
  x: number;
  z: number;
  /** Ground height at the trunk. */
  y: number;
  r: number;
  /** Size for the graphics; 1 = normal tree. */
  scale: number;
  /** Height for the graphics, if it differs from `scale`: 1 = a tree TREE_TOP m tall. */
  tall?: number;
  /** Collision only: a post or rail drawn separately, not a tree. */
  hidden?: boolean;
  /** Heading of the fence or rail this post belongs to: it pushes straight out from the line so the car slides along it. */
  line?: number;
  /** A low obstacle (rock, stump): its top above the ground (m). A car whose underbody is higher passes over it. */
  top?: number;
  /** Knocked down (a fence section, see Barriers): no longer collides. */
  broken?: boolean;
}

/**
 * The physics tests' playground along +Z with different surfaces and obstacles.
 *  z   0..40   gravel, acceleration strip
 *  z  40..100  asphalt strip, mud to the right and snow to the left
 *  z 110..150  washboard
 *  z 170..180  jump
 *  z 220       concrete pillars
 *  z 260       concrete wall (crash test)
 */
export class World {
  readonly boxes: Box[] = [
    { minX: -40, maxX: 40, minY: -2, maxY: 3.5, minZ: 260, maxZ: 262 },
    { minX: -7.5, maxX: -6, minY: -2, maxY: 2, minZ: 220, maxZ: 221.5 },
    { minX: 6, maxX: 7.5, minY: -2, maxY: 2, minZ: 220, maxZ: 221.5 },
  ];
  readonly trunks: Trunk[] = [];
  /** Weather changes grip per surface, see WEATHER_GRIP. */
  weather: Weather = 'clear';
  /** Firm packed running surface with soft, yielding plough banks. */
  readonly packedSnow: boolean = false;

  heightAt(x: number, z: number): number {
    // Gentle hills, but flat at the start so acceleration tests stay clean.
    const w = Math.max(smooth(105, 150, z), smooth(40, 90, Math.abs(x)));
    let h = w * (0.28 * Math.sin(x * 0.013 + 1) * Math.cos(z * 0.011) + 0.14 * Math.sin(z * 0.031 + x * 0.017));

    // Washboard
    const inX = 1 - smooth(10, 14, Math.abs(x));
    const inZ = smooth(110, 114, z) * (1 - smooth(146, 150, z));
    h += 0.05 * Math.sin(((z - 110) / 1.6) * Math.PI * 2) * inX * inZ;

    // Jump: ramp up, sharp drop
    if (z >= 170 && z <= 181) {
      const across = 1 - smooth(4, 6, Math.abs(x));
      const up = z <= 178 ? ((z - 170) / 8) * 0.9 : 0.9 * (1 - (z - 178) / 3);
      h += up * across;
    }
    return h;
  }

  normalAt(x: number, z: number, out: Vector3): Vector3 {
    const e = 0.25;
    const dx = (this.heightAt(x + e, z) - this.heightAt(x - e, z)) / (2 * e);
    const dz = (this.heightAt(x, z + e) - this.heightAt(x, z - e)) / (2 * e);
    return out.set(-dx, 1, -dz).normalize();
  }

  /**
   * How far into a bank that holds the car back the point is (m), 0 if it is not in one. `out` gets the unit direction
   * along the ground that leads out of it. Banks are only on winter stages.
   */
  bankWall(_x: number, _z: number, _out: Vector3): number {
    return 0;
  }

  /**
   * How far past a wall that stops the car the point is (m), 0 if it is not past one. `out` gets the horizontal unit
   * direction back out of it. On stages: the edge of the corridor (the forest there, unseen on open land), so nobody cuts across country.
   */
  corridorWall(_x: number, _z: number, _out: Vector3): number {
    return 0;
  }

  /** At least how far (m) from (x, z) the nearest such wall is; corridorWall can be skipped for points closer than that. */
  wallClearance(_x: number, _z: number): number {
    return Infinity;
  }

  /** The height a car drives on. */
  groundAt(x: number, z: number): number {
    return this.heightAt(x, z);
  }

  surfaceAt(x: number, z: number): SurfaceId {
    if (z >= 40 && z <= 100) {
      if (Math.hypot(x - 24, z - 70) < 11) return 'mud';
      if (Math.hypot(x + 24, z - 70) < 11) return 'snow';
      if (Math.abs(x) < 8) return 'asphalt';
    }
    return 'gravel';
  }
}
