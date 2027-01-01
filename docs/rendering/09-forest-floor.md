# Forest floor on Grinsbol

Compare the [WebGPU view at 1500 m](../iterations.md#35-roots-moss-and-woodland-plants-2-jan-2027)
with the previous rendering at `513a3e2`. For a closer view of the same stand use
`?etapp=Grinsbol&at=1500&car=Sora&vader=soligt&cam=5.5,1.15,-3,10,0.5,5`.

## Cost while driving

Chrome 159.0.8154.113, WebGPU on Apple Metal, 60 Hz callbacks. One drive per version in each
condition with a fresh browser context, the steady driver, chase camera and the Sora 2.0 Turbo.
The 1512 × 768 scene is gathered to 3024 × 1536. The test counts running frames from the start
to just short of 1700 m, including the first seconds. The resolution stayed fixed throughout.

```sh
node tools/perfDrives.mjs --retina day rain
```

CPU p95 includes the input, physics, scene, HUD and rendering callbacks. Draws and triangles are
averages across all passes. The frame intervals measure animation callbacks, not display presentation.

| Condition | Frames | Mean fps | Frame p99 (ms) | Frames ≥25 ms | CPU p95 (ms) | Draws | Triangles |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Clear day before | 4467 | 60 | 16.8 | 0 | 7.7 | 571.74 | 3,247,872 |
| Clear day after | 4467 | 60 | 16.8 | 0 | 7.2 | 587.54 | 3,339,729 |
| Rain at night before | 4485 | 60 | 16.8 | 0 | 6.0 | 338.34 | 2,100,286 |
| Rain at night after | 4485 | 60 | 16.8 | 0 | 6.2 | 354.16 | 2,195,377 |

The extra detail costs about 16 draws per frame in both views and raises the triangle count
by 2.8% in daylight and 4.5% at night. The CPU changes have opposite signs. One run per
case on a single machine gives little evidence of a change in CPU time or throughput beyond 60 Hz.

### GPU timestamps

Run the daylight case again with `perf` added to the URL parameters in the drive runner.
The open panel requests a timestamp every nineteenth draw. The measured span includes all
submissions, reflections and gaps on the device timeline. These figures describe the whole frame.

| Clear day | Samples | Mean (ms) | p95 (ms) |
| --- | ---: | ---: | ---: |
| Before | 236 | 13.65 | 15.96 |
| After | 236 | 13.61 | 15.18 |

The mean difference of 0.04 ms is too small to claim a speedup. Night rain was measured
with the panel closed, so there is no corresponding series of GPU timestamps.

## Materials and distance

The three [Poly Haven](https://polyhaven.com/license) CC0 scans use 1024 × 1024 diffuse and displacement maps.

- [Forest Leaves 02](https://polyhaven.com/a/forest_leaves_02) by Rob Tuytel
- [Forest Ground 06](https://polyhaven.com/a/forest_ground_06) by Charlotte Baglioni
- [Lichen Rock](https://polyhaven.com/a/lichen_rock) by Rico Cilliers

The six JPEGs total 3.36 MB. Packing height into alpha gives three RGBA8 textures, about
16 MiB including mipmaps. The 576 × 1920 plant atlas adds about 5.6 MiB including mipmaps.
This estimates texture storage only. Lite retains the drawn ground and its existing plant atlas.
Snow covers the new objects on winter stages, so the renderer skips them.

The 40 m undergrowth tiles use shorter index buffers beyond 29 m and recover their full
geometry inside 22 m, measured from the nearest point of the bounding box. Their plants
sink into the terrain over the last 40% of the 62 m range. Separate batches for dead branches,
roots, moss and stumps use a 32 or 46 m limit measured to the tile sphere. These low details
receive shadows and stay out of shadow casting and car reflections. Contact shading at the
tree bases is stored in terrain vertex colours.
