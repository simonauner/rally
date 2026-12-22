# Sponsor deals in the career

Suppliers, small sponsors and the main sponsor's full livery are built but only offered on the dev server (`sponsorDeals`
in `src/dev.ts`); the main sponsor's decal and colour deals at 8 wins are still a plan. In a build
`?sponsorer` turns them on in that browser until `?sponsorer=av`, to try them in a real career. The rates are
balanced in a simulated career (`npm run balance`, `tools/sponsorBalance.ts`) and still to be playtested.

## The idea

Nobody covers a car in company names for free: a name on the car is paid for. Deals cut what parts and service cost, so
more of the prize money goes towards the next, dearer car. The bigger deals also give a reason to keep driving: another
round on Medium, or in another car, pays again.

- A sponsor's name is on the car only while there is a deal. Fitted parts no longer add decals by themselves.
- A deal counts only in a car that carries the sponsor's name. No name, no discount and no money.
- Deals belong to the driver and follow to every car owned now or later, except works cars in their works livery.

## What wins open

A win is a championship won in a class, counted once whatever the difficulty (the keys of `wonOn`): 72 in all, 18 in each class.

| Wins | Opens |
| --- | --- |
| 1 | Three places for small sponsors. The first offer comes at once. |
| 3 | The first supplier: choose one of STOPPA, Kolvex and NORDGREPP. |
| 8 | A second supplier, now from all five, and a main sponsor with a decal or colour deal (not built). |
| 15 | The main sponsor's full livery, which works cars can wear too. |

A full car has one main sponsor, two suppliers and three small sponsors. A career that already has the wins gets the
offers when it is loaded. The player can decline, and choose later in the garage.

## Sponsor tiers

What a company can deliver follows from its tier.

| Tier | Delivers | Pays with |
| --- | --- | --- |
| Small | One product or one repair | A discount on it, or the part for free |
| Supplier | A whole product area, with its service | A discount on everything in the area |
| Main sponsor | Nothing for the car | Money at every championship finish |

### Suppliers

The areas are the garage's own part groups (`Upgrade.group`), so they cover both parts catalogues and future parts.

| Company | Area | Discount |
| --- | --- | --- |
| STOPPA | Brakes and suspension, brake service | 60% |
| Kolvex | Engine, engine service | 40% |
| NORDGREPP | Tyres and wheels, tyre changes | 25% |
| VäxelVerket | Drivetrain, clutch service | 50% |
| Plåtslagarn | Body parts, body repairs | 20% |

What each saves alone in the simulated career of a player who drives on Easy and wins two championships in three:

| Company | Class 1 | Class 2 | Class 3 |
| --- | --- | --- | --- |
| STOPPA | 11 400 kr | 31 600 kr | 56 000 kr |
| Kolvex | 11 500 kr | 33 500 kr | 61 400 kr |
| NORDGREPP | 10 900 kr | 30 600 kr | 60 200 kr |
| VäxelVerket | 11 000 kr | 34 500 kr | 57 100 kr |
| Plåtslagarn | 13 900 kr | 36 200 kr | 83 700 kr |

They are close, so the choice follows how the player drives and shops. Plåtslagarn depends on how much the car is
dented: it is the best for a careless driver and the worst for a clean one (6 800, 14 900 and 29 300 kr with 40% of the repairs).

### Small sponsors

| Company | Product | Offer | Covered by |
| --- | --- | --- | --- |
| Andas Filter | Sports air filter, intake | Free | Kolvex |
| BRUMM | Exhaust systems | 50% | Kolvex |
| Skivgården | Brake discs and calipers | 50% | STOPPA |
| Nattljus | Light bars | 50% | Plåtslagarn |
| Kulörverket | Paint | 50% | – |
| Lyktglas | Headlight repairs | 50% | – |

A small sponsor fills a gap until a supplier covers it. Signing a supplier ends the small deals in its area at once and
frees their places; the offer says which ones before the player signs. A small sponsor whose product is already covered
makes no offer. So there is never more than one discount on a product.

After the first offer a new one comes at every third championship finish while a place is free, in a fixed order: no
dice, so reloading changes nothing. Companies with nothing left to sell the player are skipped. An offer stays until it is
answered, and a declined company goes last in the order.

### Main sponsor

Nordolja, NORDVOLT and TURBOLAGET pay the same, so the choice is about looks. The money is a share of the
championship's prize money, on top of it and untouched by the service bill.

| Deal | The sponsor decides | Pays |
| --- | --- | --- |
| Decals (8 wins, not built) | Large decals | 5% |
| Colour (8 wins, not built) | Paint and decals | 10% |
| Full livery (15 wins) | Paint, graphics, decals and rims | 15% |

