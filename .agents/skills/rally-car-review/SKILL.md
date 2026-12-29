---
name: rally-car-review
description: Review and refine rally-sim cars against reference photos in Blender and in the game. Use for whole cars, individual panels, lamps, wheels, seams, reflections, matched close-ups and millimetre export checks ("granska bilen", "förbättra modellen", "jämför med foton").
---

# Review a rally-sim car

Use the active checkout's `.agents/skills/rally-car-review/` and its scripts. Follow [AGENTS.md](../../../AGENTS.md)
for project rules, tests and publishing. For construction from a dense source, use `car-cast` throughout the build.

## Scope and evidence

- For an inspection ("kolla läget", "jämför", "vad bör vi fixa"), show the current car beside the
  reference. Rank findings by visibility while driving, deviation from the reference and technical
  impact. Say what already matches. Leave the model alone. Answer questions about earlier choices
  before making further changes.
- For corrections ("fixa", "förbättra"), iterate within the requested scope. Reuse the right worktree.
  For a new car, check Git status and normally start a separate worktree from the intended base.
  Protect existing work. Limit refinements to the intended variant, sources and exports. Leave shared
  rendering, physics, liveries and other cars alone unless requested.
- Trace the exact display name in `src/physics/params.ts` to the body, separate rim if any and Blender
  folder. Distinguish variants such as Corbeau GT and Rally. Start with supplied photos, then project
  references and local sources per AGENTS.md. Request missing evidence only if it affects the work. Read the recipe and locate the dense source.
- Resolve disagreements in this order. Honour explicit choices and approved exceptions first. Check
  photos of the correct year, market, trim and equipment from several angles. Use verified dimensions,
  wheelbase and track to calibrate scale and perspective. Measure the dense source and record where it
  distorts the real car. Borrow techniques from other cars, deriving dimensions and materials anew.
  Report missing views and ambiguous variants.
- Flag equipment seen in photos but absent from the source. Ask before adding it (e.g. spot lamps or
  mud flaps) unless the user already requested or approved it. Only add details supported by the
  references and the task.

## Baseline and matched views

1. Before editing, save the actual game export, rims and matching game images outside the repo.
   Keep one common baseline across a list of changes and save intermediate versions. For a new
   refinement, use the latest approved result. For a new car, compare Blender views to photos and
   document uncertainty until the first playable export. Save that build as **Första spelversion**
   before refining it. Label photos and source renders separately. Never substitute another car.
2. Start the project's dev server on a free port in the intended worktree. Read the camera code and
   confirm the worktree, car, wheels and options in the browser. Try
   `crash.html?car=<URL-encoded display name>&cam=0,0.94,6,23` or `&cam=3.45,1.43,5.25,21`.
   Verify WebGPU is active for final images, especially paint,
   reflections, glass, chrome and lighting. Report if unavailable.
3. Save URLs and lock camera, field of view, lighting, livery, wheels, condition, resolution and crop.
   Prefer 2048 × 1280 for close-ups. Wait for a stable, fully loaded car. Capture both profiles, front,
   rear, all four corners, overhead and a normal chase view when available for whole-car work.
   For a part, match the photo, add a revealing reverse angle and check the opposite side.
   Separate studio and driving views. Check lamps off and on where possible.
4. Run `check_mesh.py` as described under **Final checks and delivery** on the saved body and each
   separate rim. Record per-part results, including zeros. If a baseline image is missing, recreate it
   from the correct saved revision in a separate directory without overwriting local work. Report
   anything you cannot reconstruct. A photo cannot replace a game baseline.

## Work one part at a time

1. Prioritise silhouette, proportions, fit and reflections at normal game size. For a cosmetic change
   across several cars, prove the improvement on one representative car before applying it elsewhere.
   Judge each car individually.
2. Compare wheel centres, outlines, feature lines and mounts. Account for perspective and focal length.
   Measure in model coordinates before judging slope or width. Sample several sections through corners,
   gaps at multiple heights and lens depth at top and bottom. Separate relative lamp heights from lens tilt.
3. Trace `blender/<model>/cast_body.py` or its equivalent through `delivered()`, `parts/`, later
   material changes, local origins and recentring. Edit the lasting source. Preserve material roles,
   sharp edges, `shade`, `lip` and `bridged` as defined in the repo. Respect asymmetry, openings, lamp
   mounts and wheel fit. Mirror normals too and check winding. Never change test metadata to hide faults.
