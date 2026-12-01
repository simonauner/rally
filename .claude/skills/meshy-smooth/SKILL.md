---
name: meshy-smooth
description: Smooth out lumps in a panel of a car converted from an AI-generated (Meshy) mesh (a bumper, the bonnet, a wing), add the panel's details (grooves, intakes, lips, lamp pockets) or reshape it towards a reference model, and deliver before/after images. Use when the user says a part of a converted car is lumpy ("knölig", "räta ut", "släta ut"), wants a panel more like the reference, or wants details modelled into it.
---

# Smooth and reshape a panel of a converted Meshy car

If the car's high-resolution source is at hand and the panel is glass, a roof or a bonnet, rebuild it with the
meshy-patch skill instead: that also cuts the triangle count.

Arguments: the car (body id, e.g. `henryTurbo4x4`) and the panel. The user usually attaches reference photos
and may point at a reference .blend (the high-resolution Meshy model). Ask for the car or panel if missing.

The converted car lives in blender/<carId>Meshy/<carId>.blend (see the meshy-convert skill); after conversion
the .blend is the source. Blender: /Applications/Blender.app/Contents/MacOS/Blender (run with -b). Coordinates
are car coordinates: x left, y up, z forward, ground at y = -0.58; Blender X = x, Y = -z, Z = y.

## Reference implementations

Read these first and extend them rather than writing new ones:

- blender/henryTurbo4x4Meshy/bumpers.py: smooths a bumper onto a swept surface, and cuts details into the front
  one. Takes `front` or `rear`; for another car, add its panels to its own copy or move the shared code into
  a module (see meshy-convert on shared helpers).
- blender/henryTurbo4x4Meshy/rear_corners.py: recuts jagged seams between parts along straight lines, and
  smooths a corner onto a surface lofted through plan outlines at several heights.
- blender/henryTurbo4x4Meshy/wings.py: smooths a nearly flat panel that is part of the body (the rear wings)
  by fitting |x| = F(y, z) and moving its vertices sideways.
- blender/henryTurbo4x4Meshy/bonnet.py: reshapes the front with a smooth displacement field (lamps stood up,
  bonnet edge out over them).
- blender/surface.py: the fitted-surface method as a shared module (fit, relax the folds along the
  surface, move along an axis with a fade, optionally in a turned frame). Its callers in
  blender/volpeTurbo/ are short examples: roof.py, bonnet.py, screens.py (height), tailgate.py and bumpers.py (depth), rear_wings.py and
  front_wings.py (width, with a profile that keeps the flares' top edge), shoulders.py (a rounding, in a frame
  turned 45 degrees), spoiler.py, cowl.py. pillar_feet.py smooths a junction of three faces with Taubin's method.
- blender/kvarn240/onto_reference.py: lays zones onto the high-resolution Meshy model (see the pitfall on it).
- blender/render.py: standard views, or your own close-ups after the output folder
  (`-- <outdir> fbumper:30:6:3.2:0.3:-0.2:1.7` = name:yaw:pitch:distance:x:y:z).
- blender/compare.py: side silhouettes or sections of the car and of a reference .blend fitted to it (scaled to
  the car's length, front axle on the car's), to overlay with ffmpeg.

## Steps

1. Save a copy of the .blend in the scratchpad. Every script here runs once on the file and saves it; rerunning
   on the saved result stacks the change, so each attempt starts from this copy (`cp` it back).
2. Render the "before": close-ups of the panel with render.py (Workbench shows lumps well) and, with a reference
   .blend, an overlay from compare.py, both side and a section (`--slice`) through the lumpy area.
3. Measure the panel numerically: dump the part's vertices with a small bpy script and print binned extents,
   such as the frontmost z per height and |x| band (profile) and the max |x| per z (plan). Also find the seams:
   which of the panel's boundary vertices coincide with the body's (KDTree, 1e-4) and which loose parts (lamps,
   plate) sit on it.
