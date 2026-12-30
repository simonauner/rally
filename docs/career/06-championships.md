# 6 · Give each rally a character

Make the route and service choices matter. Start at CHAMPIONSHIPS, championshipWeather and ChampionshipProgress in src/career/championship.ts. Review route lengths, real weather limits, stage credits, lighting and existing service and tyre choices.

## A · A recognisable calendar

- [x] Give all 18 events a concise identity and a practical preview. Pilot a contrasting sprint and endurance pair. Try posters, individual trophies, start gates, local rivals from 1 and short introductions. Distinguish direction, surface, visibility and service distance before entry.
- [x] Preserve these design directions: Skogsrallyt as opener, Tallmoklassikern as technical test, Vinterrallyt for snow specialists, Forsrallyt as sprint, Israllyt for precision, Höstrallyt for uncertain weather, Värmlandsrallyt as first endurance test, Västerbottensrallyt as the marathon and Midsommarrallyt as the prestige event. Inspect the remaining routes before naming their defining challenges.
- [x] Playtest discovery of long events. Compare today's nine short wins with an early optional long-stage invitation from 3. Keep the existing unlock order during the pilot.

### A handoff

The calendar and class picker share a route card. Stage names retain the reverse suffix, distances run from start to finish, and service is available between stages. The light range describes the start and end. Open the stages to see each surface split, map and time of day. Weather is still rolled at entry.

Forsrallyt (13.7 km) and Västerbottensrallyt (128.0 km) use the same snow surface but very different distances. Their lightning and northern star marks recur on the poster strip, start gantry and trophies. Tore Turbohm and Majken Mittdiph respectively carry a home-driver label only when drawn into the field. No pace or selection bonus. WebGPU checks covered both cards, a normal start on Näs and a reverse start on Valsfäboda at dusk.

The progression fixture in `tests/championshipPreview.test.ts` compares the fifth class win with the ninth. At five wins the next class opens, while the first long championship remains four wins away. For 3B try an optional Grönlund–Backarna invitation at five wins (8.759 km, daylight gravel, 357 s class 1 gold). This previews the actual opener without granting a championship win. The comparison is simulated. Player feedback on that invitation awaits 3B.

The cups share the version 1 defaults through `eventRules.ts`. Before adding nonstandard service in B, snapshot the rules on entry, show the next repair distance across skipped stops and connect the actual repair screen to those same rules.

## B · Shared rules for special events

- [ ] Own the event description on the dispatch board. Defaults reproduce every existing event. Keep rule versions at entry and separate service availability from stage transitions, tyre choice, damage and retirement.
- [ ] Trial alternate service stops, two long legs without service, a final bonus stage with explicit scoring, a mostly night rally and demanding road conditions. Explain exceptions on entry and at the preceding service. Test variants as specials before altering existing competitions or records.
- [ ] Provide small fixtures for 3, 7 and 10. Preserve weekly restrictions and real-road data. Keep new formats out of regular unlock counts unless deliberately integrated.

## Prove it

Compare baseline routes, weather, purses and stops for all classes. Test a skipped service with damage, broken lamps at night, last-stage bonus ties, reload, legacy race and retirement. Check the player knows when they can repair next. Verify any new art in both directions.

See the [dispatch board](README.md) for shared contracts, checks and handoff.
