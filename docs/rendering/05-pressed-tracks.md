# 05: Pressed tracks in snow and mud

**Source:** Barré-Brisebois, *Deformable Snow Rendering in Batman: Arkham Origins*, GDC 2014.

**Status:** dropped by the user, 28 December 2026, before anything was built. [04](04-road-depth.md) showed that small relief in the road is
not seen while driving, and the ruts would likely fare the same. What follows is the plan as it was.

## Problem

A wheel leaves a flat, darker band (`src/render/tyreMarks.ts`). Snow and mud look untouched in relief, also where the car
has dug in.

## Method

The game draws what presses the snow into a height picture seen from straight above, and the ground reads it.

1. A height picture round the car, about 40 × 40 m at 1024² (4 cm a pixel), that follows it in whole pixels. What leaves the picture is forgotten.
2. Each frame, stamp the stretch each wheel has rolled: a groove as deep as the surface and the slip allow, with a low bank
   along its sides. `TyreMarks.update` already knows each wheel's stretch, surface and slip; share that, don't work it out twice.
3. `StageMaterial.ground()` adds it to its relief on snow, snowbank and mud, so light, water and shade follow by themselves.
   The band's colour stays.
4. New snowfall slowly fills the grooves.
5. Only if the relief is not enough: lower the ground's own vertices. The fine rows are too coarse for a tyre's width today.

## Watch out for

- The physics must not read it: the tyres go on feeling the road as today, and a ghost or a party's result can't depend on graphics.
- Water in thaw stands where the relief dips (`pond`), so a groove may fill with water. Decide whether it should.
- The picture moves with the car, and must not crawl or blur as it does.
- The grooves fade out before the picture's edge, and with `reach`.

## Done when

- A drift on a winter stage leaves grooves with lit and shaded sides, which still lie there when you turn round within 20 m.
- Under 0.5 ms a frame. Decide after 04, as both make the same shader dearer.
