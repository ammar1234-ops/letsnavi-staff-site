/* Calendar wall-clock conversion and private, occurrence-only calendar exports. */
'use strict';
const NaviCalendarTime = (() => {
  function local(value, zone = 'America/Chicago') {
    const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
      timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
    }).formatToParts(new Date(value)).map(p => [p.type, p.value]));
    return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}`;
  }
  function instant(value, zone) {
    if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) throw new Error('Choose valid dates and times.');
    const wall = Date.parse(`${value}:00Z`), candidates = new Set();
    // Collect offsets on both sides of a transition, including half-hour zones.
    for (let hours = -36; hours <= 36; hours += 6) {
      const sample = wall + hours * 3600000;
      const offset = Date.parse(`${local(sample, zone)}:00Z`) - sample;
      const candidate = wall - offset;
      if (local(candidate, zone) === value) candidates.add(candidate);
    }
    if (candidates.size !== 1) throw new Error(candidates.size
      ? 'This time occurs twice when clocks change. Choose a time outside the repeated hour.'
      : 'This local time does not exist. Check the date or choose a time after the clock change.');
    return new Date([...candidates][0]).toISOString();
  }
  function addDays(day, amount) {
    const d = new Date(`${day}T12:00:00Z`);
    d.setUTCDate(d.getUTCDate() + amount);
    return d.toISOString().slice(0, 10);
  }
  function fold(lines) {
    // RFC 5545 folds at 75 octets, never splitting a UTF-8 code point.
    return lines.map(line => {
      let result = '', width = 0;
      for (const char of line) {
        const size = new TextEncoder().encode(char).length;
        if (width + size > 75) { result += '\r\n '; width = 1; }
        result += char; width += size;
      }
      return result;
    }).join('\r\n') + '\r\n';
  }
  function calendar(rows, now = new Date()) {
    const stamp = value => new Date(value).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
    const escape = text => String(text).replace(/\\/g, '\\\\').replace(/\r?\n/g, '\\n').replace(/[,;]/g, '\\$&');
    const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//LETSNAVI//HQ//EN', 'CALSCALE:GREGORIAN'];
    for (const row of rows) {
      lines.push('BEGIN:VEVENT', `UID:${row.id}-${stamp(row.occurs_at)}@staff.letsnavi.com`,
        `DTSTAMP:${stamp(now)}`, `DTSTART:${stamp(row.occurs_at)}`, `DTEND:${stamp(row.occurs_until)}`,
        `SUMMARY:${escape(row.title)}`, 'CLASS:PRIVATE', `SEQUENCE:${row.version}`,
        `STATUS:${row.status === 'cancelled' ? 'CANCELLED' : 'CONFIRMED'}`, 'END:VEVENT');
    }
    lines.push('END:VCALENDAR');
    return fold(lines);
  }
  // Public company feed for Google / Outlook subscribe (no OAuth). All-day
  // events use VALUE=DATE; timed events keep UTC instants.
  function companyFeed(payload, now = new Date()) {
    const stamp = value => new Date(value).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
    const escape = text => String(text).replace(/\\/g, '\\\\').replace(/\r?\n/g, '\\n').replace(/[,;]/g, '\\$&');
    const name = payload.calendar_name || 'LETSNAVI Company';
    const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//LETSNAVI//Company//EN',
      'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', `X-WR-CALNAME:${escape(name)}`,
      `X-WR-TIMEZONE:${payload.timezone || 'America/Chicago'}`];
    for (const row of payload.events || []) {
      const uid = `${row.id}@staff.letsnavi.com`;
      lines.push('BEGIN:VEVENT', `UID:${uid}`, `DTSTAMP:${stamp(now)}`);
      if (row.all_day) {
        const end = addDays(row.day, 1);
        lines.push(`DTSTART;VALUE=DATE:${row.day.replace(/-/g, '')}`,
          `DTEND;VALUE=DATE:${end.replace(/-/g, '')}`);
      } else {
        lines.push(`DTSTART:${stamp(row.starts_at)}`, `DTEND:${stamp(row.ends_at)}`);
      }
      lines.push(`SUMMARY:${escape(row.title)}`, 'CLASS:PUBLIC',
        `SEQUENCE:${Number(row.version) || 0}`,
        `STATUS:${row.status === 'cancelled' ? 'CANCELLED' : 'CONFIRMED'}`, 'END:VEVENT');
    }
    lines.push('END:VCALENDAR');
    return fold(lines);
  }
  return {local, instant, addDays, calendar, companyFeed};
})();
