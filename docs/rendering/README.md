# Rendering: techniques from older papers

Five techniques from 2006–2014 that fit a game drawn from JavaScript: they move work into the shaders and add few draw calls.
Each has a plan of its own. A plan is a proposal until its status says otherwise.

| Plan | Gives | Status |
| --- | --- | --- |
| [01](01-corrected-mirror.md) Distance-corrected mirror | Reflections in paint and glass glide instead of jumping | Done |
| [02](02-wind.md) Wind in the trees | Trees and bushes that move | Planned |
| [03](03-upscaling.md) Upscaling over time | A sharper picture on slow graphics cards | Planned |
| [04](04-road-depth.md) Depth in the road | Stones that hide each other close to the camera | Planned |
| [05](05-pressed-tracks.md) Pressed tracks | Ruts the wheels leave in snow and mud | Planned |
| [06](06-spray-and-wake.md) Spray and wake | Water, mud and dust that leave the tyres the right way and follow the car's air | Done |

01 comes first because it answers a fault seen while driving. 05 builds on what 04 finds out about the cost of the road's shader.

## Rules for all

- Build behind a temporary switch, compare, then keep or throw away. No switch is left in the code.
- Time from a frame's first queue submit to `onSubmittedWorkDone()`, taking turns between on and off on one page, with a
  control row that changes nothing. three's timestamps per pass are wrong on Apple's graphics chips.
- A still picture does not show jumps, crawling or sparkle. Measure over moving frames, and have the user drive before it is kept.
- Check in WebGPU, not only `?webgl`, and look for shader errors in the console. Check rain, night, fog, winter and `?lite`.
- Graphics only: nothing here may touch `src/physics/`.
- A significant change in the game's look gets a section in [iterations.md](../iterations.md).
