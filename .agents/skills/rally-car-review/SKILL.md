---
name: rally-car-review
description: Granska eller förbättra 3D-bilar i rally-sim genom att jämföra Blender-modell och spelvy med referensfoton. Använd för hela bilar, enskilda karossdelar, optik, hjul, skarvar och reflexer, inklusive jämförbara närbilder och kontroll av millimeterexporten. Avser modellarbete, inte fysik eller generell rendering.
---

# Referensbaserat modellarbete i rally-sim

Läs instruktioner och kör skripten från `.agents/skills/rally-car-review/` i den aktuella arbetskopian. Vid nybygge eller ombyggnad från en högupplöst källa leder `car-cast` bygget och denna skill styr granskningen. Vid en ny bil används den första spelbara exporten som baslinje, märkt **Första spelversion**.

## Välj uppdrag

- Vid ”kolla läget”, ”jämför” eller ”vad bör vi fixa” granskar du utan modelländringar. Rangordna fynd efter synlighet i körvy, avvikelse från rätt referens och teknisk betydelse. Visa vad som redan stämmer.
- Vid ”fixa”, ”förbättra” eller en konkret korrigering i en pågående redigering genomför du arbetet. Respektera tidigare godkända detaljer och undantag. Om en fråga bara gäller varför något ser ut på ett visst sätt, undersök och svara först.
- En del i taget. Vid en lista, behåll en gemensam ursprungsversion och spara även mellanresultat. Vid en ny finjustering blir det senaste godkända resultatet den nya baslinjen.
- Återanvänd rätt separat worktree för pågående arbete. För en ny bil, kontrollera git-status och skapa normalt en egen worktree från aktuell avsedd bas. Skydda andras ändringar. Begränsa diffen till rätt variant och dess källor och export. Lämna gemensam rendering, fysik, dekor och andra bilar orörda om användaren inte anger annat. Publicera bara på uttrycklig begäran.
- När samma kosmetiska ändring gäller flera bilar, prova först på en representativ bil. Gå vidare först när förbättringen syns i vanliga granskningsbilder. Bedöm sedan varje bil för sig.

## Före- och efterbilder vid varje ändring

Visa alltid före- och efterbilder från spelet i leveransen, även vid små korrigeringar och om användaren inte uttryckligen ber om bilder. Spara baslinjen innan du ändrar något. Lås kamera, synfält, ljus, dekor, hjul, skick, upplösning och beskärning. Märk bilderna **Före** och **Efter** och ange vilken version som är baslinje. Visa minst ett relevant par direkt i svaret och länka resterande bildpar per del om de är många. Vid helhetsarbete behövs också samma helbilsvyer från början och slutet.

Vid flera bilar, börja med en översikt med ett bildpar per modell eller variant. Välj den vinkel och beskärning där just den bilens viktigaste ändring syns tydligast. Skriv kort vad man ska titta på. Om en teknisk korrigering knappt syns, visa mätvärdet före och efter. Lägg övriga vinklar, referenser och mellanversioner bakom länkar per bil.

Saknas en förebild, återskapa den från rätt sparad version i en separat katalog utan att skriva över lokalt arbete. Ett referensfoto är aldrig en förebild från spelet. Om en jämförelse inte går att återskapa, redovisa exakt vad som saknas. Vid ren granskning utan ändringar visas nuläget och referensen.

## Autonom helhetsgranskning

