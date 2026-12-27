/** The latest news in the main menu, and the page with all of it. */

import { devNews } from './dev';
import { locale, t } from './i18n';

interface NewsItem {
  /** Publication day, YYYY-MM-DD. */
  date: string;
  /** The heading, short enough for one line in the main menu. */
  svTitle: string;
  enTitle: string;
  sv: string;
  en: string;
}

/** Newest first. */
const NEWS: NewsItem[] = [
  {
    date: '2026-12-27',
    svTitle: 'Halvljus och helljus', enTitle: 'Low and high beam',
    sv: 'Alla bilar kör nu med halvljus och bakljus i alla väder. På natten, och i regn i skymning och gryning, är helljuset tänt från start. Med L växlar du mellan helljus, helljus med extraljusramp om bilen har en, och halvljus. I garaget och hos bilhandlaren tänder du bilens ljus uppe till höger.',
    en: 'Every car now drives with its low beam and tail lights on in all weather. At night, and in rain at dusk and dawn, the high beam is on from the start. L switches between high beam, high beam with the light bar if the car has one, and low beam. In the garage and at the dealer you switch on the car’s lights at the top right.',
  },
  {
    date: '2026-12-27',
    svTitle: 'Fabriksfärger och kulörer att köra ihop', enTitle: 'Factory colours, and more to earn',
    sv: 'Varje gatbil säljs nu i de färger som en sådan bil verkligen fanns i. En av dem ingår när du köper bilen, eller nu om du redan äger den. Fler kulörer låses upp ju längre du kör just den bilen: ovanligare fabriksfärger på nivå 2, 3, 4 och 7, fria kulörer, matt lack och metallic att köpa från nivå 5 och guld gratis på nivå 8. Bred rand säljs från nivå 3, dubbla ränder från nivå 4 och tävlingsbilarnas fälgar från nivå 6. Ljungen säljs nu i rött, men den du redan har förblir gul. Allt du har köpt eller kört ihop har du kvar.',
    en: 'Every road car now comes in the colours such a car really was sold in. One of them is included when you buy the car, or now if you already own it. More open the further you drive that very car: rarer factory colours at levels 2, 3, 4 and 7, free colours, matt and metallic paint to buy from level 5, and gold for free at level 8. The wide stripe is sold from level 3, twin stripes from level 4 and the rally cars\' rims from level 6. The Ljung is now sold in red, but one you already have stays yellow. Everything you have bought or earned is still yours.',
  },
  {
    date: '2026-12-23',
    svTitle: 'Sponsorer', enTitle: 'Sponsors',
    sv: 'Företag betalar nu för att synas på din bil. Dekalerna följer därför inte längre med delarna, utan med dina avtal, och avtalen sänker priset på delar, lack, service och reparationer. Den första sponsorn hör av sig efter din första mästerskapsseger, och fler kan komma när du vinner igen, också på en ny svårighetsgrad. Har du redan avtal kan sponsorn vilja utöka det. Vid 15 segrar väljer du en huvudsponsor som ger hela bilen sin livré och lägger på 15 % på prispengarna. Segrar du redan har räknas. Se Sponsorer i karriären.',
    en: 'Companies now pay to be seen on your car. Decals therefore no longer come with the parts but with your deals, and the deals cut the price of parts, paint, service and repairs. The first sponsor calls after your first championship win, and more may come when you win again, also on a new difficulty. One you have a deal with may want to extend it. At 15 wins you choose a main sponsor that dresses the whole car in its livery and adds 15% to your prize money. Wins you already have count. See Sponsors in the career.',
  },
  {
    date: '2026-12-23',
    svTitle: 'Nya belöningar för körda mil', enTitle: 'New rewards for distance driven',
    sv: 'Varje nivå ger nu din gatbil något som inte går att köpa, från turkosa stänklappar vid 20 km till en jubileumsdekal vid 1 000 km. Det finns två nya nivåer, vid 500 och 1 000 km. Har du redan kört så långt finns allt att montera gratis under Utseende i verkstaden, där du också ser nästa belöning och hur långt det är kvar.',
    en: 'Every level now gives your road car something that cannot be bought, from turquoise mud flaps at 20 km to an anniversary strip at 1,000 km. There are two new levels, at 500 and 1,000 km. If you have already driven that far, it is all there to put on for free under Appearance in the workshop, where you also see the next reward and how far it is.',
  },
  {
    date: '2026-12-23',
    svTitle: 'Klass efter hur bilen är byggd', enTitle: 'Class by how the car is built',
    sv: 'Dina delar avgör nu vilken klass bilen tävlar i, så en vässad klass 1-bil kan ta sig an klass 2. Under Klass och förslag i verkstaden kan du välja en klass att stanna i och se det minsta bytet som tar bilen ner en klass. Bilen låses som den är när du anmäler den till ett mästerskap. Resultat och rekord du redan har står kvar i den klass där du körde dem.',
    en: 'Your parts now decide which class the car competes in, so a tuned class 1 car can take on class 2. Under Class and suggestions in the workshop you can choose a class to stay in and see the smallest change that takes the car down a class. The car is locked as it is when you enter it in a championship. Results and records you already have stay in the class you drove them in.',
  },
  {
    date: '2026-12-22',
    svTitle: 'Ny ekonomi i karriären', enTitle: 'New career economy',
    sv: 'Trimma din 240 eller spara till en Kaze? Du börjar nu med 40 000 kr. Bilarna har blivit dyrare och mästerskapen ger mindre prispengar på pallen. Vinn fem olika mästerskap i din klass för att öppna nästa. I garagets verkstad kan du sälja bilen och se när det är dags för service. Däck, bromsar, koppling och motor servas automatiskt för högst halva prissumman. Reparationer kostar mer i högre klasser. Bryter du mästerskapet lagas bilen fortfarande gratis.',
    en: 'Tune your 240 or save for a Kaze? You now start with SEK 40,000. Cars cost more and championship podiums pay less. Win five different championships in your class to unlock the next one. Visit the garage workshop to sell your car or check when service is due. Tyres, brakes, clutch and engine are serviced automatically for up to half your prize money. Repairs cost more in higher classes. Retire from a championship and your car is still repaired for free.',
  },
  { date: '2026-12-21', svTitle: 'Nya namn på tre bilar', enTitle: 'New names for three cars', sv: 'Henry 2.0 Turbo 4x4 heter nu Henry Mesa 2.0 Turbo 4x4, Henry 2.0 4x4 Rally heter Henry Mesa 2.0 4x4 Rally och Corbeau 1.6 GT heter Corbeau 5 1.6 GTi. Bilarna är desamma, och dina delar och rekord följer med.', en: 'The Henry 2.0 Turbo 4x4 is now the Henry Mesa 2.0 Turbo 4x4, the Henry 2.0 4x4 Rally is the Henry Mesa 2.0 4x4 Rally, and the Corbeau 1.6 GT is the Corbeau 5 1.6 GTi. The cars are the same, and your parts and records come along.' },
  { date: '2026-12-14', svTitle: 'Ny bil: Nami 1.6 Roadster', enTitle: 'New car: Nami 1.6 Roadster', sv: 'En lätt japansk bakhjulsdriven roadster i klass 1 med hardtop och uppfällda strålkastare. Säljs när du vunnit ditt första mästerskap.', en: 'A light Japanese rear-wheel-drive roadster in class 1 with a hardtop and pop-up headlamps. Sold once you have won your first championship.' },
  { date: '2026-12-13', svTitle: 'Kammar till Bayern 3 Sport', enTitle: 'Bayern 3 Sport camshafts', sv: 'Nya tävlingskammar höjer varvtaket till 8 500 och flyttar upp effekten. De ersätter torrsumpen, och de separata gasspjällen säljs inte längre till Bayern. Har du köpt någon av dem får du pengarna tillbaka.', en: 'New racing camshafts raise the rev limit to 8,500 and move the power up. They replace the dry sump, and the individual throttle bodies are no longer sold for the Bayern. If you bought either, you get your money back.' },
  { date: '2026-12-11', svTitle: 'Dubbdäck', enTitle: 'Studded tyres', sv: 'Dubbarna biter i den packade snön och ger mest grepp på vintersträckorna, men glider på asfalt. Vinterdäcken heter nu friktionsdäck. Ibland blir det töväder på vintersträckorna, och i slasket är friktionsdäcken bäst. Medaljtiderna på vintersträckorna är skärpta därefter.', en: 'The studs bite into packed snow and give the most grip on the winter stages, but slide on tarmac. The winter tyres are now called friction tyres. Winter stages sometimes thaw, and in the slush the friction tyres are best. The medal times on the winter stages are tighter to match.' },
  { date: '2026-12-10', svTitle: 'Topplistor på varje etapp', enTitle: 'Stage leaderboards', sv: 'Under Enstaka lopp ser du hur du ligger till och kan köra mot spökbilen från den som är snabbast eller närmast före dig. Dina rekord från mästerskap räknas också.', en: 'Under Single stage you see where you stand and can race the ghost of the fastest driver or the one just ahead of you. Your records from championships count too.' },
  { date: '2026-12-08', svTitle: 'Ny bil: Bayern 3 Sport', enTitle: 'New car: Bayern 3 Sport', sv: 'En bakhjulsdriven gatbil utan turbo som ersätter Henry 1800 RS i klass 2. Har du köpt Henryn står Bayern i garaget med dina delar.', en: 'A rear-wheel-drive road car without a turbo that replaces the Henry 1800 RS in class 2. If you bought the Henry, the Bayern stands in your garage with your parts.' },
  { date: '2026-12-08', svTitle: 'Ny bil: Kaze 1.8 R', enTitle: 'New car: Kaze 1.8 R', sv: 'En varvglad japansk gatbil med två kamprofiler som ersätter Ljung 2000 16V i klass 2. Har du köpt Ljungen står Kazen i garaget med dina delar.', en: 'A rev-happy Japanese road car with two cam profiles that replaces the Ljung 2000 16V in class 2. If you bought the Ljung, the Kaze stands in your garage with your parts.' },
  { date: '2026-12-07', svTitle: 'Ny bil: Arashi III 2.0 Turbo', enTitle: 'New car: Arashi III 2.0 Turbo', sv: 'På samma nivå som Sora 2.0 Turbo.', en: 'At the same level as the Sora 2.0 Turbo.' },
  { date: '2026-12-07', svTitle: 'Kör igen i partyrummet', enTitle: 'Race again in a party', sv: 'Ett partyrum går tillbaka till sin lobby efter slutställningen, så ni kan köra igen.', en: 'A party room goes back to its lobby after the final standings, so you can race again.' },
  { date: '2026-12-07', svTitle: 'Fem sekunder efter R', enTitle: 'Five seconds after R', sv: 'När du tar dig tillbaka till vägen med R står bilen still i 5 s innan du kan köra.', en: 'When you get back on the road with R, the car is held for 5 s before you can drive.' },
  { date: '2026-12-06', svTitle: 'Verkliga höjder', enTitle: 'Real heights', sv: 'Alla etapper har höjder från Lantmäteriets laserskanning.', en: 'Every stage has heights from Lantmäteriet’s laser scan.' },
];

