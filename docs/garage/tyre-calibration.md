# Class rules 3 · tyre calibration

Run `node --import tsx tools/tyreCalibration.ts` to reproduce the figures from the recorded simulation runs. No new driving or physics changes are needed.

For the tyre runs in buildDrives.json, compare the same car, surface, controls and seed with and without the upgrade. Use the median percentage saved in each group with at least three paired finishes. The median of 18 analogue groups is 2.21%. At the existing benchmark of 0.14% per point from [garage 12](12.md), this is 15.76 points. The keyboard check gives 14.61 points across 16 groups.

Cap the marginal gain for 6% extra tyre grip at 16 points over the same road build with factory grip. Keep smaller gains, the original class floors, factory cars and the weight component unchanged. No model-specific exceptions. Revisit the calibration if another upgrade changes gripScale or a different grip step is introduced.

On the separate classTimes.json runs (11 road cars × 13 stages per input), mean absolute error in predicted tyre time saving fell from 1.013 to 0.413 percentage points with analogue input and from 1.014 to 0.503 with keys. This checks tyre effects on stock cars. It does not measure overall class accuracy or predict every tuned build.

With tyres alone, Arashi now scores 226 (class 3), Bayern 159 (class 2) and Sora 233 (class 3). The full Hoshi and Mesa test builds fall to class 3. Old results stay in their class. Frozen v2 runs and unversioned older clients can submit to the previous board only if the server reproduces that class. Release the sync server before the game.

Rule 3 raises the entry thresholds for classes 2, 3 and 4 to 160, 185 and 250 to give the fastest class 3 road car room for upgrades. This is a progression choice. Sora goes from 217 to 233 with tyres, 237 stripped, 239 with the intercooler and 242 with intake. Boost on that build reaches 250. Works cars remain in class 4 by their model floor. Rule 2 results retain the thresholds of 145, 166 and 230.

Run `node --import tsx tools/classCeilings.ts` for the maximum points by model and the corresponding parts. Use `--legacy` to include discontinued panels already owned. The tool checks the highest-scoring combination by buying it in an in-memory career. Scores need not predict the fastest stage time. The model floor always applies, including the 240 Turbo at 153 points in class 2.

Rule 3 uses the highest of the model class, points class and engine output class. The first whole metric horsepower of classes 2, 3 and 4 is 200, 300 and 380 respectively. Peak horsepower is rounded as in the workshop. Classing checks every combination of engine settings on fitted parts. A mild map cannot lower the class. The garage compares both maxima before and after a purchase. Rule 2 had no horsepower limit.