1. Inventera bilen i spelet från båda sidor, framifrån, bakifrån, snett ovanifrån och i följekameran. Matcha mot foton av rätt variant och spara gemensam baslinje.
2. Prioritera avvikelser som påverkar silhuett, proportioner, passform och reflexer i normal spelstorlek. Anteckna vilka delar som redan stämmer.
3. Arbeta med en del i taget. Spara senaste verifierade läge och ändra en tydlig sak åt gången.
4. Exportera och ta matchande spelbilder. Jämför varje del kritiskt med både förebilden och fotografierna i närbild, motvinkel och helbild.
5. Undersök nya glipor, skuggor, genomstick och försämrade reflexer. Justera och ta om bilderna eller återgå till bästa verifierade versionen.
6. Granska hela bilen igen efter sista delen. Kontrollera även angränsande paneler, dekor, belysning och rörelse där det påverkar resultatet.
7. Fortsätt tills återstående förbättringar är marginella i spelstorlek eller ett konkret hinder återstår. Redovisa bildpar, tester, osäkerheter och kvarvarande avvikelser. Autonomt arbete innebär ingen generell tillåtelse att pusha.

## Identifiera och dokumentera

1. Slå upp exakt visningsnamn i src/physics/params.ts och följ kopplingen till modell, eventuell separat fälg och Blender-mapp. Skilj t.ex. Corbeau GT från Rally. Kontrollera vilken bil, vilka tillval och vilken worktree som faktiskt visas i webbläsaren.
2. Börja med användarens utpekade foton. Leta sedan i projektets referenser och de lokala källor som användaren angett i sina instruktioner efter rätt bil, årsmodell och utrustning. Fråga efter platsen bara om den är okänd. Läs byggskriptet och leta efter högupplöst källa. Bekräfta varianten visuellt. Använd högupplöst geometri som mätstöd. Den kan själv ha fel. Redovisa saknade bilder eller tvetydiga varianter.
3. Starta projektets spelserver från rätt worktree på en egen ledig port. Läs aktuell kamerakod. I crash.html?webgl&car=<URL-kodat exakt namn>&cam=x,y,z,fov är t.ex. 0,0.94,6,23 en startpunkt framifrån och 3.45,1.43,5.25,21 snett framifrån. Anpassa vinkeln innan du låser kameran. Använd WebGL för snabb felsökning av geometrin. Ta jämförbara före- och efterbilder för slutbedömning av lack, reflexer, glas, krom och belysning i WebGPU utan `webgl` i adressen. Kontrollera vilken renderare som faktiskt används och ange om WebGPU inte kunde verifieras. Spara baslinjens export och riktiga spelbilder utanför repot innan du ändrar något.
4. Spara vyernas URL, bildstorlek, ljus, bilens skick och beskärningsrektanglar. Använd samma inställningar före och efter, gärna 2048 × 1280 för närbilder. Kontrollera att bilen är färdigladdad. Vid helbil, ta front, bak, båda profiler, alla fyra hörn, ovanifrån och normal körvy när tillgänglig. Vid del, välj fotots vinkel, en avslöjande motvinkel och motsatt sida för par. Kontrollera lampor släckta och tända när möjligt. Separera körvy från studiovy.
5. Kör medföljande Python-skript på kopian av exporten. Kör samma kontroll på separat fälg om den finns. Spara resultatet per del även när det är noll.

## Lägg fotots konturer över spelbilden

Använd konturöverlägg när form, proportioner eller anslutningar är avgörande och det finns ett tydligt foto från en vinkel som går att återskapa.

1. Rita på fotot först. Följ synliga ytterkanter och skarvar, skilj dem från dekor, skuggor och reflexer. Ge varje del egen färg, markera osäkra sträckor eller lämna dem öppna. Spara fotots utsnitt och kurvor i bildkoordinater.
2. Matcha kamerahöjd, riktning, avstånd och synfält. Välj minst två tydliga, väl separerade fästpunkter utanför de kanter som bedöms. Vid kontroll av baklyktornas ytterkanter kan de nedre innerhörnen fungera. Markera punkterna och kontrollera inpassningen mot ytterligare detaljer. Fästpunkterna själva säger inget om träffsäkerheten. Kontrollera också hur mycket som syns av något på ett annat djup, exempelvis en ytterbackspegel bakom en bakskärm. Variera kameraavståndet och kompensera med synfältet så att fästpunkternas avstånd i bilden förblir lika. Testa kamerahöjden separat.
3. Flytta, rotera och skala alla linjer likformigt tillsammans. Undvik lokal töjning och separata passningar som döljer fel mellan delar. Om perspektivet skiljer sig, justera kameran. Extrapolera aldrig en lokal passning över hela bilen.
4. Läs av avstånd och riktning vid hörn, mittpunkter och längs kurvor. Ange bildstorlek och uppskattad osäkerhet. Prova ett annat rimligt kameraavstånd eller andra fästpunkter. Skilj stabila avvikelser från perspektivkänsliga och verifiera i 3D innan du anger millimeter eller ändrar geometri.
5. Visa fotot och spelbilden med samma linjer och färgförklaring. Vid ändring, lås kameran och återanvänd exakt samma överlägg före och efter. Vid många linjer, gör det möjligt att släcka en del i taget och visa originalen.

