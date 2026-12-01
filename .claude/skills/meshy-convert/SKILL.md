---
name: meshy-convert
description: Make an AI-generated (Meshy) .blend/.glb of a real car the in-game model of one of the game's fictional cars, using the mesh as it is (only recoloured to the palette and split into parts) and fitting the physics to it. Use when the user hands over a Meshy .glb/.blend for a car and wants it in the game.
---

# Put a Meshy model into the game

Arguments: the path to the model (.blend or .glb) and the game car it is for (its name in src/physics/params.ts or
its body id, e.g. `ljung2000`). Ask for whichever is missing. Below, `<carId>` is the body id.

**The attached model IS the car.** Use its mesh as it is: do not smooth, decimate, mirror, scale or warp it, do not
rebuild or imitate it, and do not borrow parts from the car's old model. What changes is only what the game needs:
the textures become the game's flat palette colours (the renderer has no textures), the mesh is cut along the colour
fields' edges (that adds edges, not shape) and split into the parts the game expects, and the lamps are lifted 5 mm.
Where the model and the game disagree (wheelbase, track, width, height), change the game's physics and body shape to
fit the model, never the model to fit the game. The car's old model (procedural scripts and .blend in
blender/<carId>/) is replaced and deleted. If something in the model seems not to work in the game (a lump, a
missing part, a wrong proportion), ask the user before changing its shape or replacing a part; don't fix it on your
own.

Look in the attached file's folder first: Meshy exports a .blend next to the .glb, and the user may have prepared it
(an 'Export' collection, renamed objects). Use the .blend when there is one.

Do not modify the source files; copy the model to the scratchpad. Blender: /Applications/Blender.app/Contents/MacOS/Blender
(run with -b). The car's game model is src/render/models/<carId>.ts, its body shape src/render/bodies/<carId>.ts, its
physics src/physics/params.ts.

## Reference implementation

blender/volpeTurbo/convert.py did this for the Volpe 2.0 Turbo. Copy it to blender/<carId>/convert.py and change the
measurements; it writes blender/<carId>/<carId>.blend (the name must be <carId>.blend so blender/export.py writes
src/render/models/<carId>.ts). Run it as `blender -b --factory-startup -P blender/<carId>/convert.py -- <model>`.
(blender/henryTurbo4x4Meshy/ is an older conversion that still smooths, warps and borrows parts. Don't follow it.)

## Steps

1. Inspect the model: objects (a textured 'body' and textured wheels), bounds, material slots, which slots are
   textured. Measure in car coordinates (x left, y up, z forward; Blender X = x, Y = -z, Z = y): wheel centres and
   radius, track, nose, tail, half width below the belt, roof, ground. Probe the body with BVH ray casts (centre-line
   profile, half width per height).
2. Render the model with its textures (Workbench, color_type TEXTURE; make the base-colour image node the active
   node, or the render is black), orthographic at a known scale (2000x1000 px over 5 m = 2.5 mm/px) from front, rear
   and both sides without the wheels. Overlay a 5 cm grid with numpy, crop and enlarge, and read off the colour fields:
   glass (side windows, windscreen, rear screen, pillars), headlamps, blinkers, fog lamps, tail lamps, plates, grille,
   intakes, door seams, belt line, bumper seams, boot lid, wing.
3. Adapt convert.py:
   - Load the .blend (or import the .glb) and apply the object transforms.
   - Weld with bmesh remove_doubles (~0.5 mm): the import splits vertices at UV seams, which would shade as cracks.
     It joins coincident vertices only, so the shape stays.
   - Colour fields: do NOT classify the body by sampling the texture; it gives noisy, jagged fields and livery text
     becomes specks. Bound every field with planes measured in step 2: bisect the mesh along them inside a zone, then
     choose the material per face from its centre and normal. All livery is 'paint'; no logo, text or real plate may
     survive (plates become blank 'plate'). Untextured slots (arch liners) are black.
   - Plane cuts are `n · p = d`. Normalise n and divide d by the same length, or slanted planes (`|x| + k y = d`) cut
     in the wrong place and the field edges come out as sawteeth of whole triangles.
   - Curved glass edges are polygons of lines; the glass must be convex at that edge (glass = behind every line).
   - The wheel: the left front one becomes 'wheel' with its origin at its centre; the game copies it to the other
     corners. Its rim and tyre may be coloured by sampling the texture (two clearly different colours).
   - Split into the parts src/render/carMesh.ts knows: 'body' and 'body_…' panels (doors, bumpers, boot lid) keep the
     car's origin; lamps, plate, mirrors, wing and 'exhaust' are loose parts with their origin at their centre; lamps
     are copied out (keep=True), lifted ~5 mm along their normal, and the body under them is recoloured black.
   - Trap: `mesh.materials.clear()` resets the faces' material indices. When creating parts, append the source's
     materials instead of calling set_materials.
   - Drop the imported custom normals (the game shades from the faces), delete all images and non-palette
     materials, and add a 'Reference' collection (ground plus the other three wheels) so blender/render.py works.
4. Run `blender -b blender/<carId>/<carId>.blend -P blender/slivers.py` once (after any smoothing): it rotates
   sliver triangles out of the paint, which the toon outline otherwise draws as dark streaks.
   Export with `blender -b blender/<carId>/<carId>.blend -P blender/export.py`. The model is not thinned, so it may
   be larger than the other cars' (~400 kB).
5. Fit the game to the model:
   - src/physics/params.ts: wheelbase, wheel positions (wheelsAt with the model's half tracks and axle z), trackFront,
     wheelRadius, the body box (halfX, halfZ, centerZ, topY) and the inertia box dimensions. Note the model's
     dimensions in the doc comment. Keep the physics tests' ranges green.
   - src/render/bodies/<carId>.ts from the model: halfX, nose, tail, belt, roof, screen and backlight (z at base and
     top, on the centre line), cabinHalfX, doorSeams, tailY, tailX, hoodScoopZ.
6. Check:
   - blender/render.py renders of the new model (front34, side, rear34, headlight, wing, plus the right side at yaw
     325 and 210) next to the same renders of the textured source. In zsh pass file lists as arrays. This is the
     pass/fail test: the silhouette and every part's shape must match the source; only the colours may differ. If
     they don't match, the conversion is wrong, however good it looks on its own.
   - In the game: add an uncommitted .claude/launch.json (vite on a free port with --strictPort), open `?webgl`,
     Karriär → Bilhandlare, step with the arrow keys to the car, drag to spin it, screenshot, check the console.
   - `npm run typecheck`, `test:physics`, `test:account`, `test:career`.
7. Before committing, ask which Meshy plan the model came from: a free-plan model is CC BY 4.0 and needs a credit
   line; a paid-plan model needs none.

## Rules

- No real brand or model names anywhere (files, code, comments, commits): use the game's fictional names.
- English everywhere except UI text.
- Commit the new model (blender/<carId>/, src/render/models/<carId>.ts, src/render/bodies/<carId>.ts and the
  physics) as one self-contained commit. Don't push until the user has looked at it; when they say so, rebase on
  origin/main, rerun the checks and push HEAD:main.
- Deliver renders next to the source, an in-game screenshot and a short note on what differs from the source.