const DAY = 24 * 3600 * 1000;
const KEY = 'rally.lastvisit';

/** News published since the last visit, or less than three days ago. */
export const visibleNews = <N extends { date: string }>(news: N[], lastVisit: number, now: number) =>
  news.filter((n) => {
    const at = Date.parse(n.date);
    return at > lastVisit || now - at < 3 * DAY;
  });

const READ_KEY = 'rally.news.read';
const idOf = (n: NewsItem) => `${n.date} ${n.svTitle}`;

let unread: NewsItem[] | null = null;

/** The news to show in the main menu. The last visit is read and moved to now once per page load. */
function unreadNews(): NewsItem[] {
  if (unread) return unread;
  if (devNews) return (unread = NEWS.slice(0, devNews));
  const now = Date.now();
  let last = now;
  let read: unknown = [];
  try {
    last = Number(localStorage.getItem(KEY) ?? now);
    localStorage.setItem(KEY, String(now));
    read = JSON.parse(localStorage.getItem(READ_KEY) ?? '[]');
  } catch {
    // Private mode: only the last three days.
  }
  return (unread = visibleNews(NEWS, last, now).filter((n) => !(Array.isArray(read) && read.includes(idOf(n)))));
}

function markRead(news: NewsItem[]) {
  unread = unreadNews().filter((n) => !news.includes(n));
  if (devNews) return;
  try {
    // What is not in the list of news any more needs no mark.
    const read: unknown = JSON.parse(localStorage.getItem(READ_KEY) ?? '[]');
    const ids = new Set([...(Array.isArray(read) ? read : []), ...news.map(idOf)]);
    localStorage.setItem(READ_KEY, JSON.stringify(NEWS.map(idOf).filter((id) => ids.has(id))));
  } catch {
    // Private mode: read until the page is loaded again.
  }
}