## Arbeta från observation till verifiering

- Jämför först silhuett, hjulcentrum, linjer och fästpunkter. Ta hänsyn till perspektiv och brännvidd. Mät i modellens koordinater före slutsatser om lutning eller bredd. Mät en profil på flera stationer genom hörnet, glipor vid flera höjder och lampglasens över- och underkant i djupled. Skilj höjdskillnad mellan lyktor från glasets egen lutning. Överför inte en tidigare bils mått till nästa.
- Skilj en genomgående glipa från skugga, ytreflex, avsiktligt veck och en del som sticker igenom. Prova &leak=lined om det stöds, i flera vinklar. Kontrollera korsande trianglar och normaler lokalt i Blender, jämför med baslinjen och skilj avsiktligt monteringsdjup från synlig genomträngning.
- Läs blender/<modell>/cast_body.py eller motsvarande. Följ delivered(), parts/, senare materialbyten, lokala origo och eventuell omcentrering. Redigera den beständiga källan. Bevara materialroller, skarpa kanter, shade, lip och bridged enligt repots faktiska betydelser. Ändra inte testmetadata för att dölja fel. Bevara avsiktlig asymmetri, öppningar, lampinfästningar och passform mot hjul. Spegla även normaler och kontrollera lindningsordning.
- Forma sammanhängande kurvor där plåten ska vara jämn. Följ angränsande ytor genom hela skarven. Behåll bra originaldetaljer. Vid kollaps, jämför Blender-trianglarnas yta med lokala positioner avrundade enligt exportören. Flytta, sammanfoga eller triangulera om efter behov. Undvik att bara dela smala trianglar.
- Bygg om enligt modellens instruktioner. Exportera med projektets blender/export.py -- ao när det stöds. Ändra aldrig genererade data för hand. Kör skriptet nedan på den nya exporten. Kontrollera även vända ytor, överlapp, oönskade materialbyten, nya glipor, triangelbudget och att opåverkade delar förblir intakta. Kontrollera git diff och nya filer. Kör relevanta projekttester och typkontroll. Beskriv ofullständiga eller misslyckade kontroller, även om andra tester går igenom.
- Hämta nya spelbilder efter varje meningsfull iteration. Öppna dem själv bredvid före-bilder och foto. Om en vinkel blir bättre men en annan sämre, justera eller återgå till bästa verifierade versionen utan att skriva över användarens arbete. Sluta när referensen håller från relevanta vinklar, tekniska regressioner är lösta och resultatet fortfarande syns som avsett i spelstorlek, eller ange konkret kvarstående hinder.

## Sammanhängande karossytor

Läs av tvärsnitt före, vid och efter panelskarven. Bygg en gemensam referensyta för exempelvis framskärm, dörr och bakskärm. Styr längslinjer och tvärprofiler med splines och tona ut förskjutningen mot låsta kanter. Härled normalerna från samma yta där lackreflexen ska löpa obruten. Behåll riktiga springor, avsiktliga veck och invikta kanter. Kontrollera med släpljus från båda håll.

