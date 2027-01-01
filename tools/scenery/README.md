# Stage scenery checks

Run the development server with `npm run dev`. This offline report tool uses Node 24, Chrome with hardware WebGPU and Playwright (tested with 1.66.1). Install Playwright outside the checkout if it is not already available. Use a private, persistent output directory outside the repository. Set RALLY_URL to the origin of the dev server if it differs from http://127.0.0.1:5173.

```sh
npm install --prefix "$OUTPUT/browser" playwright@1.66.1
export NODE_PATH="$OUTPUT/browser/node_modules"
npm run scenery -- "$OUTPUT" baseline
# After changing the game, reuse the baseline cameras.
npm run scenery -- "$OUTPUT" trial baseline
```

Open baseline.html or trial.html in the output directory. A run name identifies one build. Repeat an interrupted command on the same build to resume, or a completed command to refresh its references and checks. Use a fresh name for each build. Do not mix builds within a run. Keep the report with its runs and references folders.

- The five routes in plan.ts use the local coordinates from pipeline.py. The start view at 0 m is the route origin. The finish view looks towards the gate. Grinsbol's 410 m photo uses 400 m and a small yaw adjustment on the smoothed bend. Check position and direction manually near parallel roads. A Street View link asks for a nearby panorama and does not guarantee coverage.
- Use the reference key shown above each image. For example, put a permitted local reference in references/varmskog/130.png (also accepts jpg or webp) and repeat the command. No imagery is downloaded by the tool. A photo selected in the page is temporary. Keep photographs and generated output out of source control.
- Select the largest discrepancy and record the date, side and confidence. Give recent measured terrain and vegetation data priority over old photography. Separate geometric errors from different lighting, season, camera height, race barriers or a wrong road. Review comparable points on multiple stages before changing a shared model.
- Export notes as RUN-notes.json in the output folder to seed the next report for that run. Existing browser notes for that report take precedence. Stage and point links use #folder/metres.
- RUN-checks.json ranks paired game frames by mean absolute RGB change as a percentage of the total range, after resizing to 240 × 122. Large changes warrant visual review. This metric cannot tell improvement from regression. Never score a photograph this way. FPS is a single stationary sample from the in-game panel. Check a full drive separately before accepting performance changes.