4. Save the last verified state and change one thing. Rebuild according to the recipe and export with
   `blender/export.py -- ao` where supported. Never hand-edit generated data. Check the new export
   with `check_mesh.py`. If a triangle collapses, compare its Blender area against local positions
   rounded as the exporter rounds them. Move, merge or retriangulate vertices as appropriate.
   Subdividing thin triangles alone may leave the problem.
5. After each meaningful iteration, open fresh game shots beside the baseline, previous result and
   photos. Compare close-up, reverse angle and whole car. Investigate gaps, shadows, protrusions and
   degraded reflections. If one view regresses, adjust and reshoot or restore the best verified
   version without overwriting user work.
6. Keep cosmetic changes only if the improvement shows in ordinary review images for the task.
   Revert your own attempt if it only reduces warnings or requires extreme magnification to see.
   For technical fixes and specifically requested details, verify the actual requirement.
   Continue until relevant views match, regressions are resolved and further gains are marginal at
   game size, or report a concrete blocker.

## Photo overlays

Use overlays when shape, proportions or joints matter and the photo angle can be reproduced.

1. Trace the photo first. Separate visible edges and seams from livery, shadow and reflection. Colour
   each part separately, mark uncertain stretches or leave them open. Save crop and curves in pixels.
2. Match height, direction, distance and field of view. Pick two or more well-separated anchors outside
   the tested edges, e.g. lower inner tail lamp corners when checking outer edges. Mark them and validate
   against other details. Anchors alone cannot prove a match. Check occlusion at another depth, such as
   a mirror behind a rear wing. Vary distance while compensating field of view to keep anchor spacing
   fixed. Test camera height separately.
3. Translate, rotate and scale all lines uniformly together. Local stretching or separate fits hide
   alignment errors. Correct perspective with the camera. Never extend a local fit across the whole car.
4. Read offset and direction at corners, midpoints and along curves. Report resolution and estimated
   uncertainty. Try other plausible distances or anchors. Separate stable errors from perspective effects
   and verify in 3D before quoting millimetres or changing geometry.
5. Show the same curves and colour key on the photo and game view. Lock camera and overlay for both
   revisions. For dense overlays, allow individual parts to be hidden and show the originals.

## Bodywork and fittings

### Continuous surfaces, trim and wings

- Compare silhouette, volume and mounts against several photos before replacing a part. Lock approved
  contours. Sora's original spoiler silhouette matched better. Only the insides of the supports needed
  smoothing. Reject a cleaner mesh if it weakens the resemblance.
- Sample sections before, at and after seams. Build a common reference surface across front wing,
  door and rear quarter. Control longitudinal lines and sections with splines, fading displacement
  towards locked edges. Derive normals from that surface where reflections should flow through.
  Keep real gaps, creases and returns. Check grazing light from both directions.
- Lock sound joints, profile endpoints and intentional folds. Sample several sections through sills,
  lower doors, bumper corners, boot lids or wings. Isolate waviness in shape, triangulation or
  interpolated normals. Use cubic splines where helpful. Control height, depth and radius independently.
  Clamp open ends and use periodic curves for closed profiles. Check intermediate measurements since
  B-splines can miss their control points. Keep tangents continuous across a symmetric wing's centre.
- Offset trim evenly from its panel and end each strip at door gaps. Check for double outlines over
  existing geometry. Follow moving reflections from several angles, especially at retained edges.
  Avoid smoothing across folds or hiding silhouette errors with normals.

### Bonnets and intakes

Check high oblique and low front views. Establish bonnet curvature and lock joins to wings, windscreen
and lamps. Shape intake crown, foot, overhang, mouth and braces separately. Match openings, ribs, mesh
and fasteners to the photos. The higher view on Sora 2.0 Turbo revealed two mesh openings per side
grille separated by a painted rib. Check inserts follow the panel without floating or cutting through.

### Small parametric parts

Measure in the part's local plane and sweep sections along a guide curve. Fit depth and radii to the
surface. Separate handle grip, pocket and lock, mirror housing, foot, seal and glass, and side repeater
lens and bezel. Follow glass curvature with wiper arm, joint and blade. Check both sides and preserve
intentional differences. See `blender/soraTurbo/finishing.py` and `polish.py`.

### Stepped wheel arch flares

Use when the reference has a clear ledge or the user requests one. See `blender/soraRally/wings.py`
when available.