## Motorhuvar och luftintag

Kontrollera alltid snett uppifrån samt i låg frontvy. Bestäm först huvens grundvälvning och lås anslutningarna till skärmar, vindruta och lyktor. Forma sedan intagets välvning, fot, överhäng, mynning och eventuella stag separat. Följ fotografiets antal öppningar, ribbor, nät och infästningar. På Sora 2.0 Turbo avslöjade den högre vinkeln två nätöppningar per sidogaller med en lackerad ribba emellan. Kontrollera att insatserna följer plåten utan att sväva eller skära igenom den.

## Parametriska smådetaljer

Mät i delens lokala plan och bygg från tvärsnitt längs en styrkurva. Anpassa djup och radier till underlaget. Separera grepp, ficka och lås på handtag, skal, fot, packning och glas på speglar samt lins och sarg på sidoblinkers. Följ rutans välvning med torkararm, led och blad. Kontrollera båda sidor och bevara avsiktlig asymmetri. Se `blender/soraTurbo/finishing.py` och `polish.py` för exempel.

## Bevara lyckad originalgeometri

Bedöm silhuett, volym och infästningar mot flera foton innan en del ersätts. Lås godkända konturer och bearbeta bara den sida eller reflex som avviker. På Soras spoiler var den ursprungliga silhuetten mer referenstrogen. Insidan av stagen kunde jämnas ut separat. Förkasta en tekniskt renare version om den försämrar likheten med referensen.

## Skärmbreddningar med platå

Använd när referensbilen har en tydlig avsats över hjulhuset eller användaren efterfrågar den. Studera gärna `blender/soraRally/wings.py` om filen finns. Återanvänd konstruktionsprincipen och härled måtten från den aktuella bilen.

1. **Läs formen i flera vinklar.** Följ den inre brytlinjen, platåns lutning och den yttre kanten på fotografier framifrån, snett ovanifrån och från sidan. Mät tvärsnitt före, över och efter hjulcentrum. Skilj platåns bredd från hur långt hjulhusets ytterkant sticker ut. På Volpe ska dörren och skärmens övre del följa samma jämna referensyta. Låt breddningen börja under den.
2. **Lås passformen.** Spara kantpunkter vid dörr, huv, lykta, stötfångare, hjulhus och sidokjol där anslutningarna redan stämmer. Bevara infästningar för sidoblinkers och luftslitsar. Kontrollera frigång mot däcket även vid styrutslag.
3. **Bygg platån med splines.** Lägg två längsgående kubiska splines genom tvärsnittens inre och yttre brytpunkter. Styr bredd och höjd separat. Låt linjerna närma sig varandra där breddningen tonar ut. Bygg sammanhängande tvärsektioner från grundytan över den relativt plana platån till skärmsidan och hjulhuset. Ge ytterkanten en liten, kontrollerad radie så att den fångar ljus. Om det gamla triangelnätet motverkar formen, bygg om ytan innanför de sparade kanterna och låt trianguleringen följa brytlinjerna.
4. **Kontrollera reflexer och dekor.** Beräkna ytnormaler från splinernas tangenter och tvärprofilen. Bevara brytningen i lackreflexen och håll hjulhusets invikta kant utanför utjämningen. Granska båda sidor efter utdragna bokstäver, färg från motsatt sida och detaljer som hamnat bakom plåten. Avgränsa eventuella projektionsjusteringar till den aktuella bilens skärm.
5. **Verifiera i spelet.** Jämför samma utsnitt före och efter rakt framifrån, snett framifrån, snett ovanifrån och i profil. Granska båda sidorna, särskilt avsluten vid lyktan och dörren. Kontrollera skarvarna i läckagevyn och granska silhuetten även i helbild. Redovisa platåns bredd och höjdskillnad över hjulcentrum i millimeter samt kvarvarande avvikelser.

## När cast_check rapporterar inåtvända trianglar

