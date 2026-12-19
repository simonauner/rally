import { t } from './i18n';

const KEY = 'rally.gpunotice';
let shown = false;

/**
 * Called when the GPU is found too slow. In the menus' car screens in Windows (the menus themselves draw nothing), once per page until "Don't show again": a laptop
 * with two GPUs often gives the browser the integrated one, and only Windows' own setting changes that.
 * The page can't tell whether there is a second GPU (the browser only shows the one it uses), so the text says "if".
 */
export function slowGpuNotice() {
  if (shown || !navigator.userAgent.includes('Windows') || document.body.classList.contains('racing')) return;
  try {
    if (localStorage.getItem(KEY)) return;
  } catch {
    // Private mode: shown anyway.
  }
  shown = true;
  const ua = navigator.userAgent;
  const exe = `<code>${ua.includes('Firefox/') ? 'firefox.exe' : ua.includes(' Edg/') ? 'msedge.exe' : 'chrome.exe'}</code>`;
  const el = document.createElement('div');
  el.id = 'gpu-notice';
  el.setAttribute('role', 'status');
  el.innerHTML = t(
    `<b>Spelet går segt på den här datorn</b>
    <p>Om datorn har ett separat grafikkort, till exempel från Nvidia eller AMD, kan Windows ha gett webbläsaren det inbyggda och svagare kortet. Så byter du:</p>
    <ol><li>Öppna Inställningar → System → Skärm → Grafik (i Windows 10: Grafikinställningar).</li>
    <li>Välj ${exe} i listan, eller lägg till den med Bläddra.</li>
    <li>Välj Alternativ → Hög prestanda och spara.</li>
    <li>Stäng webbläsaren helt och starta den igen.</li></ol>
    <p>Har datorn bara ett grafikkort sänker spelet upplösningen själv. Den går också att välja under Inställningar.</p>`,
    `<b>The game runs slowly on this computer</b>
    <p>If the computer has a separate graphics card, for example from Nvidia or AMD, Windows may have given the browser the built-in, weaker one. To switch:</p>
    <ol><li>Open Settings → System → Display → Graphics (in Windows 10: Graphics settings).</li>
    <li>Choose ${exe} in the list, or add it with Browse.</li>
    <li>Choose Options → High performance and save.</li>
    <li>Close the browser completely and start it again.</li></ol>
    <p>With only one graphics card the game lowers the resolution by itself. You can also choose it in Settings.</p>`,
  );
  const button = (label: string, never: boolean) => {
    const b = document.createElement('button');
    b.textContent = label;
    b.onclick = () => {
      if (never) {
        try {
          localStorage.setItem(KEY, 'off');
        } catch {
          // Private mode: shown again next time.
        }
      }
      close();
    };
    return b;
  };
  const buttons = document.createElement('div');
  buttons.append(button('OK', false), button(t('Visa inte igen', "Don't show again"), true));
  el.append(buttons);
  // Leaves when the stage starts, so it never covers one.
  const watch = new MutationObserver(() => document.body.classList.contains('racing') && close());
  const close = () => {
    watch.disconnect();
    el.remove();
  };
  watch.observe(document.body, { attributes: true, attributeFilter: ['class'] });
  document.body.append(el);
}
