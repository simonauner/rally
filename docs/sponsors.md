# Sponsor deals in the career

A plan, not built yet. Every rate and limit is a starting value to be playtested.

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
| 8 | A second supplier, now from all five, and a main sponsor with a decal or colour deal. |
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
| STOPPA | Brakes and suspension, brake service | 40% |
| Kolvex | Engine, engine service | 30% |
| NORDGREPP | Tyres and wheels, tyre changes | 35% |
| VäxelVerket | Drivetrain, clutch service | 50% |
| Plåtslagarn | Body parts, body repairs | 40% |

What each saves on one car fitted with every part in the area and driven 200 km, with service at its average cost:

| Company | Kvarn 240 GL (class 1) | Kaze (class 2) | Sora 2.0 Turbo (class 3) |
| --- | --- | --- | --- |
| STOPPA | 9 000 kr | 9 800 kr | 11 000 kr |
| Kolvex | 7 290 kr | 14 550 kr | 20 100 kr |
| NORDGREPP | 7 350 kr | 12 950 kr | 16 100 kr |
| VäxelVerket | 7 000 kr | 18 250 kr | 20 250 kr |
| Plåtslagarn, without repairs | 7 400 kr | 8 800 kr | 8 800 kr |

The first choice is close to even in class 1, and STOPPA falls behind in the classes above. That is a reason to change
supplier, but raise its rate if nobody keeps it.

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
| Decals (8 wins) | Large decals | 5% |
| Colour (8 wins) | Paint and decals | 10% |
| Full livery (15 wins) | Paint, graphics, decals and rims | 15% |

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
- A sold part still gives 25% of its list price. No discount leaves less than 50% to pay, so only a free part gains
  anything, and what was paid need not be saved.
- The career saves the deals (company, kind and number of finishes when signed), the waiting offer and when the next one
  is due. Finishes come from `finished`. `isCareerState` validates it all, and careers without it are valid.
- The choice of livery on a works car needs a new field in the garage. `livery` is taken: `migrateCareer` refunds it.
- `ownedModels` gives every view of an owned car its paint, rims, decals and livery, so deals go in there.

## Order of work

1. **Balance.** A script that plays the same series of championships with and without deals and compares the number needed
   to afford a Kaze and a Sora. Aim: clearly fewer with deals, and no supplier best in every class. Settle the rates first.
2. **Suppliers and small sponsors.** Offers, signing, prices and saving. Decals use today's rows, the biggest deal in the most
   visible one. Part decals go in the same release, so a career with a win always has an offer to fill the bare car.
3. **Main sponsor with decal and colour deals,** the money, and the preview. The start number has the front doors, so large
   decals need a place of their own, checked in pictures on every body.
4. **Full livery,** on ordinary and works cars. The bands are fractions of the car's side, so one design per sponsor should
   fit every body; check each one.

Tests in each step: buying, changing cars, replacing a small sponsor, a retired championship, an old career, sync, and
selling a car and buying it back.

Left out: a free part from the main sponsor, since it pays in money, and paid rim colours with Fälgfix, since the rims are
only earned by level today.
