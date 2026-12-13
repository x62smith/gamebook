(() => {
  'use strict';

  const KEY = 'gamebook.v1';
  const BACKUP_KEY = 'gamebook.lastBackup';
  const VERSION = '1.0';
  const NONE = '__none';

  // Starting categories. Rename, reorder, add or delete any of these in the Categories tab.
  const SEED = [
    ['standup', 'Standup', [['wrestling', 'Wrestling'], ['judo', 'Judo'], ['grips', 'Grip fighting']]],
    ['guards', 'Guards', [['closed', 'Closed guard'], ['half', 'Half guard'], ['open', 'Open guard'], ['retention', 'Guard retention']]],
    ['passing', 'Passing', [['pressure', 'Pressure passing'], ['speed', 'Speed passing']]],
    ['top', 'Top control', [['side', 'Side control'], ['mount', 'Mount'], ['kob', 'Knee on belly']]],
    ['back', 'Back control', []],
    ['subs', 'Submissions', []],
    ['escapes', 'Escapes', []],
    ['scrambles', 'Scrambles', []]
  ];
  const seedCats = () => SEED.map(([id, name, subs]) => ({
    id: 'c-' + id, name, subs: subs.map(([sid, sn]) => ({ id: `s-${id}-${sid}`, name: sn }))
  }));

  // ---------- helpers ----------
  const $ = s => document.querySelector(s);
  function h(tag, props, ...kids) {
    const el = document.createElement(tag);
    if (props) for (const [k, v] of Object.entries(props)) {
      if (v == null || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
      else el.setAttribute(k, v === true ? '' : v);
    }
    for (const kid of kids.flat()) {
      if (kid == null || kid === false) continue;
      el.append(kid.nodeType ? kid : String(kid));
    }
    return el;
  }
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  function todayISO() {
    const d = new Date();
    d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
    return d.toISOString().slice(0, 10);
  }
  function fmtDay(iso) {
    const [y, m, d] = iso.split('-').map(Number);
    const o = { month: 'short', day: 'numeric' };
    if (y !== new Date().getFullYear()) o.year = 'numeric';
    return new Date(y, m - 1, d).toLocaleDateString(undefined, o);
  }
  const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
  const clean = s => String(s == null ? '' : s).replace(/\s+$/g, '');
  const empty = (title, text, btn) => h('div', { class: 'empty' }, h('b', null, title), text, btn || null);

  let toastTimer;
  function toast(msg) {
    const t = $('#toast');
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove('show'), 1900);
  }

  // ---------- storage ----------
  function load() {
    try {
      const s = JSON.parse(localStorage.getItem(KEY));
      if (s && Array.isArray(s.cats) && Array.isArray(s.games)) {
        s.games.forEach(g => { if (!Array.isArray(g.notes)) g.notes = []; if (!Array.isArray(g.links)) g.links = []; });
        return s;
      }
    } catch (e) { /* fall through */ }
    return { cats: seedCats(), games: [] };
  }
  function save() {
    try { localStorage.setItem(KEY, JSON.stringify(state)); }
    catch (e) { toast('Could not save. Storage may be full.'); }
  }
  let state = load();

  // ---------- lookups ----------
  const catById = id => state.cats.find(c => c.id === id) || null;
  const getGame = id => state.games.find(g => g.id === id) || null;
  const gcat = g => (catById(g.cat) ? g.cat : NONE);
  function gsub(g) {
    const c = catById(g.cat);
    return c && c.subs.some(s => s.id === g.sub) ? g.sub : null;
  }
  function crumb(g) {
    const c = catById(g.cat);
    if (!c) return 'Uncategorized';
    const sid = gsub(g);
    const s = sid ? c.subs.find(x => x.id === sid) : null;
    return s ? `${c.name} › ${s.name}` : c.name;
  }
  const byName = (a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });

  // ---------- navigation ----------
  let view = 'library', gameId = null, editingId = null, draft = {}, editLinks = [];
  let filter = { cat: null, sub: null };
  let libScroll = 0;

  const TAB_OF = () => ({ library: 'library', detail: 'library', edit: editingId ? 'library' : 'new', cats: 'cats', backup: 'backup' })[view];
  const TITLES = { library: 'Games', detail: 'Game', cats: 'Categories', backup: 'Backup' };

  function go(v) {
    if (view === 'library') libScroll = window.scrollY;
    view = v;
    document.querySelectorAll('.view').forEach(el => el.classList.toggle('active', el.id === 'view-' + v));
    document.querySelectorAll('.tabbar button').forEach(b => b.classList.toggle('active', b.dataset.tab === TAB_OF()));
    $('#title').textContent = v === 'edit' ? (editingId ? 'Edit game' : 'New game') : TITLES[v];
    const hasBack = v === 'detail' || (v === 'edit' && editingId);
    $('#backBtn').hidden = !hasBack;
    $('.topbar').classList.toggle('has-back', !!hasBack);
    $('#topAction').hidden = v !== 'detail';
    ({ library: renderLibrary, detail: renderDetail, edit: renderEdit, cats: renderCats, backup: renderBackup })[v]();
    window.scrollTo(0, v === 'library' ? libScroll : 0);
  }

  $('#backBtn').addEventListener('click', () => {
    if (view === 'edit' && editingId) { gameId = editingId; go('detail'); } else go('library');
  });
  $('#topAction').addEventListener('click', () => { if (view === 'detail') startEdit(gameId); });
  document.querySelectorAll('.tabbar button').forEach(b => b.addEventListener('click', () => {
    const t = b.dataset.tab;
    if (t === 'new') startNew();
    else go(t);
  }));

  function startNew() {
    editingId = null;
    draft = {
      cat: filter.cat && filter.cat !== NONE ? filter.cat : null,
      sub: filter.sub && filter.sub !== NONE ? filter.sub : null
    };
    go('edit');
  }
  function startEdit(id) { editingId = id; go('edit'); }
  function openGame(id) { gameId = id; go('detail'); }

  // ---------- library ----------
  function chip(label, on, fn, n) {
    return h('button', { type: 'button', class: 'chip' + (on ? ' on' : ''), onclick: fn },
      label, n != null ? h('span', { class: 'n' }, n) : null);
  }
  function centerActive(box) {
    const el = box.querySelector('.chip.on');
    if (el) box.scrollLeft = el.offsetLeft - box.clientWidth / 2 + el.clientWidth / 2;
  }

  function renderLibrary() {
    if (filter.cat && filter.cat !== NONE && !catById(filter.cat)) filter = { cat: null, sub: null };
    const cat = catById(filter.cat);
    if (filter.sub && filter.sub !== NONE && !(cat && cat.subs.some(s => s.id === filter.sub))) filter.sub = null;

    // Category chips
    const counts = {};
    state.games.forEach(g => { const k = gcat(g); counts[k] = (counts[k] || 0) + 1; });
    const set = (c, s) => () => { filter = { cat: c, sub: s }; renderLibrary(); };
    const cc = [chip('All', !filter.cat, set(null, null), state.games.length)];
    state.cats.forEach(c => cc.push(chip(c.name, filter.cat === c.id, set(c.id, null), counts[c.id] || 0)));
    if (counts[NONE]) cc.push(chip('Other', filter.cat === NONE, set(NONE, null), counts[NONE]));
    const catBox = $('#catChips');
    catBox.replaceChildren(...cc);
    centerActive(catBox);

    // Subcategory chips
    const subBox = $('#subChips');
    if (cat && cat.subs.length) {
      const inCat = state.games.filter(g => gcat(g) === cat.id);
      const sc = {};
      inCat.forEach(g => { const k = gsub(g) || NONE; sc[k] = (sc[k] || 0) + 1; });
      const sub = [chip(`All ${cat.name}`, !filter.sub, set(cat.id, null), inCat.length)];
      cat.subs.forEach(s => sub.push(chip(s.name, filter.sub === s.id, set(cat.id, s.id), sc[s.id] || 0)));
      if (sc[NONE]) sub.push(chip('General', filter.sub === NONE, set(cat.id, NONE), sc[NONE]));
      subBox.replaceChildren(...sub);
      subBox.hidden = false;
      centerActive(subBox);
    } else {
      subBox.replaceChildren();
      subBox.hidden = true;
    }

    // List
    const root = $('#gameList');
    root.replaceChildren();
    if (!state.games.length) {
      return root.append(empty('No games yet', 'Add your first constraint-led game to start your library.',
        h('button', { type: 'button', class: 'primary', onclick: startNew }, 'Add a game')));
    }
    const q = $('#search').value.trim().toLowerCase();
    const list = state.games.filter(g => {
      if (filter.cat && gcat(g) !== filter.cat) return false;
      if (filter.sub && (filter.sub === NONE ? gsub(g) !== null : gsub(g) !== filter.sub)) return false;
      if (q) {
        const hay = [g.name, g.desc, g.constraints, g.goal, g.coaching, crumb(g), ...g.notes.map(n => n.text)].join(' ').toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
    if (!list.length) return root.append(empty('Nothing here', q ? 'No games match your search.' : 'No games in this category yet.'));

    const groups = [];
    if (filter.cat && filter.sub) groups.push({ title: null, items: list });
    else if (filter.cat === NONE) groups.push({ title: null, items: list });
    else if (cat) {
      if (cat.subs.length) {
        cat.subs.forEach(s => groups.push({ title: s.name, items: list.filter(g => gsub(g) === s.id) }));
        groups.push({ title: 'General', items: list.filter(g => gsub(g) === null) });
      } else groups.push({ title: null, items: list });
    } else {
      state.cats.forEach(c => groups.push({ title: c.name, items: list.filter(g => gcat(g) === c.id) }));
      groups.push({ title: 'Other', items: list.filter(g => gcat(g) === NONE) });
    }
    groups.forEach(gr => {
      if (!gr.items.length) return;
      if (gr.title) root.append(h('div', { class: 'group-head' }, h('span', null, gr.title), h('span', { class: 'c' }, gr.items.length)));
      gr.items.sort(byName).forEach(g => root.append(gameCard(g)));
    });
  }

  function gameCard(g) {
    const snip = g.desc || g.constraints || g.goal || g.coaching || '';
    return h('button', { type: 'button', class: 'game', onclick: () => openGame(g.id) },
      h('div', { class: 'game-top' },
        h('span', { class: 'game-name' }, g.name),
        g.notes.length ? h('span', { class: 'pill' }, plural(g.notes.length, 'note')) : null),
      h('div', { class: 'crumb' }, crumb(g)),
      snip ? h('div', { class: 'snip' }, snip) : null);
  }
  $('#search').addEventListener('input', renderLibrary);

  // ---------- detail ----------
  function block(label, text) {
    return text ? h('div', { class: 'block' }, h('div', { class: 'label' }, label), h('div', { class: 'text' }, text)) : null;
  }

  function renderDetail() {
    const g = getGame(gameId);
    if (!g) return go('library');
    const hasAny = g.desc || g.constraints || g.goal || g.coaching;
    const noteInput = h('textarea', { id: 'noteInput', rows: '2', placeholder: 'What needs to change? What did you notice?' });
    noteInput.addEventListener('input', () => autosize(noteInput));
    const addNote = () => {
      const text = noteInput.value.trim();
      if (!text) return toast('Write a note first');
      g.notes.push({ id: uid(), ts: Date.now(), date: todayISO(), text });
      g.updated = Date.now();
      save();
      const y = window.scrollY;
      renderDetail();
      window.scrollTo(0, y);
      toast('Note added');
    };

    const notes = g.notes.slice().sort((a, b) => b.ts - a.ts).map(n =>
      h('div', { class: 'card note' },
        h('div', { class: 'note-head' },
          h('span', { class: 'note-date' }, fmtDay(n.date)),
          h('button', {
            type: 'button', class: 'icon-btn', 'aria-label': 'Delete note',
            onclick: () => {
              if (!confirm('Delete this note?')) return;
              g.notes = g.notes.filter(x => x.id !== n.id);
              save();
              const y = window.scrollY; renderDetail(); window.scrollTo(0, y);
            }
          }, '×')),
        h('div', { class: 'text' }, n.text)));

    $('#detailBody').replaceChildren(
      h('div', { class: 'crumb big' }, crumb(g)),
      h('h2', { class: 'gname' }, g.name),
      h('div', { class: 'meta' }, `Updated ${fmtDay(new Date(g.updated || g.created || Date.now()).toLocaleDateString('en-CA'))}`),
      hasAny
        ? h('div', { class: 'card blocks' },
            block('Setup / description', g.desc), block('Constraints & rules', g.constraints),
            block('Goal & scoring', g.goal), block('Coaching points & variations', g.coaching))
        : h('div', { class: 'card muted-card' }, 'No details yet. Tap Edit to add the setup, constraints and goal.'),

      ...connections(g),

      h('div', { class: 'section-title' }, 'Changes & notes'),
      h('div', { class: 'card note-add' }, noteInput,
        h('button', { type: 'button', class: 'primary', onclick: addNote }, 'Add note')),
      ...(notes.length ? notes : [h('div', { class: 'hint' }, 'Add a note after class about what to change next time.')]),

      h('div', { class: 'actions' },
        h('button', { type: 'button', class: 'secondary', onclick: () => duplicate(g) }, 'Duplicate as a new variation'),
        h('button', { type: 'button', class: 'secondary', onclick: () => shareGame(g) }, 'Share as text'))
    );
  }

  function connections(g) {
    const out = g.links.map(getGame).filter(Boolean);
    const into = state.games.filter(x => x.id !== g.id && x.links.includes(g.id)).sort(byName);
    if (!out.length && !into.length) return [];

    const row = t => h('button', { type: 'button', class: 'link-row', onclick: () => openGame(t.id) },
      h('div', { class: 'lr-main' }, h('span', { class: 'lr-name' }, t.name), h('span', { class: 'crumb' }, crumb(t))),
      h('span', { class: 'chev' }, '›'));

    // Full chain of what each game leads to, with loop protection.
    const MAX_DEPTH = 8;
    function node(id, depth, path) {
      const t = getGame(id);
      if (!t) return null;
      const loops = path.includes(id);
      const kids = !loops && depth < MAX_DEPTH
        ? t.links.map(l => node(l, depth + 1, path.concat(id))).filter(Boolean) : [];
      return h('div', { class: 'flow-node' },
        h('button', { type: 'button', class: 'flow-btn' + (loops ? ' cyc' : ''), onclick: () => openGame(id) },
          h('span', { class: 'arrow' }, '→'), h('span', null, t.name, loops ? ' (loops back)' : '')),
        kids.length ? h('div', { class: 'flow-kids' }, kids) : null);
    }

    const parts = [h('div', { class: 'section-title' }, 'Connections')];
    if (into.length) parts.push(h('div', { class: 'conn-label' }, 'Comes from'), h('div', { class: 'card list' }, into.map(row)));
    if (out.length) parts.push(h('div', { class: 'conn-label' }, 'Leads to'), h('div', { class: 'card list' }, out.map(row)));
    if (out.some(t => t.links.length)) {
      parts.push(h('div', { class: 'conn-label' }, 'Full flow'),
        h('div', { class: 'card flow' },
          h('div', { class: 'flow-root' }, g.name),
          h('div', { class: 'flow-kids top' }, out.map(t => node(t.id, 1, [g.id])).filter(Boolean))));
    }
    return parts;
  }

  function duplicate(g) {
    const copy = {
      id: uid(), created: Date.now(), updated: Date.now(), notes: [],
      name: g.name + ' (copy)', cat: g.cat, sub: g.sub,
      desc: g.desc, constraints: g.constraints, goal: g.goal, coaching: g.coaching, links: g.links.slice()
    };
    state.games.push(copy); save();
    toast('Duplicated');
    startEdit(copy.id);
  }

  function gameToText(g, withNotes) {
    const parts = [g.name, crumb(g)];
    const sec = (l, t) => { if (t) parts.push('', l.toUpperCase(), t); };
    sec('Setup / description', g.desc);
    sec('Constraints & rules', g.constraints);
    sec('Goal & scoring', g.goal);
    sec('Coaching points & variations', g.coaching);
    sec('Leads to', g.links.map(getGame).filter(Boolean).map(t => t.name).join(', '));
    if (withNotes && g.notes.length) {
      parts.push('', 'NOTES');
      g.notes.slice().sort((a, b) => a.ts - b.ts).forEach(n => parts.push(`- ${fmtDay(n.date)}: ${n.text}`));
    }
    return parts.join('\n');
  }

  async function shareGame(g) {
    const text = gameToText(g, false);
    if (navigator.share) {
      try { await navigator.share({ title: g.name, text }); return; }
      catch (e) { if (e.name === 'AbortError') return; }
    }
    try { await navigator.clipboard.writeText(text); toast('Copied to clipboard'); }
    catch (e) { toast('Sharing is not available here'); }
  }

  // ---------- new / edit ----------
  function autosize(el) {
    el.style.height = 'auto';
    el.style.height = el.scrollHeight + 2 + 'px';
  }
  ['#fDesc', '#fCons', '#fGoal', '#fCoach'].forEach(s => $(s).addEventListener('input', e => autosize(e.target)));

  function fillCat(cat, sub) {
    const sel = $('#fCat');
    sel.replaceChildren(h('option', { value: '' }, 'No category'), ...state.cats.map(c => h('option', { value: c.id }, c.name)));
    sel.value = catById(cat) ? cat : '';
    fillSub(sub);
  }
  function fillSub(sub) {
    const c = catById($('#fCat').value);
    const wrap = $('#subWrap'), sel = $('#fSub');
    if (!c || !c.subs.length) { wrap.hidden = true; sel.replaceChildren(); return; }
    wrap.hidden = false;
    sel.replaceChildren(h('option', { value: '' }, 'No subcategory'), ...c.subs.map(s => h('option', { value: s.id }, s.name)));
    sel.value = c.subs.some(s => s.id === sub) ? sub : '';
  }
  $('#fCat').addEventListener('change', () => fillSub(null));

  function renderLinkEditor() {
    editLinks = editLinks.filter(id => getGame(id));
    $('#linkChips').replaceChildren(...editLinks.map(id => {
      const t = getGame(id);
      return h('span', { class: 'link-chip' }, t.name,
        h('button', {
          type: 'button', 'aria-label': `Remove ${t.name}`,
          onclick: () => { editLinks = editLinks.filter(x => x !== id); renderLinkEditor(); }
        }, '×'));
    }));
    const sel = $('#fLinkAdd');
    const avail = state.games.filter(g => g.id !== editingId && !editLinks.includes(g.id));
    const others = state.games.length - (editingId ? 1 : 0);
    sel.replaceChildren(h('option', { value: '' },
      avail.length ? 'Add a connection…' : others ? 'All games connected' : 'Save more games to connect them'));
    [...state.cats.map(c => [c.name, c.id]), ['Other', NONE]].forEach(([label, cid]) => {
      const items = avail.filter(g => gcat(g) === cid).sort(byName);
      if (!items.length) return;
      const og = h('optgroup', { label });
      items.forEach(g => og.append(h('option', { value: g.id }, g.name)));
      sel.append(og);
    });
    sel.value = '';
    sel.disabled = !avail.length;
  }
  $('#fLinkAdd').addEventListener('change', e => {
    if (e.target.value) { editLinks.push(e.target.value); renderLinkEditor(); }
  });

  function renderEdit() {
    const g = editingId ? getGame(editingId) : draft;
    if (editingId && !g) return go('library');
    $('#fName').value = g.name || '';
    $('#fDesc').value = g.desc || '';
    $('#fCons').value = g.constraints || '';
    $('#fGoal').value = g.goal || '';
    $('#fCoach').value = g.coaching || '';
    fillCat(g.cat, g.sub);
    editLinks = (g.links || []).slice();
    renderLinkEditor();
    $('#deleteBtn').hidden = !editingId;
    $('#saveBtn').textContent = editingId ? 'Save changes' : 'Save game';
    ['#fDesc', '#fCons', '#fGoal', '#fCoach'].forEach(s => autosize($(s)));
  }

  $('#editForm').addEventListener('submit', ev => {
    ev.preventDefault();
    const data = {
      name: $('#fName').value.trim().replace(/\s+/g, ' '),
      cat: $('#fCat').value || null,
      sub: $('#fSub').value || null,
      desc: clean($('#fDesc').value.trim()),
      constraints: clean($('#fCons').value.trim()),
      goal: clean($('#fGoal').value.trim()),
      coaching: clean($('#fCoach').value.trim()),
      links: editLinks.filter(id => getGame(id) && id !== editingId)
    };
    if (!data.name) { toast('Give the game a name'); $('#fName').focus(); return; }
    if (editingId) {
      Object.assign(getGame(editingId), data, { updated: Date.now() });
      gameId = editingId;
    } else {
      const g = Object.assign({ id: uid(), created: Date.now(), updated: Date.now(), notes: [] }, data);
      state.games.push(g);
      gameId = g.id;
    }
    save();
    document.activeElement && document.activeElement.blur();
    toast('Saved');
    editingId = null;
    go('detail');
  });

  $('#deleteBtn').addEventListener('click', () => {
    const g = getGame(editingId);
    if (!g || !confirm(`Delete "${g.name}" and its notes? This can't be undone.`)) return;
    state.games = state.games.filter(x => x.id !== g.id);
    state.games.forEach(x => { x.links = x.links.filter(id => id !== g.id); });
    save(); editingId = null; gameId = null;
    toast('Game deleted');
    go('library');
  });

  // ---------- categories ----------
  function move(arr, i, d) {
    const j = i + d;
    if (j < 0 || j >= arr.length) return;
    [arr[i], arr[j]] = [arr[j], arr[i]];
    save(); renderCats();
  }

  function row(name, count, i, len, top, rename, del, arr) {
    const input = h('input', { class: 'name-input', type: 'text', value: name, 'aria-label': 'Name', autocapitalize: 'words', enterkeyhint: 'done' });
    input.addEventListener('change', () => {
      const v = input.value.trim().replace(/\s+/g, ' ');
      if (!v) { input.value = name; return; }
      rename(v); name = v; save(); toast('Renamed');
    });
    input.addEventListener('keydown', e => { if (e.key === 'Enter') input.blur(); });
    return h('div', { class: 'cat-row' + (top ? ' top' : '') },
      input,
      h('span', { class: 'count' }, count ? plural(count, 'game') : ''),
      h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Move up', disabled: i === 0, onclick: () => move(arr, i, -1) }, '↑'),
      h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Move down', disabled: i === len - 1, onclick: () => move(arr, i, 1) }, '↓'),
      h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Delete', onclick: del }, '×'));
  }

  function delCat(c) {
    const n = state.games.filter(g => g.cat === c.id).length;
    const msg = n ? `Delete "${c.name}"? Its ${plural(n, 'game')} will move to Other.` : `Delete "${c.name}"?`;
    if (!confirm(msg)) return;
    state.cats = state.cats.filter(x => x.id !== c.id);
    state.games.forEach(g => { if (g.cat === c.id) { g.cat = null; g.sub = null; } });
    save(); renderCats();
  }
  function delSub(c, s) {
    const n = state.games.filter(g => g.cat === c.id && g.sub === s.id).length;
    const msg = n ? `Delete "${s.name}"? Its ${plural(n, 'game')} stay in ${c.name}.` : `Delete "${s.name}"?`;
    if (!confirm(msg)) return;
    c.subs = c.subs.filter(x => x.id !== s.id);
    state.games.forEach(g => { if (g.cat === c.id && g.sub === s.id) g.sub = null; });
    save(); renderCats();
  }

  function renderCats() {
    const root = $('#catList');
    root.replaceChildren();
    if (!state.cats.length) root.append(empty('No categories', 'Add your first one below.'));
    state.cats.forEach((c, i) => {
      const nGames = state.games.filter(g => g.cat === c.id).length;
      const subInput = h('input', { placeholder: `Add a subcategory to ${c.name}`, autocapitalize: 'words', enterkeyhint: 'done' });
      const addSub = h('form', {
        class: 'inline-add',
        onsubmit: ev => {
          ev.preventDefault();
          const v = subInput.value.trim().replace(/\s+/g, ' ');
          if (!v) return;
          if (c.subs.some(s => s.name.toLowerCase() === v.toLowerCase())) return toast('Already in the list');
          c.subs.push({ id: uid(), name: v });
          save(); renderCats();
        }
      }, subInput, h('button', { type: 'submit', class: 'small-btn' }, 'Add'));

      root.append(h('div', { class: 'card cat' },
        row(c.name, nGames, i, state.cats.length, true, v => { c.name = v; }, () => delCat(c), state.cats),
        ...c.subs.map((s, j) => row(s.name, state.games.filter(g => g.cat === c.id && g.sub === s.id).length,
          j, c.subs.length, false, v => { s.name = v; }, () => delSub(c, s), c.subs)),
        addSub));
    });
  }

  $('#addCatForm').addEventListener('submit', ev => {
    ev.preventDefault();
    const v = $('#newCat').value.trim().replace(/\s+/g, ' ');
    if (!v) return;
    if (state.cats.some(c => c.name.toLowerCase() === v.toLowerCase())) return toast('Already in the list');
    state.cats.push({ id: uid(), name: v, subs: [] });
    save(); $('#newCat').value = ''; renderCats();
    toast('Category added');
  });

  // ---------- backup ----------
  function renderBackup() {
    const last = localStorage.getItem(BACKUP_KEY);
    const nNotes = state.games.reduce((n, g) => n + g.notes.length, 0);
    $('#backupInfo').textContent = !state.games.length
      ? 'Nothing to back up yet.'
      : last
        ? `${plural(state.games.length, 'game')}, ${plural(nNotes, 'note')}. Last backup: ${new Date(Number(last)).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}`
        : `${plural(state.games.length, 'game')}, ${plural(nNotes, 'note')}. No backup yet.`;
    $('#about').textContent = `Game Book ${VERSION}. Stored on this device.`;
  }

  async function shareFile(name, text, type) {
    const file = new File([text], name, { type });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      try { await navigator.share({ files: [file] }); return true; }
      catch (e) { if (e.name === 'AbortError') return false; }
    }
    const url = URL.createObjectURL(file);
    const a = h('a', { href: url, download: name });
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
    return true;
  }

  $('#exportJson').addEventListener('click', async () => {
    if (!state.games.length) return toast('Nothing to back up yet');
    const payload = JSON.stringify({ app: 'gamebook', version: VERSION, exported: new Date().toISOString(), ...state }, null, 2);
    if (await shareFile(`gamebook-backup-${todayISO()}.json`, payload, 'application/json')) {
      localStorage.setItem(BACKUP_KEY, String(Date.now()));
      renderBackup();
    }
  });

  $('#exportText').addEventListener('click', () => {
    if (!state.games.length) return toast('Nothing to export yet');
    const sorted = state.games.slice().sort((a, b) => {
      const ia = state.cats.findIndex(c => c.id === a.cat), ib = state.cats.findIndex(c => c.id === b.cat);
      return (ia < 0 ? 999 : ia) - (ib < 0 ? 999 : ib) || byName(a, b);
    });
    const text = sorted.map(g => gameToText(g, true)).join('\n\n' + '-'.repeat(32) + '\n\n');
    shareFile(`gamebook-${todayISO()}.txt`, text, 'text/plain');
  });

  function cleanGame(b) {
    return {
      id: String(b.id), name: String(b.name),
      cat: b.cat || null, sub: b.sub || null,
      desc: clean(b.desc), constraints: clean(b.constraints), goal: clean(b.goal), coaching: clean(b.coaching),
      links: (Array.isArray(b.links) ? b.links : []).filter(Boolean).map(String),
      created: Number(b.created) || Date.now(), updated: Number(b.updated) || Number(b.created) || 0,
      notes: (Array.isArray(b.notes) ? b.notes : []).filter(n => n && n.text).map(n => ({
        id: String(n.id || uid()), ts: Number(n.ts) || 0, date: /^\d{4}-\d{2}-\d{2}$/.test(n.date) ? n.date : todayISO(), text: String(n.text)
      }))
    };
  }

  $('#importBtn').addEventListener('click', () => $('#importFile').click());
  $('#importFile').addEventListener('change', async ev => {
    const file = ev.target.files[0];
    ev.target.value = '';
    if (!file) return;
    try {
      const data = JSON.parse(await file.text());
      if (!data || !Array.isArray(data.games) || !Array.isArray(data.cats)) throw new Error('bad file');
      data.cats.forEach(bc => {
        if (!bc || !bc.id || !bc.name) return;
        const subs = (Array.isArray(bc.subs) ? bc.subs : []).filter(s => s && s.id && s.name).map(s => ({ id: String(s.id), name: String(s.name) }));
        const lc = catById(bc.id);
        if (!lc) state.cats.push({ id: String(bc.id), name: String(bc.name), subs });
        else subs.forEach(s => { if (!lc.subs.some(x => x.id === s.id)) lc.subs.push(s); });
      });
      let added = 0, updated = 0;
      data.games.forEach(bg => {
        if (!bg || !bg.id || !bg.name) return;
        const g = cleanGame(bg), lg = getGame(g.id);
        if (!lg) { state.games.push(g); added++; }
        else if (g.updated > (lg.updated || 0)) { Object.assign(lg, g); updated++; }
      });
      save(); renderBackup();
      toast(added || updated ? `Restored ${plural(added + updated, 'game')}` : 'Everything was already here');
    } catch (e) {
      toast("That doesn't look like a Game Book backup");
    }
  });

  $('#wipe').addEventListener('click', () => {
    if (!state.games.length) return toast('Nothing to delete');
    if (!confirm(`Delete all ${plural(state.games.length, 'game')} and their notes? This can't be undone. Save a backup first if you might want them.`)) return;
    state.games = []; save(); renderBackup(); toast('All games deleted');
  });

  // ---------- start ----------
  go('library');
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
  if ('serviceWorker' in navigator) window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
})();
