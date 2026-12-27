# Rear lights

The positions below are per side, seen from behind. Inner means towards the number plate.
A running lamp stays at its current level under braking. A combined lamp goes from dim
to bright. A stop lamp lights only under braking. A dash means no lamp in that category.

| Car | Running only | Combined | Stop only |
| --- | --- | --- | --- |
| Kvarn 240 GL | Lower inner | Lower outer | — |
| Kvarn 240 Turbo | Both lower corners | — | Upper inner |
| Ljung 1600 S | Lower middle | — | Lower outer |
| Corbeau 5 1.6 GTi | — | Red field next to the reversing lamp | — |
| Nami 1.6 Roadster | — | Ring around the reversing lamp | Boot lid |
| Kaze 1.8 R | — | Red chamber next to the indicator | — |
| Bayern 3 Sport | Middle red field | — | Inner red field beside the reversing lamp |
| Henry Mesa 2.0 Turbo 4x4 and 2.0 4x4 Rally | — | Red field next to the indicator | — |
| Hoshi 2.0 4WD and 2.0 4WD Rally | — | Both red bowls | Centre strip |
| Sora 2.0 Turbo | — | Upper red section | Wing strip, LED |
| Arashi III 2.0 Turbo | — | Large round bowl | Boot strip, LED |
| Volpe 2.0 Turbo 16V Rally | Lower outer | — | Above the indicator |
| Brenner 5T Coupé Rally | — | Lower red field in the smoked cluster | — |
| Sora II 2.0 Rally | Two lower inner bowls | — | Next lower bowl towards the outside |
| Henry Lens 2.0 Rally | — | Red field above the indicator | Centre strip |
| Corbeau 6 2.0 Rally | — | Lower band | Centre strip |

## Changes from af59dc3

- Both Kvarns gain the second running light. The GL follows the later six-panel layout.
  The Turbo follows the earlier layout and moves the brake signal to the upper row.
- Bayern and Volpe now keep their running lamps steady and light separate stop chambers.
- Sora II separates the three lower bowls. The top and the wraparound tip stay unlit.
- Arashi keeps the reflector above the reversing light dark. Its high stop lamp and
  the one in the Sora Turbo wing now show a diffused LED row with an approximate pitch.
- Corbeau 6 uses the lower band for both functions. The upper reflector stays dark.
- The other ten variants retain their previous appearance, including the smoked
  cluster on Brenner and the different bowl sizes on the two Hoshis.

## Implementation and checks

[rearCircuits](../src/render/rearOptics.ts) selects two independent masks for each
cluster. Material names describe the exported glass. A field named `reflector` can
cover several chambers, so the masks also use positions in the assembled, undeformed
body. [CarMesh](../src/render/carMesh.ts) supplies the running and the brake signal per side and a
separate brake feed for high stop lamps. All changes are immediate. Intensity is
art-directed and does not model electrical power. The reversing lamp has its own feed.

For comparison, use the same undamaged car in `crash.html?webgl&cam=0,1.05,-6.8,17&t=0`
at 1280 × 720, with the camera aimed at (0, 0.73, -1.7). Freeze the clock before
loading the scene. Call `mesh.setLamps(mode, car.lamps, braking, reversing)` before
updating the mesh and drawing each frame. Check both pedal states in `'dipped'`
and `true`, reverse without braking in `true`, and the two rear corners from
x = ±1.9 m. Compare the same state across revisions to exclude changes in reflected
light from the bumper and ground when the pedal is pressed.
