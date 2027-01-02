/** The controls menu: the keys of each action, each row editable by recording new keys. */

import { t } from './i18n';
import { SHOWN_ACTIONS, escapeHtml, isShortcut, kbdHtml, keysFor, MAX_KEYS, RESERVED, resetKeys, setKeys, type Action } from './keybinds';
import { onDeviceChanged, padButtonsFor } from './gamepad';
import { backItem, showMenu, type ShowMenu } from './menu';

let opened = 0;

/** `show` draws it on a page of its own (the pause menu's stage). */
export async function showControls(show: ShowMenu = showMenu) {
  const driving: Action[] = ['throttle', 'brake', 'left', 'right', 'handbrake', 'recover', 'manual', 'shiftUp', 'shiftDown'];
  const view: Action[] = ['camera', 'lookLeft', 'lookBehind', 'lookRight', 'lightBar', 'ghost'];
  const labels = [t('Körning', 'Driving'), t('Sikt', 'View'), t('Övrigt', 'Other')];
  const grouped = show === showMenu;
  let page = 0;
  while (page >= 0) {
    const id = `keybinds-${++opened}`;
    const table = `<div class="keybinds" id="${id}"></div>`;
    const closed = show<number>({
      title: t('Kontroller', 'Controls'), side: true,
      ...(grouped ? {
        hero: true, calendar: 'stage' as const,
        tabs: labels.map((label, value) => ({ label, value, on: value === page })),
        body: `<div class="rally-preview"><strong>${t('Tangentbord och handkontroll', 'Keyboard and gamepad')}</strong>
          <h2>${labels[page]}</h2><div class="route-facts">
          ${t('Välj Ändra och tryck på de tangenter du vill använda. Välj Spara för att behålla dem.', 'Select Edit and press the keys you want to use. Select Save to keep them.')}
          <p>${t('Handkontrollens knappar är fasta.', 'Gamepad buttons are fixed.')}</p></div></div>`,
        itemsIntro: `<div class="body">${table}</div>`,
      } : { body: table }),
      items: [backItem(-1)], cancel: -1,
    });
    const root = document.getElementById(id);
    const actions = grouped ? SHOWN_ACTIONS.filter(({ id }) =>
      (driving.includes(id) ? 0 : view.includes(id) ? 1 : 2) === page) : SHOWN_ACTIONS;
    const stop = root && mount(root, actions);
    page = await closed;
    stop?.();
  }
}

/** Draws the table and keeps it up to date; returns what stops that. */
function mount(root: HTMLElement, actions: typeof SHOWN_ACTIONS) {
  /** The row being edited and the keys recorded so far; `recording` once the field has been clicked. */
  let editing: { a: Action; keys: string[]; recording: boolean } | null = null;

  const fieldHtml = () => {
    const e = editing!;
    const inner = e.keys.length ? kbdHtml(e.keys) : `<span class="hint">${e.recording ? t('Tryck på tangenter…', 'Press keys…') : t('Klicka och tryck på tangenter', 'Click and press keys')}</span>`;
    return inner;
  };

  // The gamepad's buttons, fixed, in a column of their own beside the keys.
  const pad = (a: Action) => {
    const names = padButtonsFor(a);
    return `<td class="keys pad">${names.length ? names.map((n) => `<kbd class="kbd">${escapeHtml(n)}</kbd>`).join('') : '<span class="kbd-none">–</span>'}</td>`;
  };
  const render = () => {
    const rows = actions.map((a) => {
      if (editing?.a === a.id) {
        return `<tr class="editing" data-a="${a.id}"><td>${a.label}</td>
          <td class="keys"><div class="kbd-input${editing.recording ? ' recording' : ''}" tabindex="0" role="textbox" aria-label="${t('Nya tangenter för', 'New keys for')} ${a.label}" data-keys="all">${fieldHtml()}</div></td>${pad(a.id)}
          <td class="act"><button class="small primary" data-keys="press" data-do="save"${editing.keys.length ? '' : ' disabled'}><span>${t('Spara', 'Save')}</span></button><button class="small" data-keys="press" data-do="cancel"><span>${t('Avbryt', 'Cancel')}</span></button></td></tr>`;
      }
      return `<tr data-a="${a.id}"><td>${a.label}</td><td class="keys">${kbdHtml(keysFor(a.id))}</td>${pad(a.id)}
        <td class="act">${a.fixed ? '' : `<button class="small" data-keys="press" data-do="edit" aria-label="${t('Ändra', 'Edit')} ${a.label}"><span>${t('Ändra', 'Edit')}</span></button>`}</td></tr>`;
    }).join('');
    root.innerHTML = `<table class="specs keytable">
        <thead><tr><th>${t('Funktion', 'Action')}</th><th>${t('Tangentbord', 'Keyboard')}</th><th>${t('Handkontroll', 'Gamepad')}</th><th></th></tr></thead>
        <tbody>${rows}</tbody></table>
      <div class="keybinds-foot"><button class="small" data-keys="press" data-do="reset"><span>${t('Återställ alla tangenter', 'Reset all keys')}</span></button></div>`;
  };

  /** Redraws only the field and the save button, so the field keeps focus while recording. */
  const update = () => {
    const field = root.querySelector<HTMLElement>('.kbd-input');
    if (!field || !editing) return;
    field.innerHTML = fieldHtml();
    field.classList.toggle('recording', editing.recording);
    root.querySelector<HTMLButtonElement>('[data-do="save"]')!.disabled = !editing.keys.length;
  };

  const refocus = (selector: string) => root.querySelector<HTMLElement>(selector)?.focus();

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
    // Pressed with a key (a click without a mouse), the button was focused and is now redrawn: the focus goes on
    // to the field to record in, or back to the row's Edit.
    if (e.detail === 0) refocus(btn.dataset.do === 'edit' ? '.kbd-input' : btn.dataset.do === 'reset' ? '[data-do="reset"]' : `tr[data-a="${a}"] [data-do="edit"]`);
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
    if (e.code === 'Tab' || isShortcut(e)) return;
    e.preventDefault();
    e.stopPropagation();
    if (e.code === 'Escape') {
      const row = `tr[data-a="${editing.a}"] [data-do="edit"]`;
      editing = null;
      render();
      refocus(row);
      return;
    }
    if (e.repeat || RESERVED.has(e.code) || editing.keys.includes(e.code) || editing.keys.length >= MAX_KEYS) return;
    editing.keys.push(e.code);
    update();
  });

  render();
  // Only the gamepad's column, so what is focused or being recorded stays.
  return onDeviceChanged(() => {
    for (const cell of root.querySelectorAll('td.pad')) cell.outerHTML = pad(cell.closest<HTMLElement>('tr')!.dataset.a as Action);
  });
}