`blender/cast_check.py` jämför triangelns geometriska normal med normalen på närmaste referensyta vid triangelns centrum. Vid tunna kanter, infästningar och ombyggda profiler kan sökningen träffa motsatt sida. Använd följande kontroll innan du ändrar lindningsordningen.

1. Kör `scripts/check_orientation.py` för den berörda delen. Jämför samma revision av Blender-modellen och exporten. För `--reference` behövs den fullständiga cast-filen med samlingarna Reference och Export samt attributen lip och bridged. Utelämna flaggan för spelets .blend. Anpassa sökvägar, delnamn och Blender-kommando.

   ```sh
   script="$PWD/.agents/skills/rally-car-review/scripts/check_orientation.py"
   python3 "$script" --part wing --export src/render/models/henryTurbo4x4.ts
   blender -b /sökväg/full.blend --python-exit-code 1 -P "$script" -- --part wing --export src/render/models/henryTurbo4x4.ts --reference --limit 12
   ```

2. Läs varje kantansluten komponent separat. Leta efter trianglar utan yta, dubbletter, öppna kanter, kanter med fler än två ytor och grannar som går åt samma håll längs en gemensam kant. Kontrollera avsiktligt öppna skal, glas och invändiga detaljer lokalt. För ett slutet skal utan korsningar tyder positiv signerad volym på utåtriktning och negativ på inåtriktning. Beakta hålrum. Använd aldrig hela delens nettovolym för att frikänna alla komponenter.
3. Blender kontrollerar även korsningar inom varje komponent mellan trianglar utan gemensamma hörn. Undersök kontakter mellan olika komponenter och delar separat. Python utan Blender kontrollerar endast exporten och saknar korsningstest. Exportkontrollen sammanför identiska millimeterpositioner inom delen för att hantera materialgränser. Det kan också sammanföra skilda ytor efter avrundning. Jämför därför med Blender. Ett avvikande lagrat `nor` kan bero på utjämning. Skilj det från triangelns geometriska riktning.
4. Läs exemplen från `--reference` i bilkoordinater (x vänster, y upp, z framåt) i mm. Inspektera både triangel och träffad referenspolygon. Kontrollera från båda sidor i spelvyn. Redovisa konstaterat fel, referensavvikelse eller osäkerhet och ange vilka kontroller som saknas. Skriptets lyckade körning betyder att rapporten skapats. Behåll ursprunglig varning och testmetadata.

Exempel från Henry Mesa vid a7fdbc8. Alla 66 flaggade trianglar låg på undersidan. Vingen och tre fästen var var för sig slutna, konsekvent lindade och hade positiv volym i båda formaten. Därför behölls lindningen. Kontrollera varje ny modell på nytt.

## Äldre lyktor och räfflat glas

- Identifiera årsmodell och lyktvariant på foton. Läs av indelning, räfflornas riktning och täthet, toning, packningar och eventuell torkare. Bekräfta om blinkerns färg kommer från glaset eller glödlampan.
- Passa reflektorskålar, glödlampor och sarg efter glasets lokala plan och välvning. Kontrollera djupet vid alla kanter, även runt hörn. Separera glas och reflektor. Bevara ljusfältens mellanväggar och individuella färger bakom baklyktans gemensamma glas. Studera `tail_optics`, `indicator_reflector` och `twin_reflectors` i Mesas byggskript när de finns.
- Följ materialrollerna genom export och rendering. Kontrollera att t.ex. krom, glödande fält, bromsljus och backljus fortfarande har rätt funktion och sida. Håll bilspecifika effekter avgränsade. Kontrollera att räfflorna syns nära och inte flimrar på avstånd.
- Jämför släckt och tänt i samma kamera, även broms och backljus där det går. Prova sned vinkel och köravstånd. Leta efter bländande reflexer, fyrkantiga kromfläckar, fält som flyter ihop, genomstick och torkare som skär genom glaset. Ange vilka lägen som faktiskt provats.

