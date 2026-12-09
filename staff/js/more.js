/* More tab: your profile and theme, the people directory and org chart, your department's tools
   (marketing links and QR codes, money, data, development), help and the tour, and for Ammar the
   link to agents.letsnavi.com. Department tools appear only when the API lets your account read them. */
import {api, optional} from './api.js';
import {state, person, nameOf, myName, below, seesEveryone, isOwner, emit, on} from './store.js';
import {h, icon, avatar, segmented, empty, button, deptLabel, fmtWhen, announce, field} from './ui.js';
import {openSheet} from './sheet.js';

let panel = null;

function setTheme(choice) {
  try { localStorage.setItem('navi-staff-theme', choice); } catch { /* private mode */ }
  const dark = choice === 'dark' || (choice === 'system' && !matchMedia('(prefers-color-scheme: light)').matches);
  document.documentElement.setAttribute('data-theme', dark ? 'dark' : 'light');
  document.documentElement.setAttribute('data-theme-choice', choice);
  announce(`Theme set to ${choice === 'system' ? 'match your device' : choice}.`);
}
matchMedia('(prefers-color-scheme: light)').addEventListener('change', () => {
  if (document.documentElement.getAttribute('data-theme-choice') === 'system') setTheme('system');
});

function row(label, sub, onclick, iconName = 'chevron') {
  return h('li', {}, h('button', {type: 'button', class: 'list-row', onclick}, h('span', {class: 't'}, h('b', {}, label), sub ? h('span', {class: 'sub'}, sub) : null), icon(iconName)));
}

function render() {
  if (!panel) return;
  const me = state.me, mine = person(me.user_id);
  const manager = mine?.manager_id ? nameOf(mine.manager_id) : null;
  const depts = (me.departments?.length ? me.departments : me.workspaces).map(deptLabel).join(', ');
  const jobTitle = person(me.user_id)?.title || me.title;
  const choice = document.documentElement.getAttribute('data-theme-choice') || 'system';
  const tools = [];
  if (me.workspaces.includes('marketing')) tools.push(row('Marketing', 'Your campaign link, QR codes and signups', openMarketing));
  if (['owner', 'board_cfo'].includes(me.seat)) tools.push(row('Money', 'Ticket sales and refunds', openMoney));
  if (me.workspaces.includes('data')) tools.push(row('Data', 'Accounts overview and the account list', openData));
  if (me.workspaces.includes('development')) tools.push(row('Development', 'API health and engineering links', openDevelopment));
  panel.replaceChildren(h('div', {class: 'more-grid'},
    h('section', {class: 'card profile'}, h('div', {class: 'profile-head'}, avatar(myName() || me.title), h('div', {}, h('h2', {}, myName() || 'Your profile'), h('p', {class: 'muted'}, jobTitle),
        // The working job title never hides the seat's company title (staff contract, Company titles).
        jobTitle !== me.title ? h('p', {class: 'muted small'}, `Company title: ${me.title}`) : null)),
      h('dl', {class: 'meta'}, h('dt', {}, 'Manager'), h('dd', {}, manager || 'None'), h('dt', {}, 'Departments'), h('dd', {}, depts || 'None')),
      h('h3', {}, 'Theme'), segmented('Theme', [{value: 'system', label: 'System'}, {value: 'light', label: 'Light'}, {value: 'dark', label: 'Dark'}], choice, setTheme),
      h('div', {class: 'row-actions'}, button('Sign out', () => emit('signout'), 'ghost'))),
    h('section', {class: 'card'}, h('h2', {}, 'Company'), h('ul', {class: 'plain-list'},
      row('People', `${state.directory.length} people · directory and org chart`, openPeople),
      row('Help', 'What each tab does', openHelp), row('Take the tour', 'A quick walk through the five tabs', () => emit('tour')))),
    tools.length ? h('section', {class: 'card'}, h('h2', {}, 'My department'), h('ul', {class: 'plain-list'}, tools)) : null,
    isOwner() ? h('section', {class: 'card'}, h('h2', {}, 'For Ammar'), h('ul', {class: 'plain-list'},
      h('li', {}, h('a', {class: 'list-row', href: 'https://agents.letsnavi.com/', target: '_blank', rel: 'noopener noreferrer'}, h('span', {class: 't'}, h('b', {}, 'Open agents.letsnavi.com'), h('span', {class: 'sub'}, 'Engineering and vitals')), icon('chevron'))))) : null));
}

