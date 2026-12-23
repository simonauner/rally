# Rallysim · Designplan 2

**Mål** — Gör instrumenten lättare att läsa i fart, ge spelaren ett pålitligt köpflöde och gör svenska rallysträckor mer igenkännbara med verklig geografi.

Underlaget är den andra designauditen av `c508ee3` och efterföljande beslut. Alla uppgifter nedan är öppna vid planens start. ID:n gäller denna plan. Hänvisningar till D2 avser den tidigare auditens lista. Storlekar och mått är uppskattningar för planering.

## Börja här

1. Ge en utvecklare **HUD-11**. Det är en liten, avgränsad ändring som går att bedöma med två jämförelsebilder i en tidtagen etapp.
2. Ge en annan utvecklare **GEO-01**. Välj ett enda bra testläge innan någon bygger fjärrterräng. Fortsätt med **GEO-02** och visa prototypen tidigt.
3. **BIL-11**, **MEN-11** och **MIL-01** kan starta oberoende. Låt samma person ta BIL-11 till BIL-13 i följd om flera samtidiga ändringar i bilväljaren skulle bli besvärliga.
4. Vänta med massgenerering av terräng, hela modellbibliotek och stora grafikomläggningar tills det finns en bedömd prototyp och en kostnadsmätning.

### Prioriterad kö

| Prio | Uppdrag | Ansvar | Storlek | Beroende |
|---|---|---|---|---|
| 1 | HUD-11 · Större instrument | UI | S | Inget |
| 2 | BIL-11 · Rätt modell vid bilbyte | Frontend och 3D | M | Inget |
| 3 | BIL-12 · Otillräckligt saldo | UI | S | BIL-11 vid gemensam integration |
| 4 | BIL-13 · Relativa jämförelser | UI och speldesign | M | BIL-11 |
| 5 | MEN-11 · Kompakt nyhetsyta | UI | M | Inget |
| 6 | GEO-01–03 · Verklig fjärrterräng | Geodata och 3D | L | Ett steg i taget |
| 7 | MIL-01–02 · Gårdar och byggnader | Geodata och 3D | L | Inventering före modeller |
| 8 | MIL-03 · Jordbruksmaskiner | 3D | M | MIL-01 |
| 9 | MIL-04 · Årstider på fälten | 3D | M | MIL-01, samordna med MIL-03 |
| 10 | MIL-05 · Fler kartlagda landmärken | Geodata | L | MIL-01 |
| 11 | GFX-11–12 · Kontaktskuggor och material | Grafik | M per uppgift | Gemensamma referensbilder |
| 12 | KAR-11–13 · Karriär och belöningar | Speldesign och UI | L totalt | Inventera före ändring |

S motsvarar ungefär en halv till en arbetsdag, M en till tre dagar och L flera dagar. Dela L-uppgifter vid beslutspunkterna nedan. Datatillgång och modellarbete kan påverka tiden kraftigt.

## Beslut som gäller alla uppdrag

- **Skadeindikatorn lämnas helt oförändrad.** Ingen ny animation, placering, synlighet eller händelsestyrning. D2-13 utgår.
- **Mobil är pausad.** D2-03, D2-10 och D2-15 utgår ur denna omgång. Undvik att ändra befintliga touchregler när desktop får större instrument.
- **Verklig geografi styr.** Nya fasta landmärken kräver kartstöd. Bevara byggnaders läge, kontur och riktning där uppgifterna finns. Använd höjddata för terräng. Inga påhittade berg eller generiska bergsbilder.
- **Tillfälliga detaljer får tolkas.** En traktor på en kartlagd åker är möjlig miljögestaltning. En ny gård, väg eller bro kräver underlag. Håll isär observerade kartfakta och dekorativa antaganden.
- **Samma plats ska gå att känna igen.** Använd stabilt objekt-ID och säkra reservnycklar från kartkoordinater. Undvik slump baserad på laddningsordning, bildruta eller sekvensnummer i en etapp. Samma gård ska se likadan ut i båda körriktningarna.
- **Befintlig spelkänsla bevaras.** Ändra inte fysik, vägprofil, kollisioner, tider, ekonomi, ljud eller sparformat som en bieffekt av visuellt arbete. Rapportera behov av sådana ingrepp separat.
- **Behåll uttrycket.** Följ [designprinciperna](design.md) för typografi, gul markering, kontrast, lutning och mellanrum. Svensk och engelsk text ska fungera.
- **Granska en ändring i taget.** Använd aktuell main som bas i en separat arbetskopia om andra ändringar pågår. Håll varje uppgift i en egen diff. Visa före och efter och invänta granskning före commit enligt befintligt arbetssätt. Låt en godkänd ändring ingå i basen för nästa beroende uppgift.

