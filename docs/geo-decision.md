# Which stages get the real far land, 23 Dec 2026 (GEO-03)

Decision: the six stages where it clearly shows while driving have it, and so do the whole of the long stages through three of them
(Grinsbol–Åsterud, Larssäter–Stor-Jangen and Södra Hulteby–Lungsund). Their other parts, Tollesrud, Åsterud, Larssäter, Södra Hulteby,
Lindås and Lungsund, then have it as short stages too, so a road has the same horizon however it is driven. The rest do without: they keep
their made-up hills and download nothing extra. How it is made: "Far land" in `tools/stages/README.md`.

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
| Tollesrud | A line of forest in a few places | Yes, for the long stage |
| Västana | A thin line in the last 700 m | No, faint |
| Broby | The most open of all, but at dusk the ridges can hardly be told from the sky | No, faint |
| Åsterud | Weak outlines against the sunset, to the side | Yes, for the long stage |
| Rickleån | A thin line in the last 700 m, and green in the snow | No, faint |

Larssäter, Södra Hulteby, Lindås and Lungsund were not among the best: they have it for the long stages.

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
| Full | Grinsbol–Åsterud | 4.9, 5.3, 5.2 | 5.2, 5.6, 5.6 | 6.5, 7.2, 10.9 | 6.8, 7.2, 9.8 |
| Full | Larssäter–Stor-Jangen | 6.1, 5.3, 5.5 | 6.1, 5.6, 5.8 | 15.4, 14.0, 13.4 | 15.3, 14.0, 12.9 |
| Full | Södra Hulteby–Lungsund | 6.2, 5.3, 5.7 | 6.9, 6.2, 6.2 | 7.5, 6.5, 7.5 | 8.3, 7.4, 8.0 |
| Lite | Grinsbol | 3.5, 3.6, 3.5 | 3.8, 3.8, 3.8 | 4.3, 4.4, 4.3 | 4.8, 4.5, 4.6 |
| Lite | Ytterkolksele | 3.4, 3.4, 3.4 | 3.7, 3.7, 3.7 | 4.0, 4.0, 4.0 | 4.4, 4.3, 4.2 |
| Lite | Grinsbol–Åsterud | 6.0, 4.4, 4.8 | 6.2, 4.6, 5.2 | 9.4, 5.9, 5.8 | 9.2, 6.0, 6.1 |
| Lite | Larssäter–Stor-Jangen | 4.5, 5.0, 4.9 | 4.8, 5.5, 5.3 | 9.1, 6.5, 6.8 | 8.5, 7.0, 6.8 |
| Lite | Södra Hulteby–Lungsund | 4.8, 4.7, 5.1 | 5.4, 5.1, 5.6 | 6.1, 5.5, 6.5 | 7.3, 6.1, 6.6 |

That is 0–0.9 ms at the median, within the plan's limit of 1 ms, and the most on Södra Hulteby–Lungsund. The 95th percentile varies more between runs
than with the far land on the long stages; there it was at most 0.9 ms higher, but for one run at 1.2 ms (Södra Hulteby–Lungsund, lite).

- **Drawn at most:** 102 meshes and 324,000 triangles on Grinsbol, 114 and 542,000 on Ytterkolksele, before what is out of view is left out. On the long
  stages 193 and 802,000 on Grinsbol–Åsterud, 152 and 767,000 on Larssäter–Stor-Jangen, 278 and 1,284,000 on Södra Hulteby–Lungsund. In view there,
  looking along the road every 100 m, are 357,000–430,000 triangles at the median and 685,000 at most, against 181,000 and 254,000 on Grinsbol.
- **Download:** 24–33 kB gzipped per part, only when a stage through it is driven: 53–117 kB for a long stage, 333 kB for all twelve parts.

Headless Chrome with WebGPU and no frame rate limit, 1280 × 720, Kvarn 240 GL, day, dry, on the computer in
[qa-performance.md](qa-performance.md) while it was busy with other work. Not measured: a slower computer, memory, loading time,
and dusk, rain or fog.