/* ---------- People ---------- */
function openPeople() {
  let view = 'list';
  const search = h('input', {type: 'search', placeholder: 'Find a person', 'aria-label': 'Find a person'});
  const body = h('div');
  const paint = () => {
    const q = search.value.trim().toLowerCase();
    if (view === 'list') {
      body.replaceChildren(h('ul', {class: 'plain-list'}, state.directory.filter(p => !q || `${p.name} ${p.title}`.toLowerCase().includes(q)).map(p =>
        h('li', {}, h('button', {type: 'button', class: 'list-row', onclick: () => openPerson(p.user_id)}, avatar(p.name), h('span', {class: 't'}, h('b', {}, p.name), h('span', {class: 'sub'}, p.title)))))));
    } else {
      const ids = new Set(state.directory.map(p => p.user_id));
      const roots = state.directory.filter(p => !p.manager_id || !ids.has(p.manager_id));
      const branch = (p, seen) => {
        if (seen.has(p.user_id)) return null;
        seen.add(p.user_id);
        const kids = state.directory.filter(c => c.manager_id === p.user_id);
        return h('li', {}, h('button', {type: 'button', class: 'org-node', onclick: () => openPerson(p.user_id)}, h('b', {}, p.name), h('span', {class: 'sub'}, p.title)),
          kids.length ? h('ul', {}, kids.map(k => branch(k, seen))) : null);
      };
      const seen = new Set();
      body.replaceChildren(h('ul', {class: 'org-tree'}, roots.map(r => branch(r, seen))));
    }
  };
  search.addEventListener('input', paint);
  const sheet = openSheet({title: 'People', wide: true});
  sheet.set(segmented('View', [{value: 'list', label: 'List'}, {value: 'tree', label: 'Org chart'}], view, v => { view = v; paint(); }), search, body);
  paint();
}

export function openPerson(id) {
  const p = person(id);
  const sheet = openSheet({title: p?.name || 'Staff member'});
  if (!p) { sheet.set(empty('Not found', 'This person is not on the current staff list.')); return; }
  const mayBoard = seesEveryone() || below().has(id) || id === state.me.user_id;
  sheet.set(h('div', {class: 'profile-head'}, avatar(p.name), h('div', {}, h('p', {}, h('b', {}, p.name)), h('p', {class: 'muted'}, p.title))),
    h('dl', {class: 'meta'}, h('dt', {}, 'Manager'), h('dd', {}, p.manager_id ? nameOf(p.manager_id) : 'None'), h('dt', {}, 'Departments'), h('dd', {}, p.departments.map(deptLabel).join(', ') || 'None')),
    h('div', {class: 'row-actions wrap'},
      id !== state.me.user_id && state.caps.threads ? button('Message', () => { sheet.close(); emit('message', id); }, 'primary') : null,
      mayBoard && state.caps.tasks ? button(id === state.me.user_id ? 'See my board' : 'See their board', () => { sheet.close(); emit('go', {tab: 'board', scope: seesEveryone() ? 'all' : id === state.me.user_id ? 'mine' : 'team', person: id}); }, 'ghost') : null));
}
on('person', openPerson);

/* ---------- Department tools ---------- */
async function loading(title, loader) {
  const sheet = openSheet({title, wide: true});
  sheet.set(h('p', {class: 'muted'}, 'Loading…'));
  try { sheet.set(await loader()); } catch (error) { sheet.set(empty(`${title} did not load`, error.status === 403 ? 'Your account cannot see this.' : error.message)); }
  return sheet;
}

function metric(label, value, note) { return h('div', {class: 'metric'}, h('strong', {}, value == null ? '—' : String(value)), h('span', {}, label), note ? h('small', {}, note) : null); }

