# 6 · Give each rally a character

Make the route and service choices matter. Start at CHAMPIONSHIPS, eventWeather and ChampionshipProgress in src/career/championship.ts. Review route lengths, real weather limits, stage credits, lighting and existing service and tyre choices.

## A · A recognisable calendar

- [x] Give all 18 events a concise identity and a practical preview. Pilot a contrasting sprint and endurance pair. Try posters, individual trophies, start gates, local rivals from 1 and short introductions. Distinguish direction, surface, visibility and service distance before entry.
- [x] Preserve these design directions: Skogsrallyt as opener, Tallmoklassikern as technical test, Vinterrallyt for snow specialists, Forsrallyt as sprint, Israllyt for precision, Höstrallyt for uncertain weather, Värmlandsrallyt as first endurance test, Västerbottensrallyt as the marathon and Midsommarrallyt as the prestige event. Inspect the remaining routes before naming their defining challenges.
- [x] Playtest discovery of long events. Compare today's nine short wins with an early optional long-stage invitation from 3. Keep the existing unlock order during the pilot.

### A handoff

The calendar and class picker share a route card. Stage names retain the reverse suffix, distances run from start to finish, and service is available between stages. The light range describes the start and end. Open the stages to see each surface split, map and time of day. Weather is still rolled at entry.

Forsrallyt (13.7 km) and Västerbottensrallyt (128.0 km) use the same snow surface but very different distances. Their lightning and northern star marks recur on the poster strip, start gantry and trophies. Tore Turbohm and Majken Mittdiph respectively carry a home-driver label only when drawn into the field. No pace or selection bonus. WebGPU checks covered both cards, a normal start on Näs and a reverse start on Valsfäboda at dusk.

The progression fixture in `tests/championshipPreview.test.ts` compares the fifth class win with the ninth. At five wins the next class opens, while the first long championship remains four wins away. For 3B try an optional Grönlund–Backarna invitation at five wins (8.759 km, daylight gravel, 357 s class 1 gold). This previews the actual opener without granting a championship win. The comparison is simulated. Player feedback on that invitation awaits 3B.

The first two cups share the version 1 defaults through `eventRules.ts`.

## B · Shared rules for special events

- [x] Own the event description on the dispatch board. Defaults reproduce every existing event. Keep rule versions at entry and separate service availability from stage transitions, tyre choice, damage and retirement.
- [x] Trial alternate service stops, two long legs without service, a final bonus stage with explicit scoring, a mostly night rally and demanding road conditions. Explain exceptions on entry and at the preceding service. Test variants as specials before altering existing competitions or records.
- [x] Provide small fixtures for 3, 7 and 10. Preserve weekly restrictions and real-road data. Keep new formats out of regular unlock counts unless deliberately integrated.

### B handoff

The rule contract lives in `eventRules.ts`. A new entry stores a versioned copy alongside its build. Validation accepts the original calendar and the first two cup saves without snapshots. Keep the known v1 definitions when introducing any future version. The regular calendar, its weather rolls, its prizes and its unlock order are unchanged.

- The rear-drive cup offers a single repair stop after stage two. The works cup carries damage for 22.357 km across two long stages. Every transition still offers tyres, save and retirement. The briefing and service tent show the distance to the next stop or finish.
- The midnight challenge uses three copies of existing road definitions with night lighting. Damage to the headlights and auxiliary lights survives the transition and reload. The vintage cup uses rain, wet roads and rain with the normal grip and rival slowdowns.
- The turbo cup awards five seconds to everyone tied for the fastest final stage at timing-board precision. Lowest adjusted total wins. The final stage breaks ties, then places are shared. The adjusted time is the cup record. The usual decider and split projections would omit this bonus, so they are suppressed on this final stage.
- For 3 and 7 use the real special events in `cupDefs.ts`. For 10 see the ten-stage test-only route in `tests/championshipPreview.test.ts`. It combines existing lighting, mixed surfaces, weather by season and four service stops. It is absent from the calendar.

WebGPU checks resumed a damaged car at night on Ämten, confirmed a skipped service and tyre choice, retired at Lindås without a result and opened the repair tent after the second rear-drive stage. A scripted turbo finish recorded 296 seconds after a 301-second run and a five-second bonus. Human testing is still needed for bonus size and the difficulty of finishing at night with damaged lights.

## Prove it

Compare baseline routes, weather, purses and stops for all classes. Test a skipped service with damage, broken lamps at night, last-stage bonus ties, reload, legacy race and retirement. Check the player knows when they can repair next. Verify any new art in both directions.

See the [dispatch board](README.md) for shared contracts, checks and handoff.