1. Trace the inner break, ledge slope and outer edge in front, high oblique and side photos. Sample
   sections before, over and after the wheel centre. Separate ledge width from arch projection.
   On Volpe, the door and upper wing share a smooth surface. Begin the flare below it.
2. Save correct boundary points at door, bonnet, lamp, bumper, arch and side skirt. Preserve repeater
   and vent mounts. Check tyre clearance at steering lock.
3. Fit two longitudinal cubic splines through inner and outer breaks. Control width and height independently.
   Converge them where the flare fades. Build continuous sections from the base over the relatively
   flat ledge to the flank and arch. Give the outer edge a small controlled highlight radius. If the
   old mesh fights the shape, rebuild inside locked edges with triangles following the breaks.
4. Derive normals from spline tangents and cross sections. Keep the paint highlight break and exclude
   the arch return from smoothing. Check both sides for stretched lettering, colour projected from
   the opposite side and buried details. Scope projection fixes to this car's wing.
5. Compare matched front, front three-quarter, high oblique and profile crops on both sides, especially
   lamp and door ends. Check seams in leak view and silhouette in full view. Report ledge width and
   height difference above the wheel centre in mm and any remaining deviations.

## Inward triangles reported by cast_check

`blender/cast_check.py` compares each geometric normal to the nearest reference surface normal at
the triangle centre. Thin edges, mounts and rebuilt profiles can hit the far side. Before flipping winding:

1. Run `scripts/check_orientation.py` on the affected part using matching Blender and export revisions.
   `--reference` requires the full cast with Reference and Export collections and the `lip` and `bridged`
   attributes. Omit it for the game .blend. Adapt paths, part name and Blender command.

   ```sh
   script="$PWD/.agents/skills/rally-car-review/scripts/check_orientation.py"
   python3 "$script" --part wing --export src/render/models/henryTurbo4x4.ts
   blender -b /path/to/full.blend --python-exit-code 1 -P "$script" -- --part wing --export src/render/models/henryTurbo4x4.ts --reference --limit 12
   ```

2. Inspect each edge-connected component for zero area, duplicates, open edges, edges with more than
   two faces and neighbours traversing a shared edge in the same direction. Inspect intentionally open
   shells, glass and interior details locally. For a closed shell without intersections, positive signed
   volume suggests outward winding and negative suggests inward. Account for cavities. Never clear all
   components based on the part's net volume.
3. Blender also tests intersections within each component between triangles sharing no vertices.
   Check contacts across components and parts separately. Standalone Python only checks the export
   and skips intersections. The export check merges identical millimetre positions within each part
   across material boundaries. Rounding can merge distinct surfaces too, so compare with Blender.
   A stored `nor` can differ due to smoothing. Check geometric orientation separately.
4. Read `--reference` examples in mm in car coordinates (x left, y up, z forward). Inspect the triangle
   and matched reference polygon and view both sides in game. Classify as confirmed fault, reference
   mismatch or uncertain. Name missing checks. Successful execution means a report was generated.
   Retain the original warning and test metadata.

Henry Mesa at `a7fdbc8` had 66 flagged triangles, all underneath. The wing and three mounts were
individually closed, consistently wound and positive in volume in both formats. Winding was retained.
Recheck every model independently.

## Older lamps and fluted glass

- Identify year and lamp variant. Read partitions, flute direction and density, tint, seals and any
  wiper from photos. Identify whether the lens or bulb gives the indicator its colour.
- Fit bowls, bulbs and bezel to the local lens plane and curvature. Check depth along all edges and
  around corners. Separate lens and reflector. Preserve partitions and individual field colours under
  shared rear glass. See Mesa's `tail_optics`, `indicator_reflector` and `twin_reflectors` where available.
- Trace material roles through export and rendering. Check chrome, emissive fields, brake and reverse
  lights for correct function and side. Scope model-specific effects. Verify flute visibility close
  up and stability at distance.
- Compare off and on with the same camera, including brake and reverse separately where supported.
  Try oblique views and driving distance. Look for glare, square chrome patches, merged fields,
  protrusions and wipers cutting through glass. Report the modes actually tested.

### Indicators wrapping around bumper corners

See Sora 2.0 Turbo's `rebuild_indicators` in `blender/soraTurbo/front_bumper.py` and `turboIndicator`
and `lensCover` in `src/render/carMesh.ts`. Derive dimensions, colours and fluting from this car's photos.