## Mall för delegering

Kopiera följande och byt ut ID.

> Läs docs/designplan-2.md, de gemensamma besluten och uppgift HUD-11. Kontrollera aktuell implementation innan du ändrar något. Genomför endast denna uppgift och dess tester. Bevara andras pågående arbete. Leverera en körbar lokal förhandsvisning, exakt väg till vyn, jämförbara bilder eller kort klipp, ändrade filer, testresultat och kvarstående risker. Ange vilka antaganden du gjort. Lämna ändringen separat för granskning. Gör ingen commit eller push före godkännande.

För uppgifter som gäller inventering ersätt förhandsvisningen med ett kort beslutsunderlag. Den som delegerar kan följa status med checklistan längst ned.

---

## 1 · Instrument och etappindikator

### HUD-11 · Förstora den runda mätaren på desktop

**Bakgrund.** Farten går att läsa, men skalan runt varvtalsbågen och växeln blir små vid 720p. Behåll mätarens form, färger, digitala fart och befintliga växellogik.

**Kodstart** — `index.html` vid `#gauges.compact` och `#leaders`, `src/hud.ts` vid `drawGauges` och `hudScale`, `src/main.ts` vid `leadersEl` och `ResizeObserver`.

**Arbete**

1. Ta en bild i en tidtagen etapp med synlig mellantid, etappindikator och kompakt mätare. Testbanan räcker inte för att bedöma etappindikatorn.
2. Prova cirka 25–30 procent större mätare. Utgå från 196 px höjd i stället för 154 px vid standardskala. Den kompakta ritramen är 600 × 420 och CSS-ytan 220 × 154. Cirka 280 × 196 behåller proportionerna. Kontrollera den synliga cirkelns faktiska mått och skärpan på skärmar med olika pixeltäthet.
3. Börja med 16 px marginal till höger och nedtill. Centrera etappindikatorn över själva cirkeln. Den omgivande ritramen innehåller också yta för växelmönster och laddtryck.
4. Behåll så mycket av etappindikatorns längd som möjligt. Flytta dess nederkant från 184 till ungefär 228 px över skärmens nederkant om det behövs. Bevara beräkningen som undviker tidtagningen upptill. Använd gärna gemensamma CSS-variabler så att avstånden följer mätarens storlek.
5. Vid låg höjd eller stora HUD-inställningar ska etiketter, mellantider och markörer fortfarande gå att skilja åt. Begränsa förstoringen om indikatorn annars blir oanvändbar.

**Godkänt när** — Fart, växel och varvtalszon syns tydligare i rörelse. Ingen överlappning med tid, markörer eller växelmönster vid 1280 × 720 och 1920 × 1080. Prova automat, manuell, turbobil och en etapp med flera markörer. Klassisk vy, touch och skadeindikator är oförändrade. Kontrollera också F1-läget.

**Leverans** — Samma etapp och kameravinkel före och efter, en närbild med manuell turbo samt kort klipp vid växling. Ange uppmätt mätarstorlek och återstående längd på etappindikatorn.

## 2–4 · Bilhandlaren

### BIL-11 · Synkronisera namn, pris, köp och 3D-modell

**Observation.** Vid snabb bläddring syntes föregående Kvarn under namnet Corbeau. I `src/carSelect.ts` uppdateras informationen direkt medan modellbygget kan skjutas upp och laddas asynkront.

**Kodstart** — `src/carSelect.ts` vid `showroom`, `wanted`, `build`, `pickCar` och `step`. Granska även köpet i `src/career/menus.ts`.