function openMarketing() {
  loading('Marketing', async () => {
    const [data, sops] = await Promise.all([api('/api/staff/marketing'), state.caps.collaboration ? optional('/api/staff/hq/channels/MARKETING/sops') : null]);
    const cards = (data.campaigns || []).map(c => {
      const kit = typeof NaviMarketingQR !== 'undefined' && Object.hasOwn(NaviMarketingQR, c.source) ? NaviMarketingQR[c.source] : null;
      const valid = kit && kit.code === c.code && (kit.link === c.link || kit.appLink === c.link);
      const candidate = valid ? (kit.appLink || kit.link) : c.link;
      // Only an https link becomes clickable; anything else is shown as text.
      const share = /^https:\/\//.test(candidate || '') ? candidate : null;
      const copy = button('Copy link', async () => { try { await navigator.clipboard.writeText(share); announce('Link copied.'); } catch { announce('Select the link and copy it.'); } }, 'ghost');
      return h('section', {class: 'card campaign'}, h('h3', {}, c.label), h('p', {}, 'Referral code ', h('b', {class: 'mono'}, c.code)),
        h('p', {class: 'link-text'}, share || candidate || 'No link yet'), share ? h('div', {class: 'row-actions wrap'}, copy, h('a', {class: 'btn ghost', href: share, target: '_blank', rel: 'noopener noreferrer'}, 'Open link')) : null,
        valid ? h('figure', {class: 'qr'}, h('img', {src: `/assets/qr/${encodeURIComponent(c.source)}.svg`, alt: `QR code for ${c.label}. It opens the link above.`, width: 180, height: 180}),
          h('figcaption', {}, 'Print at 75 mm or larger and keep the white border. Scan a test copy first.'),
          h('div', {class: 'row-actions wrap'}, h('a', {class: 'btn ghost', href: `/assets/qr/${encodeURIComponent(c.source)}.png`, download: `letsnavi-${c.source}.png`}, 'Download PNG'),
            h('a', {class: 'btn ghost', href: `/assets/qr/${encodeURIComponent(c.source)}.svg`, download: `letsnavi-${c.source}.svg`}, 'Download SVG (print)'),
            h('a', {class: 'btn ghost', href: `/qr-print.html?campaign=${encodeURIComponent(c.source)}`, target: '_blank', rel: 'noopener noreferrer'}, 'Print sheet')))
          : h('p', {class: 'muted'}, 'A printable QR code is not ready for this link yet. Share the link instead.'),
        h('div', {class: 'metrics'}, metric('Code signups', c.confirmed_signups), metric('Link or QR signups', c.link_signups), metric('Returning visitors', c.returning_visitors)));
    });
    const appStore = 'https://apps.apple.com/us/app/letsnavi/id6834323303';
    const qrBase = '/assets/qr/letsnavi-app-store';
    const downloadKit = h('section', {class: 'card'},
      h('h3', {}, 'App Store download kit'),
      h('p', {}, 'iOS distribution was released December 9, 2026 (Central Time). Apple is processing storefront availability.'),
      h('figure', {class: 'qr'},
        h('img', {src: `${qrBase}.svg`, alt: 'LetsNavi download QR code for the App Store', width: 180, height: 180}),
        h('figcaption', {}, 'Scan to open the App Store. Keep the white border for print.')),
      h('div', {class: 'row-actions wrap'},
        h('a', {class: 'btn ghost', href: appStore, target: '_blank', rel: 'noopener noreferrer'}, 'Open App Store listing'),
        h('a', {class: 'btn ghost', href: `${qrBase}.png`, download: 'letsnavi-app-store.png'}, 'Download PNG'),
        h('a', {class: 'btn ghost', href: `${qrBase}.svg`, download: 'letsnavi-app-store.svg'}, 'Download SVG (print)')));
    return [downloadKit, h('h3', {}, 'Campaign attribution'), h('p', {class: 'muted'}, data.scope === 'own' ? 'Your own campaign.' : 'Every campaign. Team codes count for their campus pool.'), ...cards,
      h('p', {class: 'hint'}, data.coverage),
      sops ? h('section', {class: 'card'}, h('h3', {}, 'Marketing SOPs'), (sops.items || []).length ? sops.items.map(s => h('details', {class: 'sop'}, h('summary', {}, s.title), h('p', {class: 'details'}, s.body))) : h('p', {class: 'muted'}, 'No SOPs yet.')) : null];
  });
}

function openMoney() {
  loading('Money', async () => {
    const d = await api('/api/staff/revenue');
    const fmt = (cents, cur) => new Intl.NumberFormat('en-US', {style: 'currency', currency: cur.toUpperCase()}).format(cents / 100);
    return [h('p', {class: 'muted'}, 'Ticket payments recorded by LetsNavi. This is not the full company revenue.'),
      ...(d.currencies || []).map(r => h('section', {class: 'card'}, h('h3', {}, r.currency.toUpperCase()), h('div', {class: 'metrics'},
        metric('Customer spend', fmt(r.customer_spend_cents, r.currency)), metric('LetsNavi fees', fmt(r.recorded_navi_fees_cents, r.currency)),
        metric('Refunded', fmt(r.refunded_customer_cents, r.currency)), metric('Paid orders', r.paid_orders)))),
      (d.currencies || []).length ? null : empty('No paid ticket orders yet', null),
      h('p', {class: 'hint'}, `Not connected yet: ${(d.unavailable_streams || []).join(', ')}.`)];
  });
}

