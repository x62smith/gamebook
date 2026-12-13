(() => {
  'use strict';

  const KEY = 'gamebook.v1';
  const BACKUP_KEY = 'gamebook.lastBackup';
  const VERSION = '1.0';
  const NONE = '__none';
  const LEVELS = [['easy', 'Easy'], ['intermediate', 'Intermediate'], ['advanced', 'Advanced']];
  const levelName = id => (LEVELS.find(l => l[0] === id) || [])[1] || '';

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
    pushChanges();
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
  let view = 'library', gameId = null, editingId = null, draft = {}, editLinks = [], editFrom = [], editLevel = '';
  // Where you are on the Games tab: the category list ('home'), one category ('cat'), or everything ('all').
  let lib = { mode: 'home', cat: null };
  let levelFilter = null;
  let libScroll = 0;

  const TAB_OF = () => ({ library: 'library', detail: 'library', edit: editingId ? 'library' : 'new', cats: 'cats', backup: 'backup' })[view];
  const TITLES = { library: 'Games', detail: 'Game', cats: 'Categories', backup: 'Sync & backup' };

  function go(v, opts) {
    if (view === 'library') libScroll = window.scrollY;
    if (opts && opts.top) libScroll = 0;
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
    if (view === 'edit' && editingId) { gameId = editingId; go('detail'); }
    else if (view === 'library') setLib('home');
    else go('library');
  });
  $('#topAction').addEventListener('click', () => { if (view === 'detail') startEdit(gameId); });
  document.querySelectorAll('.tabbar button').forEach(b => b.addEventListener('click', () => {
    const t = b.dataset.tab;
    if (t === 'new') startNew();
    else if (t === 'library' && view === 'library' && lib.mode !== 'home') setLib('home');
    else go(t);
  }));

  function startNew() {
    editingId = null;
    draft = {
      cat: lib.mode === 'cat' && lib.cat !== NONE ? lib.cat : null,
      sub: null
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
  function setLib(mode, cat) {
    lib = { mode, cat: cat || null };
    $('#search').value = '';
    go('library', { top: true });
  }
  function libTitle() {
    if (lib.mode === 'all') return 'All games';
    if (lib.mode === 'cat') return lib.cat === NONE ? 'Other' : (catById(lib.cat) || {}).name || 'Games';
    return 'Games';
  }

  function catRow(label, n, sub, onclick, extra) {
    return h('button', { type: 'button', class: 'cat-card' + (extra || '') + (n ? '' : ' zero'), onclick },
      h('div', { class: 'cc-main' }, h('span', { class: 'cc-name' }, label), sub ? h('span', { class: 'cc-sub' }, sub) : null),
      h('span', { class: 'cc-count' }, n),
      h('span', { class: 'chev' }, '›'));
  }

  function renderLibrary() {
    if (lib.mode === 'cat' && lib.cat !== NONE && !catById(lib.cat)) lib = { mode: 'home', cat: null };
    const cat = lib.mode === 'cat' ? catById(lib.cat) : null;

    // Header + search box follow where you are
    const deeper = lib.mode !== 'home';
    $('#title').textContent = libTitle();
    $('#backBtn').hidden = !deeper;
    $('.topbar').classList.toggle('has-back', deeper);
    $('#search').placeholder = lib.mode === 'cat' ? `Search in ${libTitle()}` : 'Search games and notes';

    // Level buttons (only shown once some game has a level)
    const lvBox = $('#lvlChips');
    if (state.games.some(g => g.level)) {
      lvBox.replaceChildren(
        chip('All levels', !levelFilter, () => { levelFilter = null; renderLibrary(); }),
        ...LEVELS.map(([id, label]) => {
          const b = chip(label, levelFilter === id, () => { levelFilter = levelFilter === id ? null : id; renderLibrary(); });
          b.classList.add('lv-' + id);
          b.prepend(h('span', { class: 'ldot ' + id }));
          return b;
        }));
      lvBox.hidden = false;
    } else { lvBox.replaceChildren(); lvBox.hidden = true; levelFilter = null; }

    const root = $('#gameList'), jump = $('#jumpChips');
    root.replaceChildren(); jump.replaceChildren(); jump.hidden = true;

    const q = $('#search').value.trim().toLowerCase();
    const levelOk = g => !levelFilter || g.level === levelFilter;
    const scope = state.games.filter(g => lib.mode !== 'cat' || gcat(g) === lib.cat);
    const textOk = g => !q || [g.name, g.desc, g.constraints, g.goal, g.coaching, crumb(g), ...g.notes.map(n => n.text)]
      .join(' ').toLowerCase().includes(q);
    const visible = scope.filter(g => levelOk(g) && textOk(g));
    const addBtn = label => h('button', { type: 'button', class: 'primary', onclick: startNew }, label);

    // Grouped game list, with quick-jump buttons when there are several headings
    const heads = {};
    function addGroups(groups, withJump) {
      const jumps = [];
      groups.forEach(gr => {
        if (!gr.items.length) return;
        if (gr.title) {
          const head = h('div', { class: 'group-head' }, h('span', null, gr.title), h('span', { class: 'c' }, gr.items.length));
          heads[gr.key] = head;
          root.append(head);
          jumps.push([gr.key, gr.title, gr.items.length]);
        }
        gr.items.sort(byName).forEach(g => root.append(gameCard(g)));
      });
      if (withJump && jumps.length >= 3) {
        jump.replaceChildren(...jumps.map(([key, title, n]) =>
          chip(title, false, () => heads[key].scrollIntoView({ behavior: 'smooth', block: 'start' }), n)));
        jump.hidden = false;
      }
    }
    const byCategory = items => [
      ...state.cats.map(c => ({ key: c.id, title: c.name, items: items.filter(g => gcat(g) === c.id) })),
      { key: NONE, title: 'Other', items: items.filter(g => gcat(g) === NONE) }
    ];
    const bySub = items => cat && cat.subs.length
      ? [...cat.subs.map(s => ({ key: s.id, title: s.name, items: items.filter(g => gsub(g) === s.id) })),
         { key: NONE, title: 'General', items: items.filter(g => gsub(g) === null) }]
      : [{ key: 'all', title: null, items }];

    // Searching: a flat, grouped list of matches (inside this category if you're in one)
    if (q) {
      if (!visible.length) return root.append(empty('No matches', 'Try a different search.'));
      return addGroups(lib.mode === 'cat' ? bySub(visible) : byCategory(visible), false);
    }

    if (lib.mode === 'home') {
      const counts = {};
      state.games.filter(levelOk).forEach(g => { const k = gcat(g); counts[k] = (counts[k] || 0) + 1; });
      const total = state.games.filter(levelOk).length;
      if (!state.games.length) {
        root.append(h('div', { class: 'card first-run' },
          h('div', { class: 'fr-title' }, 'No games yet'),
          h('div', { class: 'fr-text' }, 'Add your first game, then browse them by category here.'),
          addBtn('Add a game')));
      } else {
        root.append(catRow('All games', total, 'Everything in one list', () => setLib('all'), ' all'));
      }
      state.cats.forEach(c => root.append(catRow(c.name, counts[c.id] || 0,
        c.subs.map(s => s.name).join(' · '), () => setLib('cat', c.id))));
      if (counts[NONE]) root.append(catRow('Other', counts[NONE], 'No category', () => setLib('cat', NONE)));
      return;
    }

    if (lib.mode === 'all') {
      if (!visible.length) return root.append(empty('Nothing here', 'No games at this level.'));
      return addGroups(byCategory(visible), true);
    }

    // One category
    if (!scope.length) return root.append(empty('No games here yet', 'Add one to this category.', addBtn('Add a game here')));
    if (!visible.length) return root.append(empty('Nothing at this level here', 'Try another level.'));
    addGroups(bySub(visible), true);
  }

  function levelPill(g) {
    return g.level ? h('span', { class: 'lvl ' + g.level }, levelName(g.level)) : null;
  }

  function gameCard(g) {
    const snip = g.desc || g.constraints || g.goal || g.coaching || '';
    return h('button', { type: 'button', class: 'game' + (g.level ? ' lv-' + g.level : ''), onclick: () => openGame(g.id) },
      h('div', { class: 'game-top' },
        h('span', { class: 'game-name' }, g.name),
        g.notes.length ? h('span', { class: 'pill' }, plural(g.notes.length, 'note')) : null),
      h('div', { class: 'crumb-row' }, h('span', { class: 'crumb' }, crumb(g)), levelPill(g)),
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
      g.level ? h('div', { class: 'lvl-line' }, levelPill(g)) : null,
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

  // ---------- game picker: a checklist sheet for choosing several games at once ----------
  function pickGames({ title, selected, exclude }) {
    return new Promise(resolve => {
      const sheet = $('#picker'), list = $('#pickList'), search = $('#pickSearch');
      const pool = state.games.filter(g => !exclude.includes(g.id));
      const chosen = new Set(selected.filter(id => pool.some(g => g.id === id)));
      $('#pickTitle').textContent = title;
      search.value = '';

      function updateDone() { $('#pickDone').textContent = chosen.size ? `Done (${chosen.size})` : 'Done'; }
      function finish(result) {
        sheet.hidden = true;
        document.body.classList.remove('noscroll');
        $('#pickDone').onclick = $('#pickCancel').onclick = search.oninput = null;
        resolve(result);
      }
      function row(g) {
        const check = h('span', { class: 'check' });
        const btn = h('button', { type: 'button', class: 'pick-row' }, check,
          h('span', { class: 'pr-main' }, h('span', { class: 'lr-name' }, g.name), h('span', { class: 'crumb' }, crumb(g))), levelPill(g));
        const paint = () => { const on = chosen.has(g.id); btn.classList.toggle('on', on); check.textContent = on ? '✓' : ''; };
        btn.addEventListener('click', () => { chosen.has(g.id) ? chosen.delete(g.id) : chosen.add(g.id); paint(); updateDone(); });
        paint();
        return btn;
      }
      function draw() {
        const q = search.value.trim().toLowerCase();
        list.replaceChildren();
        if (!pool.length) { list.append(empty('No other games yet', 'Save more games first, then connect them.')); return; }
        let any = false;
        [...state.cats.map(c => [c.name, c.id]), ['Other', NONE]].forEach(([label, cid]) => {
          const items = pool.filter(g => gcat(g) === cid && (!q || `${g.name} ${crumb(g)}`.toLowerCase().includes(q))).sort(byName);
          if (!items.length) return;
          any = true;
          list.append(h('div', { class: 'group-head' }, h('span', null, label)));
          items.forEach(g => list.append(row(g)));
        });
        if (!any) list.append(empty('No matches', 'Try a different search.'));
      }

      $('#pickDone').onclick = () => finish([...chosen]);
      $('#pickCancel').onclick = () => finish(null);
      search.oninput = draw;
      updateDone(); draw();
      sheet.hidden = false;
      document.body.classList.add('noscroll');
      $('.sheet-body').scrollTop = 0;
    });
  }

  async function chooseLeadsTo(g) {
    const res = await pickGames({ title: 'Leads to', selected: g.links, exclude: [g.id] });
    if (!res) return;
    g.links = res; g.updated = Date.now();
    save(); const y = window.scrollY; renderDetail(); window.scrollTo(0, y);
    toast('Connections updated');
  }
  async function chooseComesFrom(g) {
    const cur = state.games.filter(x => x.id !== g.id && x.links.includes(g.id)).map(x => x.id);
    const res = await pickGames({ title: 'Games that lead here', selected: cur, exclude: [g.id] });
    if (!res) return;
    state.games.forEach(x => {
      if (x.id === g.id) return;
      const has = x.links.includes(g.id), want = res.includes(x.id);
      if (want && !has) { x.links.push(g.id); x.updated = Date.now(); }
      if (!want && has) { x.links = x.links.filter(id => id !== g.id); x.updated = Date.now(); }
    });
    save(); const y = window.scrollY; renderDetail(); window.scrollTo(0, y);
    toast('Connections updated');
  }

  function connections(g) {
    const out = g.links.map(getGame).filter(Boolean);
    const into = state.games.filter(x => x.id !== g.id && x.links.includes(g.id)).sort(byName);

    const row = (t, remove) => h('div', { class: 'link-row' },
      h('button', { type: 'button', class: 'lr-open', onclick: () => openGame(t.id) },
        h('div', { class: 'lr-main' }, h('span', { class: 'lr-name' }, t.name), h('span', { class: 'crumb' }, crumb(t))),
        levelPill(t),
        h('span', { class: 'chev' }, '›')),
      h('button', {
        type: 'button', class: 'icon-btn', 'aria-label': `Remove connection to ${t.name}`,
        onclick: () => { remove(); save(); const y = window.scrollY; renderDetail(); window.scrollTo(0, y); toast('Connection removed'); }
      }, '×'));

    const head = (label, btnText, fn, tone) => h('div', { class: 'conn-head ' + tone },
      h('span', null, label), h('button', { type: 'button', class: 'link', onclick: fn }, btnText));
    const block = (items, none, tone) => items.length ? h('div', { class: 'card list conn-' + tone }, items) : h('div', { class: 'conn-none' }, none);

    const parts = [
      h('div', { class: 'section-title' }, 'Connections'),
      head('Leads to', out.length ? 'Choose games' : '+ Choose games', () => chooseLeadsTo(g), 'out'),
      block(out.map(t => row(t, () => { g.links = g.links.filter(id => id !== t.id); g.updated = Date.now(); })), 'Not connected to any next game yet.', 'out'),
      head('Comes from', into.length ? 'Choose games' : '+ Choose games', () => chooseComesFrom(g), 'in'),
      block(into.map(t => row(t, () => { t.links = t.links.filter(id => id !== g.id); t.updated = Date.now(); })), 'No game leads here yet.', 'in')
    ];
    return parts;
  }

  function duplicate(g) {
    const copy = {
      id: uid(), created: Date.now(), updated: Date.now(), notes: [],
      name: g.name + ' (copy)', cat: g.cat, sub: g.sub,
      desc: g.desc, constraints: g.constraints, goal: g.goal, coaching: g.coaching, links: g.links.slice(), level: g.level || ''
    };
    state.games.push(copy); save();
    toast('Duplicated');
    startEdit(copy.id);
  }

  function gameToText(g, withNotes) {
    const parts = [g.name, crumb(g)];
    if (g.level) parts.push('Level: ' + levelName(g.level));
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

  function chipsFor(ids, tone, remove) {
    return ids.map(id => {
      const t = getGame(id);
      return h('span', { class: 'link-chip ' + tone }, t.name,
        h('button', { type: 'button', 'aria-label': `Remove ${t.name}`, onclick: () => remove(id) }, '×'));
    });
  }
  function renderLinkEditor() {
    editLinks = editLinks.filter(id => getGame(id) && id !== editingId);
    editFrom = editFrom.filter(id => getGame(id) && id !== editingId);
    $('#linkChips').replaceChildren(...chipsFor(editLinks, 'out', id => { editLinks = editLinks.filter(x => x !== id); renderLinkEditor(); }));
    $('#fromChips').replaceChildren(...chipsFor(editFrom, 'in', id => { editFrom = editFrom.filter(x => x !== id); renderLinkEditor(); }));
    const others = state.games.length - (editingId ? 1 : 0);
    const label = (list, none) => !others ? 'Save more games to connect them' : list.length ? 'Change connections…' : none;
    $('#linkPick').textContent = label(editLinks, 'Choose games…');
    $('#fromPick').textContent = label(editFrom, 'Choose games…');
    $('#linkPick').disabled = $('#fromPick').disabled = !others;
  }
  $('#linkPick').addEventListener('click', async () => {
    const res = await pickGames({ title: 'Leads to', selected: editLinks, exclude: editingId ? [editingId] : [] });
    if (res) { editLinks = res; renderLinkEditor(); }
  });
  $('#fromPick').addEventListener('click', async () => {
    const res = await pickGames({ title: 'Games that lead here', selected: editFrom, exclude: editingId ? [editingId] : [] });
    if (res) { editFrom = res; renderLinkEditor(); }
  });

  function renderLevelChips() {
    $('#levelChips').replaceChildren(...LEVELS.map(([id, label]) =>
      h('button', {
        type: 'button', class: `chip lv-${id}` + (editLevel === id ? ' on' : ''),
        onclick: () => { editLevel = editLevel === id ? '' : id; renderLevelChips(); }
      }, h('span', { class: 'ldot ' + id }), label)));
  }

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
    editLevel = LEVELS.some(l => l[0] === g.level) ? g.level : '';
    renderLevelChips();
    editFrom = editingId
      ? state.games.filter(x => x.id !== editingId && x.links.includes(editingId)).map(x => x.id)
      : [];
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
      level: editLevel || '',
      desc: clean($('#fDesc').value.trim()),
      constraints: clean($('#fCons').value.trim()),
      goal: clean($('#fGoal').value.trim()),
      coaching: clean($('#fCoach').value.trim()),
      links: editLinks.filter(id => getGame(id) && id !== editingId)
    };
    if (!data.name) { toast('Give the game a name'); $('#fName').focus(); return; }
    if (editingId && !getGame(editingId)) {
      toast('This game was removed on another device');
      editingId = null; go('library'); return;
    }
    if (editingId) {
      Object.assign(getGame(editingId), data, { updated: Date.now() });
      gameId = editingId;
    } else {
      const g = Object.assign({ id: uid(), created: Date.now(), updated: Date.now(), notes: [] }, data);
      state.games.push(g);
      gameId = g.id;
    }
    // "Comes from": make each ticked game lead here, and un-link any that were unticked.
    const want = new Set(editFrom.filter(id => getGame(id) && id !== gameId));
    state.games.forEach(x => {
      if (x.id === gameId) return;
      const has = x.links.includes(gameId), wants = want.has(x.id);
      if (wants && !has) { x.links.push(gameId); x.updated = Date.now(); }
      if (!wants && has) { x.links = x.links.filter(i => i !== gameId); x.updated = Date.now(); }
    });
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
    $('#about').textContent = `Game Book ${VERSION}. ${sync.user && sync.ready ? 'Synced to your account.' : 'Stored on this device.'}`;
    renderSyncCard(true);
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
      level: LEVELS.some(l => l[0] === b.level) ? b.level : '',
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
    const everywhere = sync.user && sync.ready ? ' on every synced device' : '';
    if (!confirm(`Delete all ${plural(state.games.length, 'game')} and their notes${everywhere}? This can't be undone. Save a backup first if you might want them.`)) return;
    state.games = []; save(); renderBackup(); toast('All games deleted');
  });

  // ---------- sync (optional; needs firebase-config.js, see README) ----------
  // How it works: the app always runs from local storage. When signed in, every save is diffed
  // against the last known server copy and only the differences are written. Server changes
  // (from other devices) arrive as snapshots and replace local state.
  const Sync = window.GBSync || { configured: false };
  const sync = {
    on: !!Sync.configured, user: null, ready: false, base: null,
    pending: false, fromServer: false, status: Sync.configured ? 'signedout' : 'unconfigured',
    msg: '', showEmail: false, busy: false
  };
  const DIRTY_KEY = 'gamebook.dirty';
  const migratedKey = () => 'gamebook.migrated.' + (sync.user ? sync.user.uid : '');

  const str = v => String(v == null ? '' : v);
  const canonGame = (id, d) => ({
    id: String(id), name: str(d.name), cat: d.cat || null, sub: d.sub || null,
    level: LEVELS.some(l => l[0] === d.level) ? d.level : '',
    desc: str(d.desc), constraints: str(d.constraints), goal: str(d.goal), coaching: str(d.coaching),
    links: Array.isArray(d.links) ? d.links.map(String) : [],
    created: Number(d.created) || 0, updated: Number(d.updated) || 0
  });
  const canonNote = (gid, d) => ({ gameId: String(gid), text: str(d.text), date: str(d.date), ts: Number(d.ts) || 0 });
  const canonCats = cats => ({
    cats: (Array.isArray(cats) ? cats : []).map(c => ({
      id: String(c.id), name: str(c.name),
      subs: (Array.isArray(c.subs) ? c.subs : []).map(s => ({ id: String(s.id), name: str(s.name) }))
    }))
  });

  function flatten(st) {
    const docs = { 'meta/cats': canonCats(st.cats) };
    st.games.forEach(g => {
      docs['games/' + g.id] = canonGame(g.id, g);
      (g.notes || []).forEach(n => { docs['notes/' + n.id] = canonNote(g.id, n); });
    });
    return docs;
  }
  function remoteDocs(r) {
    const docs = {};
    if (r.cats) docs['meta/cats'] = canonCats(r.cats.cats);
    Object.entries(r.games).forEach(([id, d]) => { docs['games/' + id] = canonGame(id, d); });
    Object.entries(r.notes).forEach(([id, d]) => { if (d && d.gameId) docs['notes/' + id] = canonNote(d.gameId, d); });
    return docs;
  }
  function inflate(docs, fallbackCats) {
    const cats = docs['meta/cats'] ? docs['meta/cats'].cats : fallbackCats;
    const byId = {}, games = [];
    Object.keys(docs).filter(p => p.startsWith('games/')).forEach(p => {
      const g = Object.assign({}, docs[p], { notes: [] });
      byId[g.id] = g; games.push(g);
    });
    Object.keys(docs).filter(p => p.startsWith('notes/')).forEach(p => {
      const d = docs[p], g = byId[d.gameId];
      if (g) g.notes.push({ id: p.slice(6), ts: d.ts, date: d.date, text: d.text });
    });
    games.forEach(g => g.notes.sort((x, y) => x.ts - y.ts || x.id.localeCompare(y.id)));
    games.sort((x, y) => x.created - y.created || x.id.localeCompare(y.id));
    return { cats, games };
  }
  const docsKey = docs => JSON.stringify(Object.keys(docs).sort().map(k => [k, docs[k]]));
  function diffDocs(next, prev) {
    const up = [], del = [];
    for (const p in next) if (!(p in prev) || JSON.stringify(next[p]) !== JSON.stringify(prev[p])) up.push([p, next[p]]);
    for (const p in prev) if (!(p in next)) del.push(p);
    return { up, del };
  }

  // First sync on a device (or edits made while signed out): keep everything from both sides.
  function mergeDocs(local, remote) {
    const out = Object.assign({}, remote);
    for (const p in local) {
      if (p === 'meta/cats') continue;
      if (!(p in out)) out[p] = local[p];
      else if (p.startsWith('games/') && local[p].updated > out[p].updated) out[p] = local[p];
    }
    const lc = local['meta/cats'] && local['meta/cats'].cats;
    const rc = remote['meta/cats'] && remote['meta/cats'].cats;
    if (!rc) {
      if (lc) out['meta/cats'] = { cats: lc };
    } else if (lc && JSON.stringify(lc) !== JSON.stringify(canonCats(seedCats()).cats)) {
      // Local categories were customised: add anything the server doesn't have.
      const cats = rc.map(c => Object.assign({}, c, { subs: c.subs.slice() }));
      lc.forEach(c => {
        const m = cats.find(x => x.id === c.id);
        if (!m) cats.push(c);
        else c.subs.forEach(s => { if (!m.subs.some(x => x.id === s.id)) m.subs.push(s); });
      });
      out['meta/cats'] = { cats };
    }
    return out;
  }

  function pushChanges() {
    if (!sync.on) return;
    if (!sync.ready) { try { localStorage.setItem(DIRTY_KEY, '1'); } catch (e) { /* ignore */ } return; }
    const next = flatten(state);
    const { up, del } = diffDocs(next, sync.base);
    if (!up.length && !del.length) return;
    sync.base = next;
    sync.pending = true;
    refreshSyncUI();
    Sync.write(up, del).catch(syncWriteError);
  }
  function syncWriteError(err) {
    console.error(err);
    toast(err && err.code === 'permission-denied' ? "This account can't change the shared library" : "Couldn't sync. It will retry.");
  }

  function applyIncoming(docs) {
    const next = inflate(docs, state.cats);
    if (docsKey(flatten(next)) === docsKey(flatten(state))) return;
    state = next;
    try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (e) { /* ignore */ }
    rerenderAfterRemote();
  }

  function rerenderAfterRemote() {
    if (view === 'edit') return; // never disturb a form someone is typing in
    const y = window.scrollY;
    if (view === 'detail') {
      if (!getGame(gameId)) { toast('This game was removed on another device'); return go('library'); }
      const box = $('#noteInput'), keep = box ? box.value : '';
      renderDetail();
      if (keep) { const n = $('#noteInput'); n.value = keep; autosize(n); }
    } else if (view === 'cats') {
      const a = document.activeElement;
      if (a && a.closest && a.closest('#view-cats') && a.tagName === 'INPUT') return;
      renderCats();
    } else if (view === 'library') renderLibrary();
    else if (view === 'backup') renderBackup();
    window.scrollTo(0, y);
  }

  function onRemote(r) {
    if (!sync.user) return;
    const remote = remoteDocs(r);
    sync.pending = r.pending;
    sync.fromServer = r.fromServer;
    let incoming = remote;
    if (!sync.ready) {
      const migrated = localStorage.getItem(migratedKey()) === '1';
      const dirty = localStorage.getItem(DIRTY_KEY) === '1';
      if (!migrated && !r.fromServer) { refreshSyncUI(); return; } // first time: wait for the real server copy
      if (!migrated || dirty) {
        incoming = mergeDocs(flatten(state), remote);
        const { up, del } = diffDocs(incoming, remote);
        if (up.length || del.length) { sync.pending = true; Sync.write(up, del).catch(syncWriteError); }
      }
      try { localStorage.setItem(migratedKey(), '1'); localStorage.removeItem(DIRTY_KEY); } catch (e) { /* ignore */ }
      sync.ready = true;
      sync.status = 'ready';
    }
    sync.base = incoming;
    applyIncoming(incoming);
    refreshSyncUI();
  }

  function onAuth(u) {
    sync.user = u; sync.ready = false; sync.base = null; sync.pending = false; sync.fromServer = false;
    sync.busy = false;
    sync.status = !u ? 'signedout' : u.verified ? 'connecting' : 'unverified';
    refreshSyncUI(true);
  }
  function onSyncError(err) {
    console.error(err);
    sync.status = err && err.code === 'permission-denied' ? 'denied' : 'error';
    sync.msg = err && err.code !== 'permission-denied' ? (err.message || 'Unknown error') : '';
    refreshSyncUI(true);
  }

  function authErrorText(e) {
    const c = (e && e.code) || '';
    const map = {
      'auth/popup-closed-by-user': '', 'auth/cancelled-popup-request': '',
      'auth/popup-blocked': 'Your browser blocked the sign-in window. Allow pop-ups for this site and try again.',
      'auth/unauthorized-domain': "This site's address isn't authorized in Firebase yet (Authentication → Settings → Authorized domains).",
      'auth/network-request-failed': "Couldn't reach the internet. Try again when you're online.",
      'auth/invalid-credential': 'Wrong email or password.', 'auth/wrong-password': 'Wrong email or password.',
      'auth/user-not-found': 'Wrong email or password.',
      'auth/email-already-in-use': 'That email already has an account. Try signing in instead.',
      'auth/weak-password': 'Use a password with at least 6 characters.',
      'auth/invalid-email': 'That email address looks wrong.',
      'auth/missing-password': 'Enter your password.',
      'auth/operation-not-allowed': 'That sign-in method is turned off. Enable it in Firebase under Authentication → Sign-in method.',
      'not-verified': "That email isn't verified yet. Open the link we emailed you, then try again.",
      'auth/too-many-requests': 'Too many attempts. Wait a few minutes and try again.'
    };
    return c in map ? map[c] : `Sign-in failed${c ? ` (${c})` : ''}.`;
  }

  async function doAuth(fn, okMsg) {
    sync.busy = true; sync.msg = '';
    if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
    refreshSyncUI(true);
    try { await fn(); sync.msg = okMsg || ''; }
    catch (e) { sync.msg = authErrorText(e); }
    sync.busy = false;
    refreshSyncUI(true);
  }

  function syncLabel() {
    const email = sync.user ? sync.user.email : '';
    switch (sync.status) {
      case 'unconfigured': return ['bad', 'Sync is not set up yet. See the README.'];
      case 'signedout': return ['warn', 'Not signed in. Your games are only on this device.'];
      case 'unverified': return ['warn', 'Verify your email address to continue.'];
      case 'denied': return ['bad', `No access for ${email}. Ask the owner to add this address.`];
      case 'error': return ['bad', 'Sync problem. Your games are safe on this device.'];
      case 'connecting': return ['warn', 'Connecting…'];
      default:
        if (sync.pending) return ['warn', 'Syncing…'];
        return sync.fromServer ? ['ok', 'Up to date'] : ['warn', "Offline. Changes will sync when you're back online."];
    }
  }

  function refreshSyncUI(force) {
    if (view === 'backup') renderSyncCard(force);
  }

  function renderSyncCard(force) {
    const card = $('#syncCard');
    if (!card) return;
    const a = document.activeElement;
    if (!force && a && card.contains(a) && a.tagName === 'INPUT') return; // don't interrupt typing
    const [tone, label] = syncLabel();
    const rows = [h('div', { class: 'sync-status' }, h('span', { class: 'sdot ' + tone }), h('span', null, label))];
    if (sync.user) rows.push(h('div', { class: 'sync-who' }, `Signed in as ${sync.user.email}`));
    if (sync.msg) rows.push(h('div', { class: 'sync-msg' }, sync.msg));

    if (!sync.on) {
      // nothing else to show
    } else if (!sync.user) {
      rows.push(h('button', { type: 'button', class: 'primary', disabled: sync.busy, onclick: () => doAuth(() => Sync.signInGoogle()) }, 'Sign in with Google'));
      rows.push(h('button', { type: 'button', class: 'link center', onclick: () => { sync.showEmail = !sync.showEmail; renderSyncCard(true); } },
        sync.showEmail ? 'Hide email sign-in' : 'Use email and password instead'));
      if (sync.showEmail) {
        const em = h('input', { type: 'email', placeholder: 'Email', autocomplete: 'email', autocapitalize: 'none', autocorrect: 'off', enterkeyhint: 'next' });
        const pw = h('input', { type: 'password', placeholder: 'Password', autocomplete: 'current-password', enterkeyhint: 'go' });
        rows.push(h('div', { class: 'email-form' }, em, pw,
          h('button', { type: 'button', class: 'secondary', disabled: sync.busy, onclick: () => doAuth(() => Sync.signInEmail(em.value.trim(), pw.value)) }, 'Sign in'),
          h('button', { type: 'button', class: 'secondary', disabled: sync.busy, onclick: () => doAuth(() => Sync.signUpEmail(em.value.trim(), pw.value), 'Account created. Check your email for a verification link.') }, 'Create account'),
          h('button', { type: 'button', class: 'link center', onclick: () => {
            if (!em.value.trim()) { sync.msg = 'Type your email above first.'; return renderSyncCard(true); }
            doAuth(() => Sync.resetPassword(em.value.trim()), 'Password reset email sent.');
          } }, 'Forgot password?')));
      }
    } else {
      if (sync.status === 'unverified') {
        rows.push(h('div', { class: 'sync-msg plain' }, 'We sent a verification link to your email. Open it, then come back and tap the button below.'));
        rows.push(h('button', { type: 'button', class: 'primary', disabled: sync.busy, onclick: () => doAuth(async () => {
          if (!(await Sync.recheckVerified())) throw Object.assign(new Error('not verified'), { code: 'not-verified' });
        }) }, "I've verified my email"));
        rows.push(h('button', { type: 'button', class: 'link center', onclick: () => doAuth(() => Sync.resendVerification(), 'Verification email sent again.') }, 'Resend email'));
      }
      rows.push(h('button', { type: 'button', class: 'secondary', onclick: () => doAuth(() => Sync.signOut()) }, 'Sign out'));
    }
    card.replaceChildren(...rows);
  }

  // ---------- start ----------
  go('library');
  if (sync.on) Sync.init({ onAuth, onRemote, onError: onSyncError });
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
  if ('serviceWorker' in navigator) window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
})();