### Blinkers som följer stötfångarens hörn

Använd Sora 2.0 Turbo som exempel för välvda, räfflade blinkers. Se `rebuild_indicators` i `blender/soraTurbo/front_bumper.py` och `turboIndicator` samt `lensCover` i `src/render/carMesh.ts`. Anpassa mått, färg och räfflor efter den aktuella bilens foton.

1. Läs av öppningen framifrån och snett från sidan. Följ överkantens skugga, innerkantens lutning och hur långt glaset går runt hörnet. Kontrollera avståndet till luftintaget under blinkern.
2. Bygg linsen i tvärsnitt längs en spline som följer stötfångaren. Ge glaset en svag välvning, fasa kanterna och låt dem gå tillbaka mot en smal, försänkt svart packning. Behåll vänster och höger som separata delar.
3. Lägg glasreflex och räfflor enbart på linsmaterialet. Mät längs hörnets böj så att räfflorna håller jämn delning. Kombinera tydliga huvudräfflor med svagare tvärräfflor när fotot visar det. Tona ned finmönstret med `fwidth` på avstånd.
4. På Sora simuleras reflektorn med ett mjukt ljusare parti bakom det bärnstensfärgade glaset. Dämpa kanterna och behåll skuggan under stötfångaren. Om en släckt blinkers ser tänd ut, sänk grundfärgens ljusstyrka och reflektorns kontrast.
5. Ta före- och efterbilder i spelet med samma kamera och ljus. Kontrollera båda hörnen snett framifrån och symmetrin rakt framifrån. Granska packningen i närbild och kontrollera att räfflorna smälter ihop utan flimmer på köravstånd.

## Jämn plåt, lister och vingar med splines

- Lås fungerande anslutningar, profilernas ändpunkter och avsiktliga veck. Mät flera tvärsnitt genom tröskel, dörrunderkant, stötfångarhörn, baklucka eller vinge. Avgör om vågen kommer från formen, trianguleringen eller interpolerade normaler.
- Använd kubiska splines för jämna längslinjer och tvärprofiler där de hjälper. Styr höjd, djup och radie separat. Använd klämda ändar för öppna linjer och periodiska kurvor för slutna profiler. Kontrollera mellanliggande mått eftersom en B-spline kan gå vid sidan av styrpunkterna. För en symmetrisk vinge ska tangenten över mittplanet fortsätta utan knäck.
- Låt lister följa den avsedda panelen med jämnt avstånd och egna avslut vid dörrspringorna. Kontrollera att en ny list eller skarv inte ger dubbelkontur över befintlig geometri. Kontrollera reflexens rörelse i flera vinklar, särskilt vid övergången till sparade kanter. Undvik att jämna över en skarp vikning eller dölja en felaktig silhuett med normaler.

## Detaljkontroll mot fotografier

Vid helbilsgranskning, följ bilen runt och notera vad som stämmer, saknas eller är osäkert. Vid ett avgränsat uppdrag, använd relevanta delar av listan. Stäm av mot rätt utrustning även när den högupplösta modellen saknar en detalj.

- Fram — luftintag, öppningsdjup, lameller, avdelare, blinkers, strålkastartorkare och vindrutetorkarnas armar, leder och vilolägen.
- Sidor och tak — sidoblinkers, dörrgrepp, låscylindrar, tankluckans sida, lister, veck och C-stolparnas avslut.
- Bak — ljusfält, lucklås, små infästningar och avdelare på stötfångaren, avgasrörets kant, insida och frigång i urtaget.

Skilj en pålagd kontur från en verklig fördjupning eller öppning. Kontrollera avsiktlig asymmetri mot fotot och jämför symmetrin utanför undantaget. Lägg bara till detaljer som stöds av referenser och uppdraget.

## Kritisk slutgranskning