function openData() {
  let offset = 0;
  loading('Data', async () => {
    const [o, users] = await Promise.all([api('/api/staff/data/overview'), api('/api/staff/data/users?offset=0&limit=50')]);
    const table = h('div', {class: 'table-wrap'});
    const pager = h('div', {class: 'row-actions'});
    const paint = page => {
      table.replaceChildren(h('table', {class: 'mastery'}, h('caption', {class: 'sr-only'}, 'LetsNavi accounts'),
        h('thead', {}, h('tr', {}, ['Name', 'Email', 'Joined', 'Verified', 'Code'].map(c => h('th', {scope: 'col'}, c)))),
        h('tbody', {}, page.items.map(u => h('tr', {}, h('th', {scope: 'row'}, u.name || u.username || 'No name'), h('td', {}, u.email || '—'), h('td', {}, fmtWhen(u.created_at)),
          h('td', {}, u.email_verified_at || u.phone_verified_at ? 'Yes' : 'No'), h('td', {}, u.referral_code || '—'))))));
      pager.replaceChildren(button('Previous', () => go(-50), 'ghost', {disabled: offset === 0 || undefined}), h('span', {class: 'muted'}, `Page ${offset / 50 + 1}`), button('Next', () => go(50), 'ghost', {disabled: !page.has_more || undefined}));
    };
    const go = async step => { offset = Math.max(0, offset + step); try { paint(await api(`/api/staff/data/users?offset=${offset}&limit=50`)); } catch (error) { announce(error.message); } };
    paint(users);
    return [h('div', {class: 'metrics'}, metric('Accounts', o.accounts.toLocaleString('en-US')), metric('New today', o.accounts_created_today), metric('With email', o.accounts_with_email), metric('Saved places', o.current_saves), metric('Plans', o.current_plans)),
      h('p', {class: 'hint'}, o.coverage), table, pager];
  });
}

function openDevelopment() {
  loading('Development', async () => {
    const d = await api('/api/staff/development');
    return [h('div', {class: 'metrics'}, metric('Requests seen', d.requests_observed), metric('Server errors', d.server_failures)),
      h('p', {class: 'hint'}, `Since ${fmtWhen(d.started_at)}. ${d.coverage}`),
      d.failures.length ? h('ul', {class: 'plain-list'}, d.failures.map(f => h('li', {class: 'list-row static'}, h('span', {class: 't'}, h('b', {}, `${f.method} ${f.route}`), h('span', {class: 'sub'}, `${f.status} · ${Math.round(f.duration_ms)} ms · ${fmtWhen(f.at)}`)))))
        : h('p', {class: 'muted'}, 'No server errors since the last restart.'),
      h('ul', {class: 'plain-list'}, [['Issues', 'https://github.com/letsnavi/letsnavi_app/issues'], ['Pull requests', 'https://github.com/letsnavi/letsnavi_app/pulls']].map(([label, href]) =>
        h('li', {}, h('a', {class: 'list-row', href, target: '_blank', rel: 'noopener noreferrer'}, h('span', {class: 't'}, h('b', {}, label)), icon('chevron')))))];
  });
}

/* ---------- Help ---------- */
function openHelp() {
  const items = [
    ['Today', 'What needs you now: work to review, tasks due in the next 7 days (overdue first), today\'s meetings and your onboarding.'],
    ['Board', 'Your tasks in four columns. Pull a task to start it. Submit it when it is finished; the person who asked approves it or sends it back with a note. Use Share with my team so your department can see it.'],
    ['Messages', 'Talk to anyone at LetsNavi, one to one or as a group. Press Enter to send and Shift+Enter for a new line.'],
    ['Calendar', 'Two weeks at a time; Previous and Next move through the dates. Answer Yes or No, book onboarding with Ammar, and add meetings to Google or Outlook.'],
    ['More', 'Your profile and theme, everyone at LetsNavi, and your department\'s tools.'],
    ['The bell', 'Tasks given to you, work sent for your review, approvals, sent-back work, new messages and meeting invitations.'],
  ];
  openSheet({title: 'Help', content: [h('dl', {class: 'help'}, items.map(([t, d]) => [h('dt', {}, t), h('dd', {}, d)])),
    h('p', {}, 'Something wrong or missing? Message Ammar from the People list.')]});
}

export default {
  show(node) { panel = node; render(); },
  hide() {},
  reset() { panel = null; },
};
