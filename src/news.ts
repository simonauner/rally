/** The news panel to the left of the main menu. */

import { sponsorDeals } from './dev';
import { locale, t } from './i18n';

interface NewsItem {
  /** Publication day, YYYY-MM-DD. */
  date: string;
  sv: string;
  en: string;
}

/** Newest first. */
const NEWS: NewsItem[] = [
  // Goes out with the deals: give it that day's date then.
  ...(sponsorDeals
    ? [
        {
          date: '2026-12-22',
          sv: 'Sponsorer: företag betalar nu för att synas på din bil. Dekalerna följer därför inte längre med delarna, utan med dina avtal, och avtalen sänker priset på delar, lack, service och reparationer. Den första sponsorn hör av sig efter din första mästerskapsseger, och fler kan komma när du vinner igen, också på en ny svårighetsgrad. Har du redan avtal kan sponsorn vilja utöka det. Vid 15 segrar väljer du en huvudsponsor som ger hela bilen sin livré och lägger på 15 % på prispengarna. Segrar du redan har räknas. Se Sponsorer i karriären.',
          en: 'Sponsors: companies now pay to be seen on your car. Decals therefore no longer come with the parts but with your deals, and the deals cut the price of parts, paint, service and repairs. The first sponsor calls after your first championship win, and more may come when you win again, also on a new difficulty. One you have a deal with may want to extend it. At 15 wins you choose a main sponsor that dresses the whole car in its livery and adds 15% to your prize money. Wins you already have count. See Sponsors in the career.',
        },
      ]
    : []),
  {
    date: '2026-12-22',
    sv: 'Trimma din 240 eller spara till en Kaze? Du börjar nu med 40 000 kr. Bilarna har blivit dyrare och mästerskapen ger mindre prispengar på pallen. Vinn fem olika mästerskap i din klass för att öppna nästa. I garagets verkstad kan du sälja bilen och se när det är dags för service. Däck, bromsar, koppling och motor servas automatiskt för högst halva prissumman. Reparationer kostar mer i högre klasser. Bryter du mästerskapet lagas bilen fortfarande gratis.',
    en: 'Tune your 240 or save for a Kaze? You now start with SEK 40,000. Cars cost more and championship podiums pay less. Win five different championships in your class to unlock the next one. Visit the garage workshop to sell your car or check when service is due. Tyres, brakes, clutch and engine are serviced automatically for up to half your prize money. Repairs cost more in higher classes. Retire from a championship and your car is still repaired for free.',
  },
  { date: '2026-12-21', sv: 'Nya namn på tre bilar: Henry 2.0 Turbo 4x4 heter nu Henry Mesa 2.0 Turbo 4x4, Henry 2.0 4x4 Rally heter Henry Mesa 2.0 4x4 Rally och Corbeau 1.6 GT heter Corbeau 5 1.6 GTi. Bilarna är desamma, och dina delar och rekord följer med.', en: 'New names for three cars: the Henry 2.0 Turbo 4x4 is now the Henry Mesa 2.0 Turbo 4x4, the Henry 2.0 4x4 Rally is the Henry Mesa 2.0 4x4 Rally, and the Corbeau 1.6 GT is the Corbeau 5 1.6 GTi. The cars are the same, and your parts and records come along.' },
  { date: '2026-12-14', sv: 'Ny bil i klass 1: Nami 1.6 Roadster, en lätt japansk bakhjulsdriven roadster med hardtop och uppfällda strålkastare. Säljs när du vunnit ditt första mästerskap.', en: 'New class 1 car: the Nami 1.6 Roadster, a light Japanese rear-wheel-drive roadster with a hardtop and pop-up headlamps. Sold once you have won your first championship.' },
  { date: '2026-12-13', sv: 'Bayern 3 Sport: nya tävlingskammar höjer varvtaket till 8 500 och flyttar upp effekten. De ersätter torrsumpen, och de separata gasspjällen säljs inte längre till Bayern. Har du köpt någon av dem får du pengarna tillbaka.', en: 'Bayern 3 Sport: new racing camshafts raise the rev limit to 8,500 and move the power up. They replace the dry sump, and the individual throttle bodies are no longer sold for the Bayern. If you bought either, you get your money back.' },
  { date: '2026-12-11', sv: 'Dubbdäck: dubbarna biter i den packade snön och ger mest grepp på vintersträckorna, men glider på asfalt. Vinterdäcken heter nu friktionsdäck. Ibland blir det töväder på vintersträckorna, och i slasket är friktionsdäcken bäst. Medaljtiderna på vintersträckorna är skärpta därefter.', en: 'Studded tyres: the studs bite into packed snow and give the most grip on the winter stages, but slide on tarmac. The winter tyres are now called friction tyres. Winter stages sometimes thaw, and in the slush the friction tyres are best. The medal times on the winter stages are tighter to match.' },
  { date: '2026-12-10', sv: 'Topplistor på varje etapp: under Enstaka lopp ser du hur du ligger till och kan köra mot spökbilen från den som är snabbast eller närmast före dig. Dina rekord från mästerskap räknas också.', en: 'Leaderboards on every stage: under Single stage you see where you stand and can race the ghost of the fastest driver or the one just ahead of you. Your records from championships count too.' },
  { date: '2026-12-08', sv: 'Ny bil: Bayern 3 Sport, en bakhjulsdriven gatbil utan turbo, ersätter Henry 1800 RS i klass 2. Har du köpt Henryn står Bayern i garaget med dina delar.', en: 'New car: the Bayern 3 Sport, a rear-wheel-drive road car without a turbo, replaces the Henry 1800 RS in class 2. If you bought the Henry, the Bayern stands in your garage with your parts.' },
  { date: '2026-12-08', sv: 'Ny bil: Kaze 1.8 R, en varvglad japansk gatbil med två kamprofiler, ersätter Ljung 2000 16V i klass 2. Har du köpt Ljungen står Kazen i garaget med dina delar.', en: 'New car: the Kaze 1.8 R, a rev-happy Japanese road car with two cam profiles, replaces the Ljung 2000 16V in class 2. If you bought the Ljung, the Kaze stands in your garage with your parts.' },
  { date: '2026-12-07', sv: 'Ny bil: Arashi III 2.0 Turbo, på samma nivå som Sora 2.0 Turbo.', en: 'New car: the Arashi III 2.0 Turbo, at the same level as the Sora 2.0 Turbo.' },
  { date: '2026-12-07', sv: 'Ett partyrum går tillbaka till sin lobby efter slutställningen, så ni kan köra igen.', en: 'A party room goes back to its lobby after the final standings, so you can race again.' },
  { date: '2026-12-07', sv: 'När du tar dig tillbaka till vägen med R står bilen still i 5 s innan du kan köra.', en: 'When you get back on the road with R, the car is held for 5 s before you can drive.' },
  { date: '2026-12-06', sv: 'Alla etapper har höjder från Lantmäteriets laserskanning.', en: 'Every stage has heights from Lantmäteriet’s laser scan.' },
];

const DAY = 24 * 3600 * 1000;
const KEY = 'rally.lastvisit';

/** News published since the last visit, or less than three days ago. */
export const visibleNews = (news: NewsItem[], lastVisit: number, now: number) =>
  news.filter((n) => {
    const at = Date.parse(n.date);
    return at > lastVisit || now - at < 3 * DAY;
  });

let shown: NewsItem[] | null = null;

/** The panel's HTML, or '' without news. The last visit is read and moved to now once per page load. */
export function newsHtml(): string {
  if (!shown) {
    const now = Date.now();
    let last = now;
    try {
      last = Number(localStorage.getItem(KEY) ?? now);
      localStorage.setItem(KEY, String(now));
    } catch {
      // Private mode: only the last three days.
    }
    shown = visibleNews(NEWS, last, now);
  }
  if (!shown.length) return '';
  const day = (d: string) => new Date(d).toLocaleDateString(locale, { day: 'numeric', month: 'short' });
  return `<div class="news"><h2>${t('Nyheter', 'News')}</h2>${shown.map((n) => `<p><small>${day(n.date)}</small>${t(n.sv, n.en)}</p>`).join('')}</div>`;
}