**Arbete** — Skilj på vald modell och senast visad modell. När de skiljer sig ska den gamla bilen döljas eller tonas ut direkt. Visa ”Laddar bil…” vid märkbar väntan. Håll bläddring och Tillbaka aktiva. Blockera köp och bekräftelse tills modellen för det valda ID:t är klar. Ignorera sena svar och frigör överflödiga resurser. Vid laddningsfel ska spelaren kunna försöka igen eller välja en annan bil. Förladda närliggande modeller endast om mätning visar nytta.

**Test** — Kall cache, varm cache, långsamt nät, snabba vänster/höger-byten, återgång till första bilen, Enter mitt i bytet och Esc under laddning. Prova ett simulerat misslyckat modellbygge.

**Godkänt när** — Ingen gammal bil visas som den nya. Rubrik, modell, pris och bekräftelse avser samma ID. Ett bekräftat köp ger en bil och ett avdrag. Zoom, rotation, jämförelse och specifikationer fungerar som tidigare.

### BIL-12 · Gör det tydligt när pengarna inte räcker

**Kodstart** — `src/carSelect.ts` vid `offer` och `actionLabel`, `src/career/menus.ts`, `src/menu.ts`, `index.html`.

| Tillstånd | Önskat beteende |
|---|---|
| Köpbar | Gul markerad åtgärd med pris och kvarvarande saldo |
| För dyr | Mörk yta med pris, ”Saknas” och belopp. Gul fokusram vid tangentbordsval |
| Låst | Hänglås och läsbart upplåsningskrav även vid fokus |
| Ägd | Fortsatt bortfiltrerad från försäljning och identifierad i jämförelsen |

**Arbete** — Använd befintlig prisberäkning och köpregler. Förklara hindret med text och färg. Behåll möjlighet att fokusera raden och läsa orsaken. Vid byte efter ett nekat köp ska gammalt felmeddelande försvinna helt.

**Godkänt när** — Prova saldo exakt lika med pris, en krona för lite, låst och ägd bil. Endast köpbar bil öppnar köpbekräftelse. Kontrollera mus och tangentbord samt långa engelska texter. Använd testprofil med kontrollerat saldo.

### BIL-13 · Ge egenskapsstaplarna en referens

**Kodstart** — `src/carSelect.ts` vid `barsHtml`, `specRows`, `rank`, `delta` och befintlig jämförelse. Se även `index.html`.

**Arbete** — Visa vald referensbil med namn. Använd en uttryckligen vald jämförelsebil i första hand. Om garaget är tomt kan spelaren fästa en bil som referens. Undvik att referensen byts vid varje piltryck. Visa aktuell poäng och differens på samma rad, exempelvis ”Fäste 48 ▲ +35”. Ge oförändrade värden en neutral markering. Använd samma skala och beräkningar för båda bilarna. Lägre tid är bättre för acceleration mätt i sekunder.

**Godkänt när** — A mot B och B mot A ger motsatta differenser. Samma bil ger noll. Ingen referens visar en ren grundvy. Förbättring och försämring går att läsa utan färg. Beskrivning, pris och köp ryms vid 720p. Befintliga uppgraderingar respekteras.

## 5 · Huvudmenyn

### MEN-11 · Låt nyheterna ta mindre plats

**Kodstart** — `src/news.ts`, `src/main.ts` vid `newsHtml`, `src/menu.ts`, `index.html`.

**Arbete** — Visa ett datum, en kort rubrik och högst tre rader om den senaste nyheten. Prova placering nere till vänster med fri sikt längs vägen. ”Läs mer” öppnar hela texten och vägen till tidigare nyheter. Undvik automatisk växling medan spelaren läser. Behåll fokus på spellägen vid start och återställ tidigare menyval när arkivet stängs.

**Godkänt när** — Prova ljus vinterbild, mörk skog och öppen väg. Menyn fungerar med och utan nyheter och med pågående mästerskap. Testa tangentbord, mus och handkontroll om tillgänglig. Huvudmenyns befintliga genvägar fungerar. Visa båda språken vid 720p.

---

## 6 · Fjärrterräng från verkliga höjder

