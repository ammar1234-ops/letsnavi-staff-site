/* Marketing's campaign, credited results and daily update in one authorized view. */
'use strict';
const NaviMarketing = (() => {
  const el = id => document.getElementById(id);
  let person = null, caps = {}, epoch = 0, sequence = 0;
  function reset() {
    epoch++; sequence++; person = null; caps = {};
    el('hqMarketing').hidden = true;
    el('hqMarketingNav').hidden = true;
    for (const id of ['marketingCampaign', 'marketingReporting', 'marketingStatus', 'marketingReportStatus']) el(id).replaceChildren();
  }
  function configure(next, available) {
    if (person && (person.user_id !== next.user_id || person.seat !== next.seat)) reset();
    person = next; caps = available;
    el('hqMarketingNav').hidden = !person.workspaces.includes('marketing');
    el('marketingCalendar').hidden = !caps.calendar;
    el('marketingTasks').hidden = !caps.tasks;
  }
  function leave() { sequence++; }
  async function open() {
    if (!person || !person.workspaces.includes('marketing')) return;
    const ticket = epoch, current = ++sequence;
    el('marketingStatus').textContent = 'Loading your campaign…';
    el('marketingCampaign').replaceChildren();
    if (caps.reporting) NaviWorkspace.open('reporting', {inline:true});
    else el('marketingReporting').textContent = 'Daily reporting is not enabled on this workspace.';
    try {
      const data = await request('/api/staff/marketing');
      if (ticket !== epoch || current !== sequence || !person) return;
      renderMarketing(data, el('marketingCampaign'));
      const mine = NaviMarketingOrg.personForSeat(person.seat) || NaviMarketingOrg.personForCampaign(person.campaign);
      const role = mine?.role_id ? NaviMarketingOrg.role(mine.role_id) : NaviMarketingOrg.roleForSeat(person.seat);
      const orgNote = role
        ? ` · ${role.title}${role.id === 'cmo' ? ' over all marketing' : role.id === 'creative_content_lead' ? ' under Aiden' : ''}`
        : mine?.reports_to === 'hassan' ? ' · Creative & Content under Hassan Elsaleh'
          : mine?.reports_to === 'aiden' ? ' · Strategy & growth with Aiden (Adan)'
          : mine?.assistant_to === 'aiden' ? ' · Assistant to Adan (CMO)' : '';
      el('marketingStatus').textContent = `Campaign results updated · ${new Date(data.read_at).toLocaleString('en-US', {timeZone:'America/Chicago'})} Chicago${orgNote}.`;
    } catch (error) {
      if (ticket !== epoch || current !== sequence) return;
      if (error.status === 401 || error.status === 403) { failed(error); return; }
      el('marketingStatus').textContent = 'Campaign results are unavailable. Try Refresh.';
    }
  }
  el('marketingRefresh').addEventListener('click', open);
  el('marketingCalendar').addEventListener('click', () => el('hqCalendarNav').click());
  el('marketingTasks').addEventListener('click', () => el('hqHome').click());
  return {configure, reset, leave, open};
})();
