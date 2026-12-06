/* Site-wide company calendar: static ICS feed + Google/Outlook subscribe ($0). */
'use strict';
const NaviCompanyCalendar = (() => {
  const el = id => document.getElementById(id);
  const DATA = 'company-calendar.json';
  const FEED = 'company-calendar.ics';
  const zone = 'America/Chicago';
  let person = null, enabled = false, active = false, epoch = 0, sequence = 0, payload = null;

  const node = (tag, value, className) => {
    const n = document.createElement(tag);
    n.textContent = value;
    if (className) n.className = className;
    return n;
  };

  function feedUrl() {
    return new URL(FEED, location.href).href;
  }
  function webcalUrl() {
    return feedUrl().replace(/^https:/i, 'webcal:').replace(/^http:/i, 'webcal:');
  }
  function googleUrl() {
    return `https://calendar.google.com/calendar/r?cid=${encodeURIComponent(webcalUrl())}`;
  }
  function outlookLiveUrl() {
    return `https://outlook.live.com/calendar/0/addfromweb?url=${encodeURIComponent(feedUrl())}&name=${encodeURIComponent((payload && payload.calendar_name) || 'LETSNAVI Company')}`;
  }
  function outlookOfficeUrl() {
    return `https://outlook.office.com/calendar/0/addfromweb?url=${encodeURIComponent(feedUrl())}&name=${encodeURIComponent((payload && payload.calendar_name) || 'LETSNAVI Company')}`;
  }
  function link(label, href) {
    const a = node('a', label, 'nav-external toolbar-link');
    a.href = href;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    return a;
  }
  function status(value) {
    el('companyCalendarStatus').textContent = value;
  }
  function reset() {
    epoch++;
    sequence++;
    person = null;
    enabled = false;
    active = false;
    payload = null;
    el('hqCompanyCalendar').hidden = true;
    el('hqCompanyCalendarNav').hidden = true;
    el('companyCalendarEvents').replaceChildren();
    el('companyCalendarSubscribe').replaceChildren();
    status('');
    el('companyCalendarCoverage').textContent = '';
  }
  function leave() {
    active = false;
    sequence++;
  }
  function configure(next, available) {
    if (person && (person.user_id !== next.user_id || person.seat !== next.seat)) reset();
    person = next;
    enabled = available === true;
    el('hqCompanyCalendarNav').hidden = !enabled;
    if (!enabled) {
      leave();
      el('hqCompanyCalendar').hidden = true;
    }
  }
  function eventsOn(day) {
    if (!payload?.events) return [];
    return payload.events.filter(row => row.status !== 'cancelled' && row.all_day && row.day === day);
  }
  function render() {
    const root = el('companyCalendarEvents');
    const sub = el('companyCalendarSubscribe');
    root.replaceChildren();
    sub.replaceChildren();
    if (!payload) {
      root.append(node('p', 'Company calendar has not loaded yet.'));
      return;
    }
    const today = NaviCalendarTime.local(new Date(), zone).slice(0, 10);
    const events = [...(payload.events || [])].filter(row => row.status !== 'cancelled')
      .sort((a, b) => String(a.day || a.starts_at).localeCompare(String(b.day || b.starts_at)));
    if (!events.length) root.append(node('p', 'No company-wide dates published yet.'));
    for (const row of events) {
      const card = node('article', '', 'task-card');
      card.append(node('h3', row.title));
      const when = row.all_day
        ? new Date(`${row.day}T12:00:00Z`).toLocaleDateString('en-US', {timeZone: 'UTC', weekday: 'short', month: 'short', day: 'numeric', year: 'numeric'})
        : new Date(row.starts_at).toLocaleString('en-US', {timeZone: zone, weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit'});
      card.append(node('p', `${when}${row.all_day ? ' · All day' : ''} · America/Chicago`));
      card.append(node('p', row.day === today ? 'Company-wide · Today' : 'Company-wide'));
      root.append(card);
    }
    sub.append(
      node('h3', 'Subscribe (free)'),
      node('p', 'Add this public company feed to Google Calendar or Outlook. Changes publish with the next staff deploy — no paid OAuth and no personal mailbox connection.'),
      link('Subscribe in Google Calendar', googleUrl()),
      link('Subscribe in Outlook.com', outlookLiveUrl()),
      link('Subscribe in Microsoft 365 Outlook', outlookOfficeUrl()),
      link('Open ICS feed', feedUrl())
    );
    const copy = node('button', 'Copy ICS URL');
    copy.type = 'button';
    copy.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(feedUrl());
        status('ICS URL copied. Paste it into Google Calendar → Other calendars → From URL, or Outlook → Add calendar → From internet.');
      } catch {
        status(`ICS URL: ${feedUrl()}`);
      }
    });
    const download = node('button', 'Download .ics');
    download.type = 'button';
    download.addEventListener('click', () => {
      const blob = new Blob([NaviCalendarTime.companyFeed(payload)], {type: 'text/calendar;charset=utf-8'});
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'letsnavi-company.ics';
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      status('Downloaded a snapshot of the company calendar. Prefer Subscribe for ongoing sync.');
    });
    sub.append(copy, download);
    el('companyCalendarCoverage').textContent = `${events.length} company date${events.length === 1 ? '' : 's'} · Feed ${FEED} · ${payload.timezone || zone}.`;
  }
  async function load() {
    if (!person || !enabled || !active) return;
    const ticket = epoch, seq = ++sequence;
    status('Loading company calendar…');
    try {
      const response = await fetch(DATA, {cache: 'no-store'});
      if (!response.ok) throw new Error('Company calendar feed unavailable.');
      const next = await response.json();
      if (ticket !== epoch || seq !== sequence || !active) return;
      if (!next || !Array.isArray(next.events)) throw new Error('Company calendar data was not in the expected shape.');
      payload = next;
      render();
      status('Company calendar updated.');
    } catch (error) {
      if (ticket !== epoch || seq !== sequence || !active) return;
      payload = null;
      el('companyCalendarEvents').replaceChildren(node('p', error.message || 'Company calendar unavailable.'));
      el('companyCalendarSubscribe').replaceChildren();
      el('companyCalendarCoverage').textContent = '';
      status(error.message || 'Company calendar unavailable.');
    }
  }
  el('companyCalendarRefresh').addEventListener('click', () => load());
  return {
    configure,
    reset,
    leave,
    eventsOn,
    open: () => {
      active = true;
      load();
    },
    // Today dashboard: load JSON once without opening the page.
    async todayEvents() {
      if (payload) return eventsOn(NaviCalendarTime.local(new Date(), zone).slice(0, 10));
      try {
        const response = await fetch(DATA, {cache: 'no-store'});
        if (!response.ok) return [];
        payload = await response.json();
        return eventsOn(NaviCalendarTime.local(new Date(), zone).slice(0, 10));
      } catch {
        return [];
      }
    },
  };
})();
