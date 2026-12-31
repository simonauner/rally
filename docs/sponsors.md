# Sponsor deals in the career

Released to everyone on 23 December 2026. The rates are balanced in a simulated career (`npm run balance`,
`tools/sponsorBalance.ts`), not yet against real ones.

There are two tiers since 22 December 2026. A first version also had suppliers, one or two to choose out of up to five, but
the choice was hard to understand and felt arbitrary.

## The idea

Nobody covers a car in company names for free: a name on the car is paid for. Deals cut what parts and service cost, so
more of the prize money goes towards the next, dearer car. The bigger deals also give a reason to keep driving: another
round on Medium, or in another car, pays again.

- A sponsor's name is on the car only while there is a deal. Fitted parts no longer add decals by themselves.
- A deal counts only in a car that carries the sponsor's name. No name, no discount and no money.
- Deals belong to the driver and follow to every car owned now or later, except works cars in their works livery.

## What wins open

A win is a championship won for the first time in a class and on a difficulty: 216 in all. Towards the main sponsor each
championship counts once per class whatever the difficulty (the keys of `wonOn`): 72 in all, 18 in each class.

| Wins | Brings |
| --- | --- |
| 1 | The first sponsor's offer, always. |
| 2 and on | A new sponsor's offer in 75% of cases, until all have called: the small ones first, then the bigger ones, each in random order. |
| After that | In 50% of cases one of the eleven is drawn: a new offer from one the driver has no deal with, an extension from one there is. |
| 15 | The main sponsors: one of three, with its full livery, which works cars can wear too. |

A sponsor drawn that has nothing to give is a win without an offer: its deal is fully extended, a bigger one covers its
product, its last offer still waits, or every part it sells is fitted. After two wins in a row without an offer the third always brings
one, then drawn only among those with something to give.

Each win is drawn for once and the result is saved, so reloading changes nothing. A career that already has the wins gets
their offers when it is loaded, but no extensions, as there is nothing to extend yet. Offers wait until they are answered.
A company turned down, or whose deal is ended, may call again once all have called. Wins are kept for later while the driver
has only works cars.

With every offer signed there are about 3, 6, 11 and 18 offers after 4, 8, 15 and 30 wins, the first extension comes at about
win 16 and the last offer at about win 48.

## Sponsors