The liveries are in `src/career/sponsors.ts`. The sponsor's name runs large under the start number, where most bodies have
room; `mainSponsorY` in the body's shape moves it where a sill or strip would cover it. Look at one with
`crash.html?webgl&main=Nordolja&car=…`. As the sponsor decides the paint, its deal ends one with Kulörverket.

Winning all 18 championships in a class for the first time on Medium gives 606 000 kr in class 1 and 1 818 000 kr in
class 4, so a full livery adds about 91 000 and 273 000 kr. The first win on each difficulty pays its prize in full, so
going from Easy to Medium pays the sponsor money again too.

## Works cars

A works car keeps its works livery by default. It then shows no sponsors and no deal counts in it. From 15 wins the
player can switch each works car between its works livery and the main sponsor's, free and as often as they like. In the
sponsor's livery every deal counts, small ones and suppliers included.

## Changing and ending deals

A deal runs until it is ended, which the player can do after three championship finishes with it. The discount and the decals
go at once. Two things do not wait for that: a supplier replacing a small sponsor, and moving up to a bigger deal with
the same main sponsor. The driver's own paint and rims stay saved under the sponsor's and come back when the deal ends.

## In the garage

- Each offer shows what it would save on the parts the current car lacks, and on service per 100 km in its class.
- Before signing, the player can look at every owned car on the turntable as it is and as it would be, with the other
  sponsors' decals in place. Nothing is saved until **Skriv på** (Sign).
- Prices show the ordinary price, the discount and what is paid.

## Rules for the code

- One function prices parts, paint, service and repairs with the deals applied, for the menus and the purchase alike.
- The service discount comes after the cap of half the prize money: each item's share of the capped bill is discounted.
  Taken before the cap it would often save nothing, as the cap applies at most finishes off the podium.
- The repair discount stays out of `partCosts`: the achievements use it to tell whether a stage added damage.
- A sold part still gives 25% of its list price. No discount on a part leaves less than 40% to pay, so only a free part gains
  anything, and what was paid need not be saved.
- The career saves the deals (company, kind and number of finishes when signed), the waiting offer and when the next one
  is due. Finishes come from `finished`. `isCareerState` validates it all, and careers without it are valid.
- The choice of livery on a works car is `sponsorLivery` in the garage. `livery` is taken: `migrateCareer` refunds it.
- `ownedModels` gives every view of an owned car its paint, rims, decals and livery, so deals go in there.

## Releasing

In one change: make `sponsorDeals` always true and remove it with what only runs without it (`sponsorsOf`), give the
item in `src/news.ts` that day's date, and update README and this file. Checked before it (22 December 2026): deals reach
another device through the sync server and survive a change made there by a version from before them; a career with wins
gets one notice for all its offers, which says where the parts' decals went. Someone without a win only reads that in the news.

## Order of work

1. **Balance.** Done: see below. The script's repair costs and placings are guesses; check them against real careers.
2. **Suppliers and small sponsors.** Built, dev server only (`src/career/sponsors.ts`, `deals.ts`). Offers, signing, prices and saving. Decals use today's rows, the biggest deal in the most
   visible one. Part decals go in the same release, so a career with a win always has an offer to fill the bare car.
3. **Main sponsor with the full livery,** the money and the preview, on ordinary and works cars. Built, dev server only,
   and checked in pictures on every body.
4. **Decal and colour deals at 8 wins,** and moving up from them to the full livery.

### What the balance shows

How many championships it takes to afford each car, with every built deal taken as it opens (STOPPA and VäxelVerket):

| Player | Deals | Kaze | Sora 2.0 Turbo | Hoshi Rally |
| --- | --- | --- | --- | --- |
| Easy, wins two in three | without | 23 | 53 | 102 |
| | with | 22 | 45 | 82 |
| Easy, wins two in five | without | 43 | 111 | 213 |
| | with | 40 | 83 | 158 |
| Medium, wins every other | without | 25 | 55 | 108 |
| | with | 24 | 49 | 85 |

The main sponsor's money is most of it: alone it saves 12–18% of the way to the Hoshi Rally, a supplier alone 3–9%
and the small sponsors 2–5%. Before the Kaze the deals have hardly had time to matter.

Tests in each step: buying, changing cars, replacing a small sponsor, a retired championship, an old career, sync, and
selling a car and buying it back.

Left out: a free part from the main sponsor, since it pays in money, and paid rim colours with Fälgfix, since the rims are
only earned by level today.
