---
name: meshy-smooth
description: Smooth out lumps in a panel of a car converted from an AI-generated (Meshy) mesh (a bumper, the bonnet, a wing), add the panel's details (grooves, intakes, lips, lamp pockets) or reshape it towards a reference model, and deliver before/after images. Use when the user says a part of a converted car is lumpy ("knölig", "räta ut", "släta ut"), wants a panel more like the reference, or wants details modelled into it.
---

# Smooth and reshape a panel of a converted Meshy car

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
9. Export with `blender -b <the .blend> -P blender/export.py`, run `npm run typecheck`, and commit on the branch
   when the user asks. Don't push until they have seen the images.

## Pitfalls

- Clear the GLB's custom normals (convert.py does it now) before judging a render. Blender shades with them, so
  old lumps keep showing in renders even when the shape is smooth. The game computes its own normals, so they
  never reached the game: always check that the exported .ts changes.
- Laplacian or Taubin smoothing and analytic fits to the decimated mesh's own points don't remove the lumps;
  the triangles are too uneven. Projection onto a designed surface does.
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
- Scratch .py files in the scratchpad can shadow standard modules (an `inspect.py` breaks numpy); give them
  distinct names and run Blender's Python with -I.

## Rules

- English in code, comments and commits; chat may be Swedish.
- No real brand or model names, also not in file names or captions.
- A script in the repo for every change to the .blend, with a docstring saying how to run it, so the change can
  be reviewed and redone.
