/* Department preview board: agents and people post work; author approves publish. */
'use strict';
const NaviPreviewBoard = (() => {
  const el = id => document.getElementById(id);
  const labels = {board: 'Leadership', development: 'Engineering', marketing: 'Marketing', data: 'Data'};
  const node = (tag, value, className) => {
    const item = document.createElement(tag);
    item.textContent = value;
    if (className) item.className = className;
    return item;
  };
  let person = null, enabled = false, page = null, epoch = 0, sequence = 0, visible = false, busy = false;

  function reset() {
    epoch++; sequence++; person = null; enabled = false; page = null; visible = false; busy = false;
    el('hqPreviewBoardNav').hidden = true;
    el('hqPreviewBoard').hidden = true;
    for (const id of ['previewBoardStatus', 'previewBoardCoverage', 'previewBoardList']) el(id).replaceChildren();
    el('previewBoardForm')?.reset();
    el('previewBoardRefresh').disabled = false;
  }
  function configure(next, available) {
    if (person && person.user_id !== next.user_id) reset();
    person = next; enabled = available === true;
    el('hqPreviewBoardNav').hidden = !enabled;
    if (!enabled) reset();
  }
  function leave() { visible = false; sequence++; busy = false; el('previewBoardRefresh').disabled = false; }
  function valid(ticket, id, seq) { return ticket === epoch && person?.user_id === id && seq === sequence && visible; }

  function chicago(value) {
    return value ? new Date(value).toLocaleString('en-US', {timeZone: 'America/Chicago'}) + ' Chicago' : '';
  }

  function fillFilters() {
    if (!page) return;
    const department = el('previewBoardDepartment');
    const status = el('previewBoardStatusFilter');
    const selectedDept = department.value;
    const selectedStatus = status.value;
    department.replaceChildren(node('option', 'All my departments'));
    department.firstChild.value = '';
    for (const key of page.departments) {
      const option = node('option', labels[key] || key);
      option.value = key;
      department.append(option);
    }
    if (!selectedDept || page.departments.includes(selectedDept)) department.value = selectedDept;
    status.value = selectedStatus || 'all';
    const formDept = el('previewBoardForm').elements.department;
    const keep = formDept.value;
    formDept.replaceChildren(...page.departments.map(key => {
      const option = node('option', labels[key] || key);
      option.value = key;
      return option;
    }));
    if (page.departments.includes(keep)) formDept.value = keep;
    else if (page.departments[0]) formDept.value = page.departments[0];
  }

  function render() {
    const root = el('previewBoardList');
    root.replaceChildren();
    if (!page) return;
    fillFilters();
    if (!page.items.length) {
      const empty = node('div', '', 'empty-state empty-state-guide');
      empty.append(
        node('p', 'No items on this board yet.'),
        node('p', 'Post completed work below as preview, or connect an agent so it can ingest finished tasks. Items stay preview until you approve publish — nothing is invented or auto-published.'),
      );
      const actions = node('div', '', 'toolbar');
      const post = node('button', 'Post completed work');
      post.type = 'button';
      post.addEventListener('click', () => { el('previewBoardComposer').open = true; el('previewBoardForm').elements.title.focus(); });
      const connect = node('button', 'Connect an agent');
      connect.type = 'button';
      connect.addEventListener('click', () => el('hqAgentConnectNav').click());
      actions.append(post, connect);
      empty.append(actions);
      root.append(empty);
      return;
    }
    for (const row of page.items) {
      const article = node('article', '', `task-card preview-item preview-${row.status}`);
      const badge = node('span', row.status === 'published' ? 'Published' : 'Preview', `preview-badge preview-badge-${row.status}`);
      const heading = node('h3', row.title);
      heading.prepend(badge);
      article.append(
        heading,
        node('p', `${labels[row.department] || row.department} · ${row.author_name} · ${row.role_title}`, 'task-meta'),
        node('p', row.body || 'No details.', 'hq-plain-text'),
      );
      if (row.link) {
        const link = node('a', 'Open linked work');
        link.href = row.link;
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
        article.append(link);
      }
      article.append(node('p', `${row.source}${row.provider ? ` · ${row.provider}` : ''} · Updated ${chicago(row.updated_at)}`, 'task-meta'));
      if (row.published_at) article.append(node('p', `Published ${chicago(row.published_at)}`, 'task-meta'));
      const actions = node('div', '', 'toolbar');
      if (row.can_publish) {
        const publish = node('button', 'Approve publish');
        publish.type = 'button';
        publish.disabled = busy;
        publish.addEventListener('click', () => act(row.id, 'publish'));
        actions.append(publish);
      }
      if (row.can_unpublish) {
        const unpublish = node('button', 'Move back to preview');
        unpublish.type = 'button';
        unpublish.disabled = busy;
        unpublish.addEventListener('click', () => act(row.id, 'unpublish'));
        actions.append(unpublish);
      }
      if (row.can_remove) {
        const remove = node('button', 'Remove');
        remove.type = 'button';
        remove.disabled = busy;
        remove.addEventListener('click', () => act(row.id, 'remove'));
        actions.append(remove);
      }
      if (actions.childNodes.length) article.append(actions);
      root.append(article);
    }
  }

  function query() {
    const params = new URLSearchParams();
    const department = el('previewBoardDepartment').value;
    const status = el('previewBoardStatusFilter').value || 'all';
    if (department) params.set('department', department);
    if (status) params.set('status', status);
    params.set('limit', '50');
    return `/api/staff/hq/preview-board?${params}`;
  }

  async function load() {
    if (!person || !enabled) return;
    visible = true;
    const ticket = epoch, id = person.user_id, seq = ++sequence;
    el('previewBoardRefresh').disabled = true;
    el('previewBoardStatus').textContent = 'Loading department board…';
    try {
      const result = await request(query());
      if (!valid(ticket, id, seq)) return;
      page = result;
      el('previewBoardCoverage').textContent = `${page.coverage} Read ${chicago(page.read_at)}.`;
      el('previewBoardStatus').textContent = page.has_more
        ? 'Board updated. More items exist beyond this page.'
        : 'Board updated.';
      render();
    } catch (error) {
      if (!valid(ticket, id, seq)) return;
      page = null;
      el('previewBoardList').replaceChildren();
      el('previewBoardCoverage').replaceChildren();
      el('previewBoardStatus').textContent = error.message;
      if (error.status === 401 || error.status === 403) failed(error);
    } finally {
      if (valid(ticket, id, seq)) el('previewBoardRefresh').disabled = false;
    }
  }

  async function createItem(event) {
    event.preventDefault();
    if (!person || !enabled || busy) return;
    const form = event.currentTarget;
    const body = {
      title: String(form.elements.title.value || '').trim(),
      body: String(form.elements.body.value || '').trim(),
      department: form.elements.department.value,
      source: 'staff',
    };
    if (!body.title) {
      el('previewBoardStatus').textContent = 'Give the completed work a clear title.';
      return;
    }
    busy = true;
    const ticket = epoch, id = person.user_id;
    try {
      await request('/api/staff/hq/preview-board', {
        method: 'POST',
        headers: {'X-Navi-HQ': '1'},
        body: JSON.stringify(body),
      });
      if (ticket !== epoch || person?.user_id !== id || !visible) return;
      form.reset();
      fillFilters();
      el('previewBoardStatus').textContent = 'Posted as preview. Approve publish when ready.';
      busy = false;
      await load();
    } catch (error) {
      if (ticket === epoch && person?.user_id === id && visible) {
        el('previewBoardStatus').textContent = error.message;
        if (error.status === 401 || error.status === 403) failed(error);
      }
    } finally {
      if (ticket === epoch && person?.user_id === id) busy = false;
    }
  }

  async function act(itemId, action) {
    if (busy) return;
    if (action === 'remove' && !confirm('Remove this preview item?')) return;
    busy = true;
    const ticket = epoch, id = person.user_id;
    try {
      if (action === 'remove') {
        await request(`/api/staff/hq/preview-board/${encodeURIComponent(itemId)}`, {
          method: 'DELETE',
          headers: {'X-Navi-HQ': '1'},
          body: '{}',
        });
      } else {
        await request(`/api/staff/hq/preview-board/${encodeURIComponent(itemId)}/${action}`, {
          method: 'POST',
          headers: {'X-Navi-HQ': '1'},
          body: '{}',
        });
      }
      if (ticket !== epoch || person?.user_id !== id || !visible) return;
      el('previewBoardStatus').textContent = action === 'publish' ? 'Published for the department.' : action === 'unpublish' ? 'Moved back to preview.' : 'Removed.';
      busy = false;
      await load();
    } catch (error) {
      if (ticket === epoch && person?.user_id === id && visible) {
        el('previewBoardStatus').textContent = error.message;
        if (error.status === 401 || error.status === 403) failed(error);
      }
    } finally {
      if (ticket === epoch && person?.user_id === id) busy = false;
    }
  }

  el('previewBoardRefresh').addEventListener('click', () => { if (!busy) load(); });
  el('previewBoardOpenConnect').addEventListener('click', () => el('hqAgentConnectNav').click());
  el('previewBoardDepartment').addEventListener('change', () => { if (!busy) load(); });
  el('previewBoardStatusFilter').addEventListener('change', () => { if (!busy) load(); });
  el('previewBoardForm').addEventListener('submit', createItem);

  return {reset, configure, leave, load};
})();