const itemHtml = (n: NewsItem, label = '') =>
  `<small>${label}${new Date(n.date).toLocaleDateString(locale, { day: 'numeric', month: 'short' })}</small><h2>${t(n.svTitle, n.enTitle)}</h2><p>${t(n.sv, n.en)}</p>`;
const storyHtml = () => itemHtml(unreadNews()[0]!, `${t('Nyhet', 'News')} · `);
const doneLabel = () => (unreadNews().length > 1 ? t('Markera alla som lästa', 'Mark all as read') : t('Ok, då vet jag', 'Got it'));

/**
 * The card with the latest unread news in the main menu: its text (MenuOptions.left) and its choices, or null without news.
 * Läs mer unfolds it, and it then goes on to the next one or away; `home` is the choice highlighted once it has gone.
 */
export function newsCard<H extends string>(home: H) {
  if (!unreadNews().length) return null;
  let busy = false;
  const motion = (ms: number) => ({ duration: matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : ms, easing: 'ease-in-out', fill: 'forwards' as const });
  const parts = () => {
    const card = document.querySelector<HTMLElement>('#menu > .news')!;
    const [more, next, done, all] = card.querySelectorAll<HTMLButtonElement>(':scope > button');
    return { card, story: card.querySelector<HTMLElement>('.story')!, more: more!, next: next!, done: done!, all: all! };
  };
  /** Changes the card at once, but lets its text unfold from as much room as leaves the card as high as it was. */
  const unfold = (change: () => void) => {
    const { card, story } = parts();
    const before = card.offsetHeight;
    story.getAnimations().forEach((a) => a.cancel());
    change();
    const to = story.offsetHeight;
    const from = Math.max(0, to - (card.offsetHeight - before));
    const grow = story.animate({ height: [`${from}px`, `${to}px`] }, motion(220));
    grow.onfinish = () => {
      grow.cancel();
      busy = false;
    };
  };
  const buttons = () => {
    const { card, more, next, done, all } = parts();
    card.classList.add('open');
    more.hidden = true;
    next.hidden = unreadNews().length < 2;
    done.hidden = all.hidden = false;
    done.querySelector('span')!.textContent = doneLabel();
  };
  type Choice = H | 'newsMore' | 'newsNext' | 'newsDone' | 'news';
  const act = (f: (select: (v: Choice) => void) => void) => (select: (v: Choice) => void) => {
    if (busy) return;
    busy = true;
    f(select);
  };
  const choice = <V extends Choice>(value: V, label: string, hidden: boolean, run?: (select: (v: Choice) => void) => void) => ({ value, label, hidden, minor: true, left: true, act: run && act(run) });
  return {
    html: `<div class="story" aria-live="polite">${storyHtml()}</div>`,
    items: [
      choice('newsMore', t('Läs mer', 'Read more'), false, (select) => {
        unfold(buttons);
        select(unreadNews().length > 1 ? 'newsNext' : 'newsDone');
      }),
      choice('newsNext', t('Visa nästa nyhet', 'Show the next one'), true, (select) => {
        const { card, story, next } = parts();
        markRead([unreadNews()[0]!]);
        story.animate({ height: [`${story.offsetHeight}px`, '0px'] }, motion(180)).onfinish = () => {
          if (!card.isConnected) return;
          unfold(() => {
            story.innerHTML = storyHtml();
            buttons();
          });
          if (next.hidden && next.classList.contains('selected')) select('newsDone');
        };
      }),
      choice('newsDone', doneLabel(), true, (select) => {
        const { card } = parts();
        markRead(unreadNews());
        card.inert = true;
        select(home);
        card.animate({ opacity: [1, 0], transform: ['none', 'translateX(-40px)'] }, motion(220)).onfinish = () => (card.hidden = true);
      }),
      choice('news', t('Visa alla nyheter', 'Show all news'), true),
    ],
  };
}

/** All the news, newest first, for a page of its own. */
export const allNewsHtml = () => `<div class="news">${NEWS.map((n) => `<article>${itemHtml(n)}</article>`).join('')}</div>`;
