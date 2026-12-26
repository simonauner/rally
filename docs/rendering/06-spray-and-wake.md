# 06: Spray and wake

**Status:** done, 25 December 2026. Both parts are in the game (`src/render/dust.ts`).

**Sources:**

- Wejchert and Haumann, *Animation Aerodynamics*, SIGGRAPH 1991: air built from a few simple flows laid on top of each other
  (the paper itself could not be opened; this is from its abstract and Bridson's account of it).
- Bridson, Hourihan and Nordenstam, *Curl-Noise for Procedural Fluid Flow*, SIGGRAPH 2007: swirls that neither gather nor
  thin out what they carry, and that go round solid bodies.
- Not SIGGRAPH: the American road administration's *Splash and Spray Assessment Tool*, for which ways water leaves a tyre: read in
  its [final report](https://vtechworks.lib.vt.edu/items/128c8e73-fe7b-4504-a783-44fa5fdc7e30/full) (Flintsch and others, 2014;
  sections 2.1, 2.3.2 and 6.3–6.5). It models a truck. No SIGGRAPH paper on that was found.

## Problem

Before this, every wheel in `src/render/dust.ts` threw from one point, along the car and at random to the sides (`spawn`). Water, mud and grit
left the tyre alike, and the car's air touched nothing: dust stopped behind the wheel instead of being drawn in behind the car.

## Method

Two parts, each a commit and a comparison of its own. The particles stay as many and look as they do.

**A. How it leaves the tyre.** The report names four ways, here with the speeds it gives them, V being the car's:

| Way | Leaves with | Drops |
| --- | --- | --- |
| Wave ahead of the tyre | 30–40° up, 0.2 V; the air soon pushes it aside | large, fall in an arc |
| Wave to the side | 15–20° out and 10–15° up from the way the tyre rolls, so 0.27–0.36 V sideways, 0.18–0.27 V up | large |
| Thrown up by the tread | 10° up behind the tyre at V: nearly still over the ground, 0.17 V up; stays low | small |
| Film that follows the tyre round | along the tread wherever it lets go, much of it near the top; flies high | small |

The film takes the first 0.1 mm, then the tread grooves fill, and only what is deeper than that makes the waves: a wet road has no
side waves, a ford has. Spray is slight below about 50 km/h and then grows with roughly the cube of the speed (one study found it
linear). The game's rates grow linearly and are kept, as they are fitted to films. The wave ahead is left out: the bumper hides it.

1. Standing water (`water`, and pools if the game can say where they are): low, wide waves to the sides, wider with speed.
2. Wet road: a plume off the tread, thrown along the tyre's turning, from behind the contact and a little way up the tyre.
   What leaves a rolling tread at the angle a from the road has V (1 − cos a) forward and V sin a up.
3. Wet mud and grit: clods let go of the tread at different heights, so they fly at different angles; more with wheelspin.
4. A front wheel throws along the way it is steered. The mudguard stops what flies straight up.

Sheets are drawn long along the way they pass the car, not along their way over the ground, which is now nearly straight up:
drawn along that they looked like standing flames. The dry gravel's grit keeps its old way: no difference showed.

The share of each comes from the surface's `DustStyle`, not from new code for each surface.

**B. The car's air.** One function gives the air's velocity at a point near the car. `simulate` pulls each particle towards that,
by its `drag`, where it now slows towards standing air.

1. From simple flows: air drawn along behind the car, fading over some car lengths, and two slow swirls inwards
   behind its rear corners. Strength follows the car's speed.
2. Curl noise on top, moving with the air, for uneven billows. It is worked out on the processor for up to 1,200
   particles: a small table made at the start, of waves whose air moves across the way they run (the curl worked out by hand).
   Faded with the distance as a velocity, not as a potential, so it is not quite free of sinks at the edges.
3. Light things follow (dust, powder, smoke), heavy ones hardly (clods, grit). `drag` alone is too weak for that: with it the
   wake did not show, as the car is gone before the dust has caught its air. Light particles follow up to five times as closely.
4. The wake lies along the way the car travels, not the way it points.

**C. What the wheel stands on** (added 26 Dec, after A and B). `src/render/roadShape.ts` works out, on the processor, the same tracks,
loose gravel and pools as the ground's shader draws, and `Dust` asks it for each wheel. A style's `from` says which part of the
road throws it; `POOL` is thrown by the metre of pool, whatever the speed. `npm run test:road` holds the two in step.

What it took for water to look like water in the game, and not only on `dust.html`, which has neither speed blur nor TRAA:

- Soft round wisps of mist looked like puffs of smoke. Left out.
- The speed blur smeared the drops into puffs too, so grains and drops are kept out of it, as the rain is (`ownStreak`).
- Sheets that shone near white, or had a bright rim (a simple Fresnel), looked like sparklers against the dark road. They are now
  a soft veil that takes on a part of the sky's light, and the speed blur draws it out.
- Measured in the game at 1920 × 1080 in rain, with 56 sheets and 236 sprays of grains and drops alive: about 0.4 ms of a 17 ms
  frame. All 1,200 particles as sheets took 4.2 ms. `?dpr=1` holds the resolution, which otherwise drops on a slow run.

**D. Dry gravel and snow in a slide** (added 26 Dec). At 90 km/h the near chase camera sees only the last quarter of a second of what a
wheel throws, so a spray must be dense and short-lived (`maxRate`, `life`), and go out from the car, not back under the bumper. A
style with `carry` and `side` is shovelled the way the tyre slides, only out from the car: thrown the other way it came up through
the boot. The colour must differ from the road's. `slides` keeps gravel calm straight ahead, where the wheels still slip a metre or
two per second under throttle. In a hard slide at 1920 × 1080, all dust and spray took about 1.6 ms of a 21 ms frame on gravel; on
snow no difference could be measured.

## Watch out for

- The rates are fitted to films of real cars: a wet gravel road throws up next to nothing. Change where it goes, not how much.
- Dust must not rise through the boot or the floor; `underBody` holds it down today.
- The bonnet and chase cameras: a cloud drawn in behind the car must not hide the road from the player.
- Snow ploughed aside (`plough`, `hood`) has directions of its own and stays.
- The ghost and other cars in a party throw no dust.
- `simulate` already looks up the ground for a quarter of the particles a frame, as it was dear. Measured with 1,200 alive:
  part A costs about 0.01 ms, both together at most 0.04 ms.
- Graphics only: read the car, never change it.

## Done when

- On `dust.html`, side by side at the same settings: water goes to the sides, a plume stands behind the wheels on wet
  asphalt, mud comes in arcs, and dry dust rolls in behind the car and hangs there.
- It holds at 30, 70 and 120 km/h, straight on and in a slide.
- `Dust.update` takes no more than 0.3 ms longer with every particle alive.
- The user has driven it on dry gravel, wet gravel, mud and through a ford.