4. Smooth: sweep a clean surface from a plan outline and a profile measured in step 3 (Chaikin-rounded
   polylines), move every vertex onto it with BVHTree.find_nearest, then relax: move each free vertex towards
   its neighbours' mean and back onto the surface, ~15 rounds. Pin the boundary, the edges of black holes under
   loose units, and cut lines. Move each seam vertex's body twin with it. Put loose units back on the new face,
   5 mm out along their normal.

   For a nearly flat panel inside the body (a wing, a door's lower half), fit a surface instead, as wings.py
   does: least squares of |x| against a cubic in y and z over the side-facing paint vertices (|n.x| > 0.8)
   in a box. Add terms for whatever the cubic can't bend to: round a wheel arch, a flare that fades with the
   distance from the arch's edge (`clip(1 - (r - R) / reach, 0, 1)**2`, times 1, y and z). Move each vertex
   sideways onto the fit, fading in over ~10 cm (distance along the edges, BFS) from pinned vertices: those
   outside the box, on the boundary, on non-paint faces, or shared with a neighbouring part. Print the fit's
   residual per (y, z) bin: a big residual in one area means a real shape the terms miss, and moving
   vertices there makes a crease. Stop the box before the panel turns a corner (into the tail, the roof);
   a polynomial can't follow a corner and leaves a wave across the panel. Corners need a swept surface.

   A corner whose section changes with height (a side that tucks in towards the top while the tail stays
   upright) can't be swept with one profile. Loft instead, as rear_corners.py does: measure the plan outline
   (|x|, z) at four or five heights, round and resample each to the same number of points, smooth each column
   of points upwards with Chaikin, and build the grid for both sides. Extend it a little below and above the
   outer levels so vertices at the zone's edges find it. Move the vertices onto it with a fade from pinned
   vertices, as for a fitted surface.

   A step or edge in the panel's section (a flare's top edge, a bumper's lip, the cowl's step down to the
   bonnet) is smeared by a polynomial. Add a piecewise linear profile across it instead: hat functions
   `clip(1 - |y - h| / step, 0, 1)` at heights h a few centimetres apart, each times 1, z and z² (or x² across a
   symmetric panel), as rear_wings.py and bumpers.py do. A rounding between two faces (a wing's top turning into
   its side) is fitted in a frame turned 45 degrees about the length, with the profile across the rounding.

   The panel's folds (vertices pushed past their neighbours) survive a move along one axis: relax the vertices
   along the surface first, keeping seam vertices still (or the seam lines turn wavy) and capping each slide at a
   few centimetres (on a sparse flat area they slide far). A vertex that belongs to the panel but whose own normal
   is tilted (a fold, or a stray wall the conversion left on a seam) pins its neighbours: judge a seam vertex's
   facing by the best of its twins, and let a folded strip's vertices move whichever way they face.

   Where three faces meet in a crumpled junction (an A-pillar's foot by the mirror), no surface fits; Taubin's
   method (alternate steps of 0.5 and -0.53 towards the neighbours' mean, ~30 rounds, faded) smooths a small one.

   When the panel spans several parts (body and boot lid), smooth on the joined mesh (below); per part, the
   fade differs on each side of a seam and the seam opens.
5. Seams that zigzag or parts that reach in tongues onto the wrong panel come from convert.py choosing faces by
   rules where its cuts didn't reach. Recut them: join the parts into one bmesh with an int face layer for
   the part, weld the seams (remove_doubles 1e-5), bisect along the straight seam line inside a zone, deal the
   zone's faces out again by which side of the line they are on (leave black liners where they are), then
   copy the bmesh once per part, delete the other parts' faces and write it back. The parts must share the
   palette order and have identity transforms (assert both). Faces handed to a smoothed part aren't on its
   surface yet: run that part's smoothing again (bumpers.py rear after rear_corners.py). Render the parts in
   object colours (Workbench color_type OBJECT, `o.color` per part) to see who owns which faces.
6. Details (grooves, steps, intakes, pockets): first smooth, then cut straight lines with bmesh bisect_plane
   (as convert.py cuts colour fields), then push the cut lines in or out along the surface's level normal.
   Recesses: bmesh.ops.extrude_face_region, delete the original faces, translate the new verts, colour faces
   and walls black. Where a cut ends on the seam, split the body's matching edge (bmesh.utils.edge_split) so the
   seam stays closed.
7. Larger reshaping (lean of the lamps, an edge running out further): a smooth displacement field over all
   Export objects, fading out by height and length. Leave out the wheel, flaps, exhaust and mirrors, and move
   rigid units (the spot lamp pod) whole by the field's value at their origin.
8. Render the "after" with the same views, put before and after side by side with
   `ffmpeg -i before.png -i after.png -filter_complex hstack out.png` (this ffmpeg has no drawtext, so say in the
   caption which side is which) and send them with SendUserFile.
9. Run `blender -b <the .blend> -P blender/slivers.py` after the last change: smoothing, cuts and recuts leave new
   sliver triangles in the paint, which the toon outline draws as dark streaks. It only rotates edges, so the shape
   stays. Export with `blender -b <the .blend> -P blender/export.py`, run `npm run typecheck`, and commit on the branch
   when the user asks. Don't push until they have seen the images.

## Pitfalls

- Clear the GLB's custom normals (convert.py does it now) before judging a render. Blender shades with them, so
  old lumps keep showing in renders even when the shape is smooth. The game computes its own normals, so they
  never reached the game: always check that the exported .ts changes.
- Laplacian or Taubin smoothing and analytic fits to the decimated mesh's own points don't remove the lumps
  from a panel; the triangles are too uneven. Projection onto a designed surface does. (Taubin does help a
  small crumpled junction that no surface fits.)
- A fit with nearly as many terms as points, or a vertex that moves but wasn't in the fit (barely facing along
  the axis), lands on the fit's extrapolation and flies off by metres. Keep the terms well under the points,
  move only vertices facing along the axis, and clamp the value or cap the move. Print the largest move.
- The high-resolution Meshy model is not always cleaner. Its mesh is adaptive (few points on flat areas), its
  panels carry fine creases and its shut lines grooves that the nearest point snaps into, a thin plate (a
  spoiler) has both faces within reach, and screens, doors and wipers can be crinkled. Render it from the
  car's views before choosing zones; on the Volpe the fits looked better everywhere. To place it, run ICP from
  the car's vertices onto the model's surface (the other way the scale collapses), starting from the bounding
  boxes without accessories (a roof aerial) and the wheels, with the scale held for the first rounds.
- Don't relax across sharp profile corners; the corners smear into a ragged band. Smooth first, cut and push
  afterwards.
- extrude_face_region keeps the original faces, flipped, in front of the recess. Delete them.
- Moving vertices doesn't create edges: on the sparse mesh a field can't make a crisp edge where no vertex row
  exists, so check the vertex rows (print them) before choosing a field's ramps.
- Don't build new geometry on the black holes' edges from the conversion; they are jagged and the result looks
  torn. Build from smoothed, measured curves instead.
- Align a reference on the front axle (compare.py does), never on its nose: Meshy models carry accessories
  (spot lamp pods) in front of the grille. Meshy proportions can be off (a short wheelbase); before following
  the reference on lengths, check the blueprint and tell the user if they disagree.
- Keep the overall measurements: after reshaping, compare the panel's extremes (nose, tail, width) with
  src/render/bodies/<carId>.ts and the blueprint. Smoothing onto a measured face can silently shorten the car
  when the old face had a lump at the extreme.
- Paint the conversion's stray colour islands before smoothing (paint triangles in a screen, a wiper blade's
  glass on the cowl), or they stay pinned as dents.
- Scratch .py files in the scratchpad can shadow standard modules (an `inspect.py` breaks numpy); give them
  distinct names and run Blender's Python with -I.

## Rules

- English in code, comments and commits; chat may be Swedish.
- No real brand or model names, also not in file names or captions.
- A script in the repo for every change to the .blend, with a docstring saying how to run it, so the change can
  be reviewed and redone.