Behåll en kosmetisk ändring bara om förbättringen syns i de vanliga granskningsbilderna för uppdraget. Färre varningar eller en skillnad som kräver extrem förstoring räcker inte. Återställ i så fall det egna försöket. Verifiera tekniska korrigeringar och uttryckligen efterfrågade detaljer mot det konkreta kravet.

Kontrollera passformen med och utan berörda tillval på rätt variant. Titta exempelvis efter kollisioner mellan antenn och ljusramp på taket eller mellan avgasrör och stötfångare. Kontrollera rörliga delar även i ytterlägena.

Efter en serie ändringar, bygg om från den beständiga källan och granska hela slutversionen på nytt mot fotona, gemensamt utgångsläge och relevanta mellanresultat. Kontrollera varje ny detalj i närbild, motvinkel och spelstorlek. Granska särskilt proportioner, nya skuggor, dubbelkonturer, reflexer och hur delarna möts. Ange när en äldre förebild visar fler ändringar än den aktuella.

Vid ändringsuppdrag, rätta tydliga försämringar inom uppdraget en i taget och verifiera omtaget med nya bilder och kontroller. Vid granskning, lämna förslag. Jämför kontrollernas delnamn, feltyp och mätvärden före och efter. Oförändrat antal varningar kan dölja nya fel. Redovisa kvarstående brister i prioritetsordning och skilj bekräftade modellfel från avvikelser mot källan.

## Slutgranskning av den exporterade modellen

Kontrollera både Blender-geometrin och de faktiska spelkoordinaterna efter millimeteravrundning. Jämför degenererade trianglar och dubbletter per del, även för separat exporterade fälgar. Spåra fel till källan och åtgärda orsaken utan att dölja den i testerna. Kontrollera skarvar i vanlig spelvy och läckagevy, även med dubbelsidiga ytor. Skilj öppningar från reflexer och felvända ytor. Exportera på nytt från sparad källa med samma inställningar i en separat katalog och jämför filerna byte för byte. Utred skillnader och ange exakt vad som verifierats.

## Exportkontroll och leverans

Kör från den aktuella arbetskopians rot.

```sh
python3 .agents/skills/rally-car-review/scripts/check_mesh.py /sökväg/före.ts src/render/models/modell.ts
```

Skriptet läser projektets Base64-kodade pos/index i millimeter, utan att köra TypeScript. Det räknar trianglar utan yta och exakt sammanfallande trianglar inom varje del oavsett lindning. Det avgör inte om en yta är rättvänd eller om olika delar korsar varandra. Vid formatändring läs exportören och anpassa kontrollen.

Visa ett kort resultat per detalj, jämförbara bildpar i närbild och vid många bilder ett lokalt galleri med märkta referenser. Ange mätvärden före och efter, kvarstående brister, tester och vilka delar som är oförändrade. Skilj ett visuellt resultat från en teknisk korrigering som knappt syns. Rapportera endast bilder och tester du faktiskt verifierat.

## Nya bilder till menyerna

Efter en signifikant förändring av en bils utseende (ny eller omgjord del, ny lykta, grill, huv, ruta eller fälg som syns i helbild), ta nya menybilder när modellen är färdiggranskad, i samma leverans. En teknisk korrigering som knappt syns behöver inga.

1. **Klasser-vyn** har en bild per bil (`src/assets/car-*.webp`). Kör `npm run photos` och öppna adressen den skriver ut med `?cars&only=<exakt visningsnamn>`. Ta alla varianter som delar den ändrade delen, t.ex. både Kvarn 240 GL och Turbo.
2. **Klassväljaren** har en bild per klass (`src/assets/class-*.webp`). Kontrollera i `CLASSES` i `tools/stagePhotos.html` om bilen är med. Ta i så fall om bilden med `?classes`. Det tar alla fyra klasserna, så behåll bara den berörda klassens filer.
3. Varje bild sparas i två storlekar, den vanliga och `-4k`. Kontrollera att båda är nya, granska dem mot de gamla och visa före och efter.
