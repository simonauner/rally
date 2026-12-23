# Which stages get the real far land, 23 Dec 2026 (GEO-03)

Decision: the six stages where it clearly shows while driving have it, and the rest do without. A stage without it keeps its
made-up hills and downloads nothing extra. How it is made: "Far land" in `tools/stages/README.md`.

## Stages

Every stage was ranked by how much land at least 800 m away the road ahead sees. The best were built and photographed with and
without it, 14 places along the road in three directions each, in the light the stage is driven in.

| Stage | What shows | Has it |
| --- | --- | --- |
| Stor-Jangen, both ways | The lake's far shore and ridges | Yes |
| Grinsbol | The far shore right at the start | Yes |
| Önskanäs | Ridges behind the fields | Yes |
| Ämten | Ridges round the fields, also straight ahead | Yes |
| Västerbäck | The lake's shores and the ridges behind | Yes |
| Ytterkolksele | The far bank of Umeälven | Yes |
| Sundstorp | A low line of forest along most of the stage | No, faint |
| Tollesrud | A line of forest in a few places | No, faint |
| Västana | A thin line in the last 700 m | No, faint |
| Broby | The most open of all, but at dusk the ridges can hardly be told from the sky | No, faint |
| Åsterud | Weak outlines against the sunset, to the side | No, faint |
| Rickleån | A thin line in the last 700 m, and green in the snow | No, faint |

The other stages run in forest or at night and were not built. Göranstorp and Valsfäboda, both at dusk and less open than Broby,
were left out on Broby's result.

### No mountains behind the winter stages

The 17 winter stages lie near the coast of Västerbotten. The nearest summit of 1000 m on the map (OpenStreetMap) is 236–270 km
away. At 240 km the earth's curvature hides everything lower than about 3900 m, so no Swedish mountain can show.

What rises nearer is wooded hills of 220–370 m. Every named summit within 150 km was checked every 100 m of road, against the
ground in between and 15 m of forest on it. The best are Gerusalsklanken from Storberget (3.3 km away, 1.5° up, clear at 3 of
44 points) and Lilltjärnberget from Torpet (4 of 46), and trees within 250 m of the road, not counted, hide them more often still.
Trollberget has a few as well but is driven at night. The Bäck and Västervik stages have no summit above 0.8° at all.

## Cost

Milliseconds per frame, three runs each. The far land was hidden and shown in turns of 40 frames on the same page, while the
camera moved along 190 m of road, 0.6 m a frame, where the far land shows the most.

| Graphics | Stage | Median without | Median with | 95th percentile without | 95th percentile with |
| --- | --- | --- | --- | --- | --- |
| Full | Grinsbol | 5.6, 5.6, 6.1 | 6.0, 5.9, 6.6 | 6.8, 7.0, 8.5 | 7.5, 7.1, 9.4 |
| Full | Ytterkolksele | 4.0, 3.9, 4.1 | 4.3, 4.3, 4.3 | 5.0, 4.7, 4.9 | 5.1, 5.1, 5.3 |
| Lite | Grinsbol | 3.5, 3.6, 3.5 | 3.8, 3.8, 3.8 | 4.3, 4.4, 4.3 | 4.8, 4.5, 4.6 |
| Lite | Ytterkolksele | 3.4, 3.4, 3.4 | 3.7, 3.7, 3.7 | 4.0, 4.0, 4.0 | 4.4, 4.3, 4.2 |

That is 0.2–0.5 ms at the median and 0.1–0.9 ms at the 95th percentile, within the plan's limit of 1 ms.

- **Drawn at most:** 102 meshes and 324,000 triangles on Grinsbol, 114 and 542,000 on Ytterkolksele, before what is out of view is left out.
- **Download:** 24–33 kB gzipped per stage, only when that stage is driven; 168 kB for all six.

Headless Chrome with WebGPU and no frame rate limit, 1280 × 720, Kvarn 240 GL, day, dry, on the computer in
[qa-performance.md](qa-performance.md) while it was busy with other work. Not measured: a slower computer, memory, loading time,
and dusk, rain or fog.