There is no limit on how many a driver has. They are of different sizes: some sell a single product, others a whole area
(the garage's part groups, `Upgrade.group`) with its service. Where two overlap, signing the bigger one ends the deal with the
smaller, also when that gave more, and the offer shows what is lost before the player signs. A small one makes no
offer while a bigger one covers its product. So there is never more than one discount on a product.

A deal can be extended twice, each time for a bigger discount. An extended deal gets a second logo on a
different part of the car, preferably facing another direction. Hood logos start beside the number and work
outwards. The first logos fill the doors and fenders before the hood, then the
bumpers, roof and boot lid. The extensions go when the deal ends or is replaced. The small ones, without a whole
area, call first:

| Company | Sells | Discount | Extended | Replaced by |
| --- | --- | --- | --- | --- |
| Andas Filter | Sports air filter, intake | Free | – | Kolvex |
| Skivgården | Brake discs and calipers | 50% | 60, 70% | STOPPA |
| BRUMM | Exhaust systems | 50% | 60, 70% | Kolvex |
| Nattljus | Light bars | 50% | 60, 70% | Plåtslagarn |
| Lyktglas | Headlight repairs | 30% | 40, 50% | – |
| Kulörverket | Paint | 50% | 60, 70% | A main sponsor |
| **Bigger:** NORDGREPP | Tyres and wheels, tyre changes | 20% | 25, 30% | – |
| STOPPA | Brakes and suspension, brake service | 40% | 50, 60% | – |
| VäxelVerket | Drivetrain, clutch service | 30% | 40, 50% | – |
| Plåtslagarn | Body parts, body repairs | 15% | 20, 25% | – |
| Kolvex | Engine, engine service | 30% | 35, 40% | – |

What the bigger ones save alone, never extended, in the simulated career of a player who drives on Easy and wins two championships in three:

| Company | Class 1 | Class 2 | Class 3 |
| --- | --- | --- | --- |
| STOPPA | 19 900 kr | 26 400 kr | 48 000 kr |
| Kolvex | 32 700 kr | 30 000 kr | 48 700 kr |
| NORDGREPP | 13 000 kr | 25 700 kr | 51 800 kr |
| VäxelVerket | 15 600 kr | 23 200 kr | 42 300 kr |
| Plåtslagarn | 17 000 kr | 34 600 kr | 68 500 kr |

Plåtslagarn depends on how much the car is dented (8 700, 16 300 and 26 300 kr with 40% of the repairs).

## Main sponsor

Nordolja, NORDVOLT and TURBOLAGET pay the same, so the choice is about looks. The money is a share of the
championship's prize money, on top of it and untouched by the service bill.

It decides the paint, graphics, decals and rims, and pays 15%.

The liveries are in `src/career/sponsors.ts`. The sponsor's name runs large under the start number, where most bodies have
room; `mainSponsorY` in the body's shape moves it where a sill or strip would cover it. Look at one with
`crash.html?webgl&main=Nordolja&car=…`. As the sponsor decides the paint, its deal ends one with Kulörverket.

Winning all 18 championships in a class for the first time on Medium gives 606 000 kr in class 1 and 1 818 000 kr in
class 4, so a full livery adds about 91 000 and 273 000 kr. The first win on each difficulty pays its prize in full, so
going from Easy to Medium pays the sponsor money again too.

## Works cars

A works car keeps its works livery by default. It then shows no sponsors and no deal counts in it. From 15 wins the
player can switch each works car between its works livery and the main sponsor's, free and as often as they like. In the
sponsor's livery every deal counts.

## Changing and ending deals

A deal runs until it is ended, which the player can do after three championship finishes with it. The discount and the decals
go at once. A deal that a bigger one replaces ends without that wait. The driver's own paint and rims stay saved under the sponsor's and come back when the deal ends.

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
- A sold part still gives 25% of its list price. No discount on a part leaves less than 30% to pay, so only a free part gains
  anything, and what was paid need not be saved.
- The career saves the deals (company, number of finishes when signed and extensions), the waiting offers, how many wins
  have been drawn for, how many in a row brought nothing and who has called. Finishes come from `finished`. `isCareerState` validates it all, and careers without it are valid.
- The choice of livery on a works car is `sponsorLivery` in the garage. `livery` is taken: `migrateCareer` refunds it.
- `ownedModels` gives every view of an owned car its paint, rims, decals and livery, so deals go in there.

## Old careers

A career with wins from before the deals gets one notice for all its first offers, which says where the parts' decals went; someone
without a win only reads that in the news. Deals survive a change made on a device with a version from before them.

## What the balance shows

How many championships it takes to afford each car, with every offer signed as it comes, extensions too:

| Player | Deals | Kaze | Sora 2.0 Turbo | Hoshi Rally |
| --- | --- | --- | --- | --- |
| Easy, wins two in three | without | 31 | 65 | 115 |
| | with | 26 | 49 | 81 |
| Easy, wins two in five | without | 61 | 133 | 242 |
| | with | 46 | 88 | 153 |
| Medium, wins every other | without | 32 | 65 | 118 |
| | with | 30 | 54 | 87 |

Up to the Hoshi Rally the main sponsor alone saves 14–21% of the way and all the others together 17–26%, of which the
extensions are 2–4 points. How often the offers come hardly matters.

Tests in each step: buying, changing cars, replacing a smaller sponsor, a retired championship, an old career, sync, and
selling a car and buying it back.

Left out: a free part from the main sponsor, since it pays in money, and paid rim colours with Fälgfix, since the rims are
only earned by level today.
