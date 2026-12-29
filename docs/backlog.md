# Backlog

What is left from plans that are otherwise done, and what was decided against. Nothing here is started. Take a line out when it is done.

## Plans still open

- **Upscaling over time:** [rendering/03](rendering/03-upscaling.md).
- **Own stages as ways:** phase 3 in [road-network.md](road-network.md). Own stages are still saved as spurs and turned into ways as they load.
- **Garage:** the proposals in [garage/12.md](garage/12.md#proposals-not-built).
- **Garage camera on parts that need new models:** wheel off with the suspension showing for springs and dampers, the car lifted for the
  skid plate, and an open bonnet with the new parts for air filter, throttle and anti-roll bars. Ask before ordering models. The
  camera turns to a chosen part on desktop only, by choice.

## Small things

Checked against the code on 28 December 2026:

- "Hämtar topplistan…" in `src/boardMenu.ts` can flash by when the answer comes fast. Use `slowLoading` (`src/slowLoading.ts`), as the car dealer does.
- Whether a field is a meadow or has bales depends on the driving direction (`isMeadow` in `src/physics/stage.ts`). Putting it right
  moves bales, which the car can hit. See "Faults found" in [map-inventory.md](map-inventory.md).
- Three long stages lack the real land in the distance that one of their parts has (`FILES` in `src/render/farLand.ts` goes by the stage's own name):
  Grinsbol–Åsterud, Larssäter–Stor-Jangen and Södra Hulteby–Lungsund.

Noted 22–23 December 2026, not checked since:

- The arrow beside a long car name is close to the card at 720p.
- Some mapped fields have no shape, and some buildings are drawn twice ([map-inventory.md](map-inventory.md)).
- Red paint looks brown in shade on snow.
- At Stor-Jangen a white strip of water lies in a field, about 3,896 m in on the left.
- WebGPU warns of a draw with nothing in it on some stages. It does not show.

An idea: no mountains can be seen from today's winter stages ([geo-decision.md](geo-decision.md)). A new winter stage near the mountains would have them.

## Decided against

Don't build these again without asking.

| What | Why |
| --- | --- |
| Tractors and other machines on the fields (MIL-03) | They must stand at least 55 m from the road and hardly show while driving |
| Fields that follow the season (MIL-04) | Dropped by the user, 23 December 2026 |
| The next long-term goal on the career page (KAR-13) | The line beside the cash cluttered the page |
| Power and torque curves in the car's specifications (D2-16) | Dropped by the user, 23 December 2026 |
| Depth in the road | [rendering/04](rendering/04-road-depth.md): not seen while driving |
| Pressed tracks in snow and mud | [rendering/05](rendering/05-pressed-tracks.md): likely to be as hard to see as the depth in the road |
