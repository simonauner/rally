/** The controls menu: the keys of each action, each row editable by recording new keys. */

import { t } from './i18n';
import { SHOWN_ACTIONS, escapeHtml, kbdHtml, keysFor, MAX_KEYS, RESERVED, resetKeys, setKeys, type Action } from './keybinds';
import { padButtonsFor } from './gamepad';
import { showMenu } from './menu';

let opened = 0;

export async function showControls(side: boolean) {
  const padRows = SHOWN_ACTIONS.map((a) => [a.label, padButtonsFor(a.id)] as const)
    .filter(([, names]) => names.length)
    .map(([label, names]) => `<tr><td>${label}</td><td class="keys">${names.map((n) => `<kbd class="kbd">${escapeHtml(n)}</kbd>`).join('')}</td></tr>`)
    .join('');
  const id = `keybinds-${++opened}`;
  const closed = showMenu({
    title: t('Tangentbord', 'Keyboard'),
    body: `<div class="keybinds" id="${id}"></div>`,
    items: [{ label: t('← Tillbaka', '← Back'), value: 0 }],
    cancel: 0,
    side,
    aside: `<h1>${t('Handkontroll', 'Gamepad')}</h1><div class="body"><table class="specs keytable"><tbody>${padRows}</tbody></table></div>`,
  });
  const root = document.getElementById(id);
  if (root) mount(root);
  await closed;
}

function mount(root: HTMLElement) {
  /** The row being edited and the keys recorded so far; `recording` once the field has been clicked. */
  let editing: { a: Action; keys: string[]; recording: boolean } | null = null;

  const fieldHtml = () => {
    const e = editing!;
    const inner = e.keys.length ? kbdHtml(e.keys) : `<span class="hint">${e.recording ? t('Tryck på tangenter…', 'Press keys…') : t('Klicka och tryck på tangenter', 'Click and press keys')}</span>`;
    return inner;
  };

  const render = () => {
    const rows = SHOWN_ACTIONS.map((a) => {
      if (editing?.a === a.id) {
        return `<tr class="editing" data-a="${a.id}"><td>${a.label}</td>
          <td class="keys"><div class="kbd-input${editing.recording ? ' recording' : ''}" tabindex="0" role="textbox" aria-label="${t('Nya tangenter för', 'New keys for')} ${a.label}" data-keys="all">${fieldHtml()}</div></td>
          <td class="act"><button class="small primary" data-keys="press" data-do="save"${editing.keys.length ? '' : ' disabled'}>${t('Spara', 'Save')}</button><button class="small" data-keys="press" data-do="cancel">${t('Avbryt', 'Cancel')}</button></td></tr>`;
      }
      return `<tr data-a="${a.id}"><td>${a.label}</td><td class="keys">${kbdHtml(keysFor(a.id))}</td>
        <td class="act">${a.fixed ? '' : `<button class="small" data-keys="press" data-do="edit">${t('Ändra', 'Edit')}</button>`}</td></tr>`;
    }).join('');
    root.innerHTML = `<table class="specs keytable">
        <thead><tr><th>${t('Funktion', 'Action')}</th><th>${t('Tangenter', 'Keys')}</th><th></th></tr></thead>
        <tbody>${rows}</tbody></table>
      <div class="keybinds-foot"><button class="small" data-keys="press" data-do="reset">${t('Återställ standard', 'Reset to defaults')}</button></div>`;
  };

  /** Redraws only the field and the save button, so the field keeps focus while recording. */
  const update = () => {
    const field = root.querySelector<HTMLElement>('.kbd-input');
    if (!field || !editing) return;
    field.innerHTML = fieldHtml();
    field.classList.toggle('recording', editing.recording);
    root.querySelector<HTMLButtonElement>('[data-do="save"]')!.disabled = !editing.keys.length;
  };

  root.addEventListener('click', (e) => {
    const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-do]');
    if (!btn || btn.disabled) return;
    const a = btn.closest<HTMLElement>('tr')?.dataset.a as Action | undefined;
    switch (btn.dataset.do) {
      case 'edit':
        editing = { a: a!, keys: [...keysFor(a!)], recording: false };
        render();
        break;
      case 'save':
        if (editing) setKeys(editing.a, editing.keys);
        editing = null;
        render();
        break;
      case 'cancel':
        editing = null;
        render();
        break;
      case 'reset':
        resetKeys();
        editing = null;
        render();
        break;
    }
  });

  // Clicking (or tabbing) into the field starts a fresh recording.
  root.addEventListener('focusin', (e) => {
    if (!editing || !(e.target as HTMLElement).matches('.kbd-input')) return;
    editing.keys = [];
    editing.recording = true;
    update();
  });
  root.addEventListener('focusout', (e) => {
    if (!editing || !(e.target as HTMLElement).matches('.kbd-input')) return;
    editing.recording = false;
    update();
  });

  root.addEventListener('keydown', (e) => {
    if (!editing?.recording || !(e.target as HTMLElement).matches('.kbd-input')) return;
    // Tab moves on to the save button as usual.
    if (e.code === 'Tab') return;
    e.preventDefault();
    e.stopPropagation();
    if (e.code === 'Escape') {
      editing = null;
      render();
      return;
    }
    if (e.repeat || RESERVED.has(e.code) || editing.keys.includes(e.code) || editing.keys.length >= MAX_KEYS) return;
    editing.keys.push(e.code);
    update();
  });

  render();
}