1. Read the opening from the front and obliquely. Follow the top shadow, inner edge slope and wrap
   around the corner. Check distance to the intake below.
2. Build sections along a bumper-following spline. Curve the lens slightly, bevel edges and return
   them to a narrow recessed black seal. Keep left and right separate.
3. Apply glass reflections and flutes only to the lens material. Measure along the curve for uniform
   pitch. Pair strong primary flutes with subtler cross flutes where visible. Fade fine detail at
   distance with `fwidth`.
4. Sora simulates a reflector with a soft brighter area behind amber glass. Dim the edges and retain
   bumper shadow. If an unlit indicator looks lit, reduce base brightness and reflector contrast.
5. Check matched views of both corners obliquely from the front and symmetry head-on. Examine seals
   close up and check that flutes blend without flickering at driving distance.

## Final checks and delivery

1. **Rebuild and compare.** Rebuild from the saved source after the last edit. Compare the whole car
   with the photos, common baseline and relevant intermediate versions. For a focused task, check the
   affected area and neighbours. Distinguish an applied outline from a recess or opening. Confirm
   intentional asymmetry against photos and check symmetry elsewhere. Record matches, omissions and
   uncertainties, including details missing from the dense source.
   - Front — intake depth, slats, dividers, indicators, headlamp wipers and windscreen wiper arms,
     joints and parked positions.
   - Sides and roof — repeaters, handles, locks, filler side, trim, creases and C-pillar ends.
   - Rear — lamp fields, lid lock, small mounts, bumper dividers, exhaust lip, interior and clearance
     in the cut-out.
2. **Check fit in motion.** Inspect adjacent panels, livery, lighting and moving parts at their limits.
   Compare with and without relevant options on the correct variant, including aerial versus roof
   light bar and exhaust versus bumper. Check for double edges and unexpected reflections. Compare
   normal, `&leak` and `&leak=lined` views from several angles. Separate holes and reversed faces from
   shadows, creases, reflections or protrusions. Check intersecting triangles and normals locally in
   Blender against the baseline. Distinguish mounting depth from visible penetration.
3. **Verify the export.** Check Blender geometry and the actual millimetre-rounded game coordinates.
   Compare each body and rim separately from the worktree root.

   ```sh
   python3 .agents/skills/rally-car-review/scripts/check_mesh.py /path/to/before.ts src/render/models/model.ts
   ```

   The script reads Base64 `pos` and `index` in mm without executing TypeScript. It counts zero-area
   and exactly coincident triangles within each part regardless of winding. Check orientation and
   cross-part intersections separately. If the format changes, inspect the exporter and update the
   check. Compare part names, failure types and measurements. Equal totals can hide new faults.
   Check triangle budget, materials and untouched parts. Trace faults to their source.
4. **Confirm reproducibility.** Re-export the saved game file with identical settings in a separate
   directory and compare bytes. Investigate differences. Check the Git diff and new files. Run the
   checks in AGENTS.md for the changed code. Fix regressions in scope individually and repeat the
   affected checks with new images. For inspection only, report recommendations.
5. **Refresh menu photos** after a significant change visible in whole-car views (part, lamp, grille,
   bonnet, window or rim). Do this in the same delivery after review. Skip barely visible technical fixes.
   - **Klasser** uses `src/assets/car-*.webp`. Run `npm run photos` and open the printed URL with
     `?cars&only=<exact display name>` for every variant sharing the part, e.g. Kvarn 240 GL and Turbo.
   - For the class picker, check `CLASSES` in `tools/stagePhotos.html`. If included, use `?classes`
     for `src/assets/class-*.webp`. It regenerates all four classes. Keep only the affected files.
   - Verify both normal and `-4k` versions were refreshed. Inspect and show both before and after.
6. **Show the result.** For every edit, even a small one, show at least one matched game pair inline
   labelled **Före** and **Efter**. Name the baseline and disclose any other changes since that version.
   Include matched whole-car views for whole-car work. For several cars, lead with one revealing pair
   per variant and say where to look. Link remaining angles, labelled references, close-ups and
   intermediates by part or car in a local gallery when numerous.
   Report each detail briefly, with measurements before and after (especially subtle technical fixes),
   unaffected parts, tests, missing or failed checks, uncertainty and remaining issues in priority order.
   Distinguish confirmed faults from source differences. Only claim images and tests actually verified.