**Visuell referens** — [Strada](https://github.com/Leonxlnx/Strada) för landskapsdjup, sikt och atmosfär. Rallysims egen terräng ska följa den verkliga platsen. Återanvänd inte Stradas modeller eller påhittade bergsprofiler.

**Teknisk utgångspunkt** — Läs `tools/stages/README.md`, `tools/stages/ground.py`, `tools/stages/lidar.py`, `src/render/terrain.ts`, `src/render/stage.ts` och `src/render/lighting.ts`. Vid auditens version har markgeneratorn ett yttre band på 260 m med 20 m rutstorlek. Kontrollera faktiska gränser på vald etapp. Undvik att ändra detta band för hela spelet för att testa en bakgrund.

### GEO-01 · Välj pilotetapp och kontrollera underlaget

1. Jämför två eller tre verkliga etapper. Leta efter ett krön, öppet fält eller vatten med lång sikt. Använd en platt sträcka som kontroll.
2. Välj tre fasta kamerapunkter på samma pilotetapp. Dokumentera etapp, meter från start, riktning, kamerahöjd, väder, ljus och bildvinkel.
3. Inventera befintliga höjddata och kompletterande källor. Redovisa täckning, upplösning, koordinatsystem, höjdsystem, licens och hur data får distribueras. Kontrollera tillgång innan hämtning. Inga inloggningsuppgifter i kod eller rapporter.
4. Räkna ut horisontens höjdvinkel längs flera siktlinjer. Kontrollera att höjder inte döljs av närmare terräng. Dokumentera hur kartans koordinater passar den lokala etappens axlar och höjdnollpunkt.

**Leverans och beslut** — Tre före-bilder, enkel profil med riktning och avstånd till synliga höjder, rekommenderad pilot och uppskattad datamängd. Om terrängen är för platt eller sikten skymd, välj en annan plats. Om datakälla saknas, dokumentera luckan och fortsätt med övriga uppgifter.

### GEO-02 · Bygg en avstängningsbar prototyp på en etapp

**Beroende** — GEO-01. En utvecklare ansvarar för integration mellan datagenerering och rendering.

| Avstånd, preliminärt | Representation |
|---|---|
| Ut till befintlig terränggräns | Bevara nuvarande mark, vägar, diken och fysik |
| Från överlapp med befintligt band till ca 2 km | Förenklad sammanhängande höjdmodell med mjuk övergång |
| 2–10 km | Grövre geometri, dämpade mark- och skogsfärger |
| 10–30 km | Horisontprofil endast där höjddata och verklig sikt motiverar det |

**Arbete**

- Generera data offline. Spara ett separat komprimerat underlag för pilotetappen. Inga externa anrop under körning.
- Börja med minsta avstånd som ger synbar effekt. Utöka först när en faktisk siktlinje kräver det.
- Förankra geometrin i samma världskoordinater som vägen. Hantera etappdelar och höjdskillnader vid skarvar. Testa rörelse i sidled så att nära och avlägsna objekt förskjuts naturligt.
- Låt närterrängen skymma bakgrunden. Dämpa kontrast och färgmättnad med avstånd och väder. Behåll befintlig sikt på vägen. Undvik synlig skarv, dubbla horisonter och flimrande ytor.
- Håll fjärrterrängen visuell. Undvik fysik, kollisioner, individuella träd, dynamiska skuggor och onödiga reflektionspass på långt håll.
- Lägg till ett enkelt testval för av/på. Om underlaget saknas eller inte kan läsas ska nuvarande rendering fungera.

**Godkänt när** — Samma tre kamerapunkter kan jämföras med av/på. Höjdryggarna ligger i rätt riktning. En platt kontrollvy är fortsatt platt. Horisonten sitter fast i landskapet under körning och kamerabyte. Vägen blir inte svårare att läsa. Leverera minst ett kort körklipp och en sidjämförelse.

### GEO-03 · Mät kostnad och fatta beslut om fler etapper

**Beroende** — GEO-02. Följ metoden i [QA-04](qa-performance.md). Mät samma maskin, rutt, hastighet, upplösning, grafikläge och väder. Kör uppvärmning och minst tre jämförbara mätningar per läge.

**Rapportera** — Median och 95:e percentil för bildtid, ritanrop, trianglar, extra data per etapp, uppskattad minnesåtgång och laddningstid. Testa både full grafik och Lite. Komplettera med verklig körning och mörker eller dis. Markera saknade mätningar.

**Förslag till beslutströskel** — Sikta på högst 1 ms extra bildtid vid 95:e percentilen på referensmaskinen. Utred avvikelser och mätbrus innan utrullning. Vid hög kostnad, minska upplösning eller räckvidd och testa igen. Om effekten är försumbar på en etapp, utelämna extra data där.

**Leverans** — Rekommendera utrullning, ytterligare optimering eller avgränsning till utvalda etapper. Lista vilka etapper som skulle vinna på effekten och varför. Skapa separata uppgifter för utrullning efter beslut.

---

## 7–10 · Svenska gårdar, åkrar och landmärken

### MIL-01 · Inventera vad kartan faktiskt beskriver

**Kodstart** — `tools/stages/maps.py`, `tools/stages/landmarks.py`, `tools/stages/roadside.py`, `src/physics/stage.ts`, `src/render/landmarks.ts`, `src/render/stage.ts`.

**Arbete** — Välj en gård, ett större jordbruksfält och en skogsmiljö. Lista tillgängliga objekt, källtaggar, vad som sparas i etappfilerna och vad renderaren redan gör. Kartlägg byggnadskonturer, användning, takform, material, höjd, fälttyp och eventuella grödor. Skilj på saknade värden och kända värden. Undvik att skapa dubbletter av befintliga balar, staket och hus.

**Leverans** — En tabell med objekt-ID, befintlig representation, säker förbättring, reservutförande och referensbild. Definiera en gemensam stabil nyckel för all variation. Låt varje objekttyp ha egen slumpsekvens så att en ny traktor inte ändrar alla hus.

### MIL-02 · Variera befintliga gårdar

**Beroende** — MIL-01. Börja med tre bostadsvarianter och två ekonomibyggnader på pilotgårdar.

**Arbete** — Prova falurött med vita knutar, gul träfasad och ljus puts. För ekonomibyggnader, börja med träklädd lada och plåthall. Följ kända taggar först. Variera fönstersättning, portar, tak, skorsten och slitage efter byggnadstyp och storlek. Samordna färger och takmaterial inom samma gård. Bevara verklig grundyta. Gör ingen kyrka eller maskinhall av ett oidentifierat hus.

**Godkänt när** — Visa minst tre gårdsmiljöer före och efter, återbesök samma plats från båda håll och kontrollera vinter samt sommar. Inga svävande väggar, inkonsekventa fönster, förändrade kollisioner eller tydliga hopp mellan detaljnivåer. Mät ritkostnaden.

### MIL-03 · Ge kartlagda fält och gårdar liv

**Beroende** — MIL-01. En traktor och en skördetröska räcker för första granskningen.

**Arbete** — Skapa enkla originalmodeller med läsbara silhuetter. Placera sparsamt inom dokumenterade fält eller gårdsytor. Uteslut små eller branta ytor, vatten, vägar, diken, avåkningszoner, byggnader och befintliga objekt. En skördetröska kräver lämplig gröda eller tydligt stöd för spannmålsfält och rätt säsong. Vid osäkerhet, välj generisk jordbruksutrustning eller lämna ytan tom.

**Godkänt när** — Visa en gård med traktor, ett lämpligt fält och minst ett kontrollfält som lämnas tomt. Placeringen upprepas mellan laddningar. Maskiner står i kontakt med marken och skymmer inte vägen. Inga nya osynliga hinder eller synliga maskiner på körbara ytor. Utöka senare med släp, redskap och vedstaplar om prototypen fungerar.

### MIL-04 · Säsongsanpassa befintliga fält

**Beroende** — MIL-01. Dela fälttyp och säsongsregler med MIL-03.

**Arbete** — Bygg vidare på dagens färger och vegetation för fält, äng och gårdsmark. Variera mognad, stubb, slåtter, höbalar och traktorspår. Följ fältets dominerande riktning. Använd kartlagd gröda när den finns. Anpassa maskiner och spår efter vald årstid. Håll förändringarna visuella.

**Godkänt när** — Samma fält känns igen i alla befintliga årstider. Inga maskiner som skördar i snö, spår som fortsätter över vägen eller balar i vatten. Minst en före-/efterserie från samma kamera. Kontrollera flimmer i fart.

### MIL-05 · Gestalta fler kartlagda landmärken

**Beroende** — MIL-01. Prioritera efter faktisk förekomst och synlighet från förarplats.

**Arbete** — Inventera exempelvis kyrkor, bensinstationer, särskilda broar och båthus. Kontrollera både noder och ytor samt om samma objekt redan har en generell byggnadsmodell. Börja med en kategori som syns tydligt på en befintlig etapp. Använd specifik modell bara när läge, typ och utrymme räcker. Undvik att extrapolera en hel anläggning från en enda punkt.

**Godkänt när** — Varje nytt fast landmärke kan spåras till karta och objekt-ID. En generisk byggnad ersätts på rätt plats utan dubblering. Testa även en etapp som saknar typen. Dokumentera datakälla, licens, reservmodell och hur berörda etapper regenereras.

## 11 · Grafik och material

### GFX-11 · Förankra däcken i marken

**Kodstart** — `src/carSelect.ts`, `src/render/workshop.ts`, `src/render/carMesh.ts`, `src/render/lighting.ts`.

**Arbete** — Kontrollera faktisk hjulhöjd och befintlig skuggning först. Prova mjuk kontaktskugga koncentrerad under däcken och en svagare skugga under karossen. Följ bilen och underlaget vid rotation. Börja i bilhandlaren.

**Godkänt när** — Jämför kort och lång bil framifrån, från sidan och snett bakifrån. Testa inzoomning och rotation. Inga mörka plattor, dubbla skuggor eller skuggor som sitter kvar när bilen byts. Säkerställ att upplyft bil i verkstad ser riktig ut.

### GFX-12 · Förbättra materialens läsbarhet

**Arbete** — Ta samma bilder som GFX-11. Jämför ljus och mörk lack, metall, olackerad plast och gummi. Justera en materialgrupp i taget. Granska befintlig våtvägs- och regnrendering innan du ändrar reflektioner. Kontrollera särskilt korrigeringen i `c508ee3` för vita bilar i regn.

**Godkänt när** — Vit lack förblir vit även i regn. Svarta detaljer behåller struktur. Lacken läser av miljön utan störande glans. Visa dagsljus, skymning, verkstad och regn. Dokumentera eventuell bildtidskostnad. Dynamisk nedsmutsning är ett separat senare beslut.

## 12 · Karriär och belöningar

### KAR-11 · Granska hela belöningsflödet

**Kodstart** — `src/career/menus.ts`, `src/career/achievements.ts`, `src/career/championship.ts`, `src/career/deals.ts`, `src/hud.ts`, [sponsorer](sponsors.md).

**Arbete** — Spela eller reproducera första köp, första etapp, personbästa, vinst, ny bilklass, uppgradering, sponsoravtal och avslutat mästerskap i separata testprofiler. Dokumentera vad spelaren får, varför och vad nästa val är. Skilj på produktionsläget och funktioner som kräver utvecklarläge eller aktivt tillval.

**Leverans** — En kort bildserie och en lista med observerade problem per händelse. Markera händelser som inte gått att testa. Prioritera två ögonblick att förbättra. Utgå inte från att befintliga sekvenser saknas.

### KAR-12 · Gör första bilköpet personligt

**Beroende** — KAR-11. Behåll befintlig köpbekräftelse och ekonomilogik.

**Arbete** — Prova rubriken ”Din första rallybil!” med bilnamn, nytt saldo och en tydlig väg till första tillgängliga tävlingen. Utgå från den verkliga bilen och tävlingen. Prova en kort kamerarörelse bara om den inte fördröjer nästa val. Undvik att visa samma förstaköpsbudskap vid varje köp.

**Godkänt när** — Köp ger exakt ett avdrag och en bil. Avbrutet köp ger ingen belöning. Spelaren kan gå vidare direkt, även med tangentbord. Nästa köp och återbesök använder ordinarie flöde. Verifiera båda språk och ljud av.

### KAR-13 · Visa nästa långsiktiga mål

**Beroende** — KAR-11. Samordna med befintlig trestegsguide, pågående mästerskap och sponsorflöde.

**Arbete** — Välj det mest relevanta målet för profilen. Prioritera fortsättning av pågående tävling, därefter nästa upplåsning eller ett giltigt erbjudande. Använd befintliga regler och verkliga framsteg. Prova exempelvis ”Nästa klass · 2 av 3 mästerskap vunna” endast när det stämmer med reglerna. Visa en primär uppgift åt gången.

**Godkänt när** — Testa ny profil, första bil, pågående tävling, nära upplåsning och fullt upplåst karriär. Inget mål pekar mot en otillgänglig funktion. Befintliga val förblir nåbara. Kontrollera återbesök och sparad progression.

---

## Senare kö från auditen

Dessa uppgifter är självständiga och kan plockas efter huvudkön. Avgränsa dem till desktop.

- **D2-04 · Handkontrollshjälp, M.** Följ aktiv styrmetod i `src/drivingHelp.ts`, `src/input.ts`, `src/gamepad.ts` och laddningstipsen. Prova tangentbord, handkontroll och byte under körning. Godkänt när första hjälpen visar rätt knappar utan att växla vid analogt brus.
- **D2-05 · Testbanans vägval, S.** Matcha `src/main.ts` mot `src/render/testSigns.ts`. Förslag ”← Raksträcka med gupp och hopp · Slinga med alla underlag →”. Kontrollera faktisk körväg, skylt och båda språken. Texten ska rymmas vid 720p.
- **D2-11 · Hjälprutan, S.** Prova att låta den kvarvarande H-ledtråden tona bort efter tio sekunders aktiv körning. Paus och intro räknas inte. Manuellt öppnad hjälp ska ligga kvar och aktuell tangent ska alltid fungera.
- **D2-16 · Tekniska kurvor, M.** Prototypa effekt och vridmoment från verkliga motorparametrar för en bil. Ange enheter, maxvärden och varvtal. Jämför mot befintlig tabell och bedöm om kurvan tillför mer än radardiagrammet innan något ersätts.
- **D2-18 · Dynamisk smuts, L.** Inventera befintliga effekter. Prova ett fordon på grus och lera. Jämför ren bil, halv etapp och mål. Respektera lack, dekaler, väder och omstart. Mät kostnaden innan fler modeller får effekten.
- **D2-21 · Resultatvy, M.** Utgå från KAR-11. Visa tid, differens mot relevant referens, eventuell belöning och nästa handling i tydlig ordning. Verifiera personbästa, första tid utan jämförelse, förlust och avbrutet lopp. Inga ändrade resultatregler.
- **Topplistans laddningsruta, S.** ”Hämtar topplistan…” i `src/boardMenu.ts` kan blinka till när svaret kommer snabbt. Använd `slowLoading` (`src/slowLoading.ts`) som i bilhandlaren.

## Gemensam verifiering och överlämning

- Kör `npm run typecheck` och `npm run build` efter kodändringar. Använd `npm run test:career` för köplogik och progression, `npm run test:hints` för hjälp och `npm run test:physics` för terräng, väg eller kollisionsnära ändringar. Rapportera exakta kommandon och resultat. Testa vad som faktiskt berörs.
- Använd isolerade testprofiler. Återställ aldrig en spelares riktiga sparfil. Håll testmaterial och genererade mellanprodukter utanför versionshanteringen om de inte är avsedda att levereras.
- Visa samma bil, kameravinkel, plats, ljus, väder, upplösning och grafikläge i jämförelser. Ange commit före, diff efter och väg genom menyerna. För ändringar under körning behövs även rörelse.
- Vid UI-arbete, verifiera 1280 × 720 och 1920 × 1080, svenska och engelska samt fokus och Esc. Använd [QA-03](qa-navigation.md) som bakgrund. Skilj på riktig utrustning och simulering.
- Vid grafikarbete, redovisa minst variant med och utan effekt, bildtid och kända begränsningar. Använd inte testbanans förändrade start som före- och efterbevis för ljus om kamerorna skiljer sig.
- Överlämna med uppgifts-ID, ansvarig, bascommit, förhandsvisning, ändrade filer, testresultat, antaganden och vad som behöver bedömas. Låt nästa person slippa återskapa testläget.

## Uppföljning

Markera först efter godkänd granskning. Lägg ansvarig, status och commit på respektive rad. Föreslagna statusar är ledig, pågår, för granskning, blockerad och klar.

- [x] HUD-11 · Förstora den runda mätaren på desktop — klar (Claude, 29a0460)
- [x] BIL-11 · Synkronisera namn, pris, köp och 3D-modell — klar (Claude, 5d8a299 och justeringar efter granskning)
- [x] BIL-12 · Gör det tydligt när pengarna inte räcker — klar (Claude, 5d8a299 och justeringar efter granskning)
- [x] BIL-13 · Ge egenskapsstaplarna en referens — klar (Claude, commits med BIL-13; en egen stapel för spelarens bil i stället för siffror, även i garaget)
- [x] MEN-11 · Låt nyheterna ta mindre plats — klar (Claude, se commit med MEN-11)
- [x] GEO-01 · Välj pilotetapp och kontrollera underlaget — klar (Claude, se commit med GEO-01)
- [x] GEO-02 · Bygg en avstängningsbar prototyp på en etapp — klar (Claude, se commit med GEO-02)
- [x] GEO-03 · Mät kostnad och fatta beslut om fler etapper — klar (Claude, se commits med GEO-03 och [geo-decision.md](geo-decision.md))
- [x] MIL-01 · Inventera vad kartan faktiskt beskriver — klar (Claude, se commit med MIL-01)
- [x] MIL-02 · Variera befintliga gårdar — klar (Claude, se commit med MIL-02)
- [ ] MIL-03 · Ge kartlagda fält och gårdar liv — struken (Simon 2026-12-23: traktorerna måste stå minst 55 m från vägen och syns knappt när man kör)
- [ ] MIL-04 · Säsongsanpassa befintliga fält — struken (Simon 2026-12-23)
- [x] MIL-05 · Gestalta fler kartlagda landmärken — klar (Claude, se commits med MIL-05: vindkraftverken vid Sälsjön och Baksjön, masten vid Granlundsberget)
- [x] GFX-11 · Förankra däcken i marken — klar (Claude, se commit med GFX-11)
- [x] GFX-12 · Förbättra materialens läsbarhet — klar (Claude, se commit med GFX-12)
- [x] KAR-11 · Granska hela belöningsflödet — klar (Claude, se commit med KAR-11)
- [x] KAR-12 · Gör första bilköpet personligt — klar (Claude, se commit med KAR-12)
- [ ] KAR-13 · Visa nästa långsiktiga mål — struken (Simon 2026-12-23: raden bredvid kassan gjorde karriärsidan rörig)
- [x] D2-04 · Handkontrollshjälp, M. — klar (Claude, se commit med D2-04)
- [x] D2-05 · Testbanans vägval, S. — klar (Claude, se commit med D2-05)
- [x] D2-11 · Hjälprutan, S. — klar (Claude, se commit med D2-11)
- [x] D2-16 · Tekniska kurvor, M. — struken av användaren 23 dec 2026, byggs inte
- [x] D2-18 · Dynamisk smuts, L. — klar (Claude, se commit med D2-18)
- [x] D2-21 · Resultatvy, M. — klar (Claude, se commit med D2-21)

### Noterat under omgången, inte påbörjat

Idéer och små fel som dök upp under arbetet. De väntar tills de prioriteras tillsammans.

- Tangenttipsen i menyerna, som ”Enter välj”, visar tangenter även med handkontroll.
- Handkontrollens knappar har Xbox-namn även på en PlayStation-kontroll.
- Nyhetsarkivet går inte att nå från huvudmenyn när allt är läst.
- Notisen om en upplåst klass kunde ha en ”Visa”-knapp.
- Pilen bredvid ett långt bilnamn ligger nära kortet vid 720p.
- Om ett fält är äng eller har balar beror på körriktningen. Att rätta det flyttar balar som bilen kan krocka med.
- Några kartlagda fält saknar form, och några byggnader ritas dubbelt.
- Röd lack ser brun ut i skugga på snö.
- Smuts syns inte på avgassystemets slutdämpare.
- Vid Stor-Jangen ligger en vit vattenremsa i en åker, ungefär 3 896 m in till vänster.
- WebGPU varnar för en ritning utan innehåll på några etapper. Det syns inte i bild.
- De långa sammanslagna etapperna saknar de verkliga åsarna som deras delar har.
- Inga fjäll syns från dagens vinteretapper (se [geo-decision.md](geo-decision.md)). En ny vinteretapp i fjälltrakterna skulle ge det.
