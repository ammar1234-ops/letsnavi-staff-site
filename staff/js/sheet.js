/* Atlas sheets: a modal dialog that rises from the bottom on phones and opens as a right-hand panel
   (at most 460 px) above 820 px; the first-run tour uses a non-modal one (modal: false) that leaves
   the tab bar in view. Focus stays inside a modal sheet while it is open and returns to the opener after;
   when the opener was redrawn meanwhile, it returns to its replacement (same task or action). */
import {h, icon, kids} from './ui.js';

const stack = [];

export function openSheet({title, content, onClose, wide = false, modal = true, className = ''}) {
  const opener = document.activeElement;
  const titleId = `sheet-${Math.random().toString(36).slice(2, 9)}`;
  const body = h('div', {class: 'sheet-body'});
  const closeButton = h('button', {type: 'button', class: 'icon-btn sheet-close', 'aria-label': 'Close'}, icon('close'));
  const heading = h('h2', {id: titleId, tabindex: '-1'}, title);
  const dialog = h('dialog', {class: `sheet${wide ? ' wide' : ''}${className ? ` ${className}` : ''}`, 'aria-labelledby': titleId, 'aria-modal': modal ? 'true' : undefined},
    h('div', {class: 'sheet-grip', 'aria-hidden': 'true'}),
    h('header', {class: 'sheet-head'}, heading, closeButton),
    body);
  document.body.append(dialog);
  const api = {
    dialog, body,
    setTitle(text) { heading.textContent = text; },
    focus() { heading.focus(); },
    set(...nodes) { body.replaceChildren(...kids(nodes)); },
    close() {
      if (!dialog.open && !dialog.isConnected) return;
      if (dialog.open) dialog.close();
    },
  };
  dialog.addEventListener('close', () => {
    dialog.remove();
    const i = stack.indexOf(api);
    if (i >= 0) stack.splice(i, 1);
    onClose?.();
    returnFocus(opener);
  });
  closeButton.addEventListener('click', () => api.close());
  // Clicking the dimmed area outside the panel closes it, like the app's sheets.
  dialog.addEventListener('click', event => { if (event.target === dialog) api.close(); });
  dialog.addEventListener('keydown', event => {
    // A non-modal sheet has no built-in Escape and does not hold focus.
    if (!modal) { if (event.key === 'Escape') { event.preventDefault(); api.close(); } return; }
    if (event.key !== 'Tab') return;
    const focusable = [...dialog.querySelectorAll('a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])')]
      .filter(n => n.offsetParent !== null || n === document.activeElement);
    if (!focusable.length) return;
    const first = focusable[0], last = focusable[focusable.length - 1];
    if (event.shiftKey && document.activeElement === first) { last.focus(); event.preventDefault(); }
    else if (!event.shiftKey && document.activeElement === last) { first.focus(); event.preventDefault(); }
  });
  if (content) api.set(content);
  if (modal) dialog.showModal(); else dialog.show();
  heading.focus();
  stack.push(api);
  return api;
}

/* Back to the control that opened the sheet. Tabs redraw their lists after a change, so when the
   opener is gone, find the element that replaced it: the card for the same task, or the same action
   button in the sheet underneath. If that is hidden too, land on the sheet underneath or the page title. */
function returnFocus(opener) {
  if (opener && opener.isConnected && typeof opener.focus === 'function') { opener.focus(); return; }
  const below = stack.at(-1);
  const scope = below ? below.dialog : document;
  const key = opener?.dataset?.task ? `[data-task="${CSS.escape(opener.dataset.task)}"]`
    : opener?.dataset?.action ? `[data-action="${CSS.escape(opener.dataset.action)}"]` : null;
  const match = key ? scope.querySelector(key) : null;
  if (match && match.getClientRects().length) { match.focus(); return; }
  if (below) below.focus();
  else document.querySelector('h1[tabindex]')?.focus({preventScroll: true});
}

export function closeAllSheets() { for (const s of [...stack].reverse()) s.close(); }
