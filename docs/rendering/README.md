# Rendering: techniques from older papers

Techniques from papers of 1991–2015 that fit a game drawn from JavaScript: they move work into the shaders and add few draw calls.
Each has a plan of its own. A plan is a proposal until its status says otherwise.

| Plan | Gives | Status |
| --- | --- | --- |
| [01](01-corrected-mirror.md) Distance-corrected mirror | Reflections in paint and glass glide instead of jumping | Done |
| [02](02-wind.md) Wind in the trees | Trees and bushes that move | Done |
| [03](03-upscaling.md) Upscaling over time | A sharper picture on slow graphics cards | Done for computers; phones left to try |
| [04](04-road-depth.md) Depth in the road | Stones that hide each other close to the camera | Thrown away: not seen while driving |
| [05](05-pressed-tracks.md) Pressed tracks | Ruts the wheels leave in snow and mud | Dropped, not built |
| [06](06-spray-and-wake.md) Spray and wake | Water, mud and dust that leave the tyres the right way and follow the car's air | Done |

05 was dropped on 04's result: the speed blur streaks the road nearest the car, which hides small relief there while driving.

## Driving performance

[07. Stable 60 fps while driving](07-frame-time.md) covers measurement, Auto, forest detail and frame spikes. [Driving baseline](07-baseline.md) complete. [Stage pipeline warm-up](07-pipelines.md) implemented and measured. [Retina Auto comparison](07-retina.md).

[09. Forest floor on Grinsbol](09-forest-floor.md) covers the daylight and night drives, GPU samples and texture storage.

## Menu performance

[08. Showroom loading on Retina](08-showroom.md) covers shader preparation, reuse and input responsiveness in the garage and dealership.

## Tried and thrown away

Measured on 25 December 2026. Don't try these again without a new reason.

| What | Result |
| --- | --- |
| Depth pass for the trees before they are lit | The same picture, 0.8 of 13 ms slower on Grinsbol at 1500 m, no gain in dense forest |
| Visibility bitmask occlusion (three's `SSGINode`) | Looked as today's occlusion at equal strength, and drew an edge across the road |
| Hashed alpha on far trees | The treetops sparkled in motion; a lower fixed cut was kept |
| Render bundles (three's `BundleGroup`, one per 200 m tile) | No gain alone: three r187 refreshes every object while the velocity output is on. Skipping that refresh as well gave 10.9 of 13.3 ms, but a washed-out picture |

Drawing the car's mirror cube every other frame saved 1.4 of 12.5 ms, but the reflections jumped in the side view. Lower its rate only
as the follow-up in [01](01-corrected-mirror.md) describes, and have the user drive it.

## Rules for all

- Build behind a temporary switch, compare, then keep or throw away. No switch is left in the code.
- Time from a frame's first queue submit to `onSubmittedWorkDone()`, taking turns between on and off on one page, with a
  control row that changes nothing. three's timestamps per pass are wrong on Apple's graphics chips.
- A still picture does not show jumps, crawling or sparkle. Measure over moving frames, and have the user drive before it is kept.
- Check in WebGPU, not only `?webgl`, and look for shader errors in the console. Check rain, night, fog, winter and `?lite`.
- Graphics only: nothing here may touch `src/physics/`.
- A significant change in the game's look gets a section in [iterations.md](../iterations.md).
