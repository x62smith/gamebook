(() => {
  'use strict';

  const KEY = 'gamebook.v1';
  const BACKUP_KEY = 'gamebook.lastBackup';
  // Shown on the Sync tab. Keep the number after the dot equal to the N in sw.js CACHE 'gamebook-vN' (bump both together).
  const VERSION = '1.20';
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
  const plural = (n, w, pl) => `${n} ${n === 1 ? w : (pl || w + 's')}`;
  const clean = s => String(s == null ? '' : s).replace(/\s+$/g, '');
  const str = v => String(v == null ? '' : v);
  const arr = v => (Array.isArray(v) ? v : []);
  const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;

  // Class plans: a date, optional start time and title, and timed blocks.
  // Each block holds technique names, game ids and free text.
  const canonBlock = b => ({
    id: str(b.id), label: str(b.label), minutes: Math.max(0, Math.min(600, Number(b.minutes) || 0)),
    techs: arr(b.techs).filter(Boolean).map(String), games: arr(b.games).filter(Boolean).map(String), text: str(b.text)
  });
  const canonClass = (id, d) => ({
    id: String(id), date: str(d.date), start: str(d.start), title: str(d.title),
    owner: str(d.owner), ownerName: str(d.ownerName),
    blocks: arr(d.blocks).filter(b => b && typeof b === 'object').map(canonBlock),
    notes: str(d.notes), created: Number(d.created) || 0, updated: Number(d.updated) || 0
  });
  const canonTech = (id, d) => ({
    id: String(id), name: str(d.name), cat: d.cat ? String(d.cat) : null, sub: d.sub ? String(d.sub) : null,
    desc: str(d.desc), details: str(d.details), urls: canonLinks(d), tags: canonTags(d.tags),
    created: Number(d.created) || 0, updated: Number(d.updated) || 0
  });

  // "Working on": a personal training focus. kind = technique (topic is a technique name), concept or other.
  const FOCUS_KINDS = [['technique', 'Technique'], ['concept', 'Concept'], ['other', 'Other']];
  const canonFocus = (id, d) => ({
    id: String(id), kind: FOCUS_KINDS.some(k => k[0] === d.kind) ? d.kind : 'other', topic: str(d.topic), text: str(d.text),
    owner: str(d.owner), ownerName: str(d.ownerName), shared: d.shared === true,
    status: d.status === 'done' ? 'done' : 'active', doneAt: Number(d.doneAt) || 0,
    log: arr(d.log).filter(n => n && typeof n === 'object' && n.text)
      .map(n => ({ id: str(n.id), ts: Number(n.ts) || 0, date: str(n.date), text: str(n.text) })),
    created: Number(d.created) || 0, updated: Number(d.updated) || 0
  });

  // Tags on games and techniques: short words like "Underhook". Case doesn't matter; the first spelling is kept.
  function canonTags(v) {
    const out = [];
    arr(v).forEach(t => {
      const n = str(t).trim().replace(/\s+/g, ' ').slice(0, 40);
      if (n && !out.some(x => x.toLowerCase() === n.toLowerCase())) out.push(n);
    });
    return out.slice(0, 30);
  }

  // A game or technique can have several links: urls = [{url, label}]. Older data had one `url` string.
  function canonLinks(d) {
    const list = arr(d.urls).filter(x => x && typeof x === 'object').map(x => ({ url: str(x.url), label: str(x.label) })).filter(x => x.url);
    return list.length || !d.url ? list : [{ url: str(d.url), label: '' }];
  }
  const goodLinks = o => arr(o.urls).map(x => ({ url: safeUrl(x.url), label: x.label })).filter(x => x.url);
  const linkLines = o => goodLinks(o).map(x => (x.label ? `${x.label}: ${x.url}` : x.url)).join('\n');

  // Links: only web addresses (http/https). "youtube.com/x" becomes "https://youtube.com/x".
  function safeUrl(v) {
    try { const u = new URL(str(v)); return /^https?:$/.test(u.protocol) ? u.href : ''; } catch (e) { return ''; }
  }
  function normUrl(v) { // '' = no link, null = not a valid link
    v = str(v).trim();
    if (!v) return '';
    if (!/^[a-z][a-z0-9+.-]*:/i.test(v)) v = 'https://' + v;
    const u = safeUrl(v);
    return u && /\./.test(new URL(u).hostname) ? u : null;
  }
  function linkButton(url, label) {
    let host = '';
    try { host = new URL(url).hostname.replace(/^www\./, ''); } catch (e) { /* ignore */ }
    return h('a', { class: 'link-btn', href: url, target: '_blank', rel: 'noopener noreferrer' },
      h('span', { class: 'lb-main' }, h('span', { class: 'lb-title' }, label || 'Open link'), h('span', { class: 'lb-host' }, host)),
      h('span', { class: 'lb-ico' }, '↗'));
  }
  const linkButtons = o => goodLinks(o).map(x => linkButton(x.url, x.label));

  // Editor for a list of links: a web address and an optional label per row.
  function renderLinkRows(box, rows) {
    const redraw = focusLast => {
      renderLinkRows(box, rows);
      if (focusLast) { const ins = box.querySelectorAll('.url-in'); if (ins.length) ins[ins.length - 1].focus(); }
    };
    fill(box,
      rows.map((r, i) => {
        const u = h('input', { type: 'url', class: 'url-in', value: r.url, placeholder: 'Web address, e.g. youtube.com/…', 'aria-label': 'Link', autocapitalize: 'none', autocorrect: 'off', inputmode: 'url', enterkeyhint: 'next' });
        u.addEventListener('input', () => { r.url = u.value; });
        u.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); l.focus(); } });
        const l = h('input', { type: 'text', class: 'url-label', value: r.label, placeholder: 'Label (optional), e.g. No-gi version', 'aria-label': 'Link label', autocapitalize: 'sentences', enterkeyhint: 'done' });
        l.addEventListener('input', () => { r.label = l.value; });
        l.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); l.blur(); } });
        return h('div', { class: 'url-row' }, h('div', { class: 'url-fields' }, u, l),
          h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Remove link', onclick: () => { rows.splice(i, 1); redraw(); } }, '×'));
      }),
      h('button', { type: 'button', class: 'add-mini', onclick: () => { rows.push({ url: '', label: '' }); redraw(true); } },
        rows.length ? '+ Add another link' : '+ Add a link'));
  }
  // Rows -> clean list, or null (and a message) if an address is wrong.
  function readLinkRows(box, rows) {
    const out = [];
    for (let i = 0; i < rows.length; i++) {
      const raw = rows[i].url.trim(), label = tidy(rows[i].label);
      if (!raw) { if (label) { toast('Add the web address for "' + label + '"'); return null; } continue; }
      const url = normUrl(raw);
      if (url === null) { toast("That link doesn't look right"); const ins = box.querySelectorAll('.url-in'); if (ins[i]) ins[i].focus(); return null; }
      out.push({ url, label });
    }
    return out;
  }
  const fill = (el, ...kids) => el.replaceChildren(...kids.flat().filter(k => k != null && k !== false));
  const empty = (title, text, btn) => h('div', { class: 'empty' }, h('b', null, title), text, btn || null);

  let toastTimer;
  // Every tag in use, with how many games and techniques have it.
  function allTags() {
    const map = new Map();
    const add = (t, k) => {
      const key = t.toLowerCase();
      if (!map.has(key)) map.set(key, { name: t, games: 0, techs: 0 });
      map.get(key)[k]++;
    };
    state.games.forEach(g => arr(g.tags).forEach(t => add(t, 'games')));
    state.techniques.forEach(t => arr(t.tags).forEach(x => add(x, 'techs')));
    return [...map.values()].sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));
  }
  const hasTag = (o, tag) => arr(o.tags).some(t => t.toLowerCase() === tag.toLowerCase());

  // Tag editor: chips you can remove, a box to type a new one (Enter or comma adds it), and suggestions from tags already used.
  function renderTagEditor(box, tags) {
    const input = h('input', { type: 'text', class: 'tag-in', placeholder: tags.length ? 'Add another tag' : 'Add a tag, e.g. Underhook',
      autocapitalize: 'words', enterkeyhint: 'done', 'aria-label': 'Add a tag' });
    const sugg = h('div', { class: 'tag-sugg' });
    const add = raw => {
      const n = str(raw).trim().replace(/\s+/g, ' ').replace(/^#/, '').slice(0, 40);
      if (!n) return;
      const known = allTags().find(t => t.name.toLowerCase() === n.toLowerCase());
      if (!tags.some(t => t.toLowerCase() === n.toLowerCase())) tags.push(known ? known.name : n);
      renderTagEditor(box, tags);
      box.querySelector('.tag-in').focus();
    };
    const drawSugg = () => {
      const q = input.value.trim().toLowerCase();
      const pool = allTags().filter(t => !tags.some(x => x.toLowerCase() === t.name.toLowerCase()) && (!q || t.name.toLowerCase().includes(q)))
        .sort((a, b) => (b.games + b.techs) - (a.games + a.techs)).slice(0, 8);
      sugg.replaceChildren(...pool.map(t => h('button', { type: 'button', class: 'tag sugg', onclick: () => add(t.name) }, '+ ' + t.name)));
    };
    input.addEventListener('keydown', e => {
      if (e.key === 'Enter' || e.key === ',') { e.preventDefault(); add(input.value); }
      else if (e.key === 'Backspace' && !input.value && tags.length) { tags.pop(); renderTagEditor(box, tags); box.querySelector('.tag-in').focus(); }
    });
    input.addEventListener('input', () => {
      if (input.value.includes(',')) { input.value.split(',').forEach(add); return; }
      drawSugg();
    });
    box.replaceChildren(
      h('div', { class: 'tag-row' }, ...tags.map((t, i) => h('span', { class: 'tag on' }, t,
        h('button', { type: 'button', class: 'tag-x', 'aria-label': 'Remove ' + t, onclick: () => { tags.splice(i, 1); renderTagEditor(box, tags); } }, '×'))), input),
      sugg);
    drawSugg();
  }
  // On save: anything still typed in the box counts as a tag too.
  function readTags(box, tags) {
    const input = box.querySelector('.tag-in');
    const out = tags.slice();
    if (input && input.value.trim()) out.push(input.value.replace(/^#/, ''));
    return canonTags(out);
  }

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
        s.games.forEach(g => {
          if (!Array.isArray(g.notes)) g.notes = [];
          if (!Array.isArray(g.links)) g.links = [];
          g.urls = canonLinks(g); delete g.url;
          g.tags = canonTags(g.tags);
        });
        s.classes = arr(s.classes).filter(c => c && c.id).map(c => canonClass(c.id, c));
        s.techniques = arr(s.techniques).filter(t => t && t.id && t.name).map(t => canonTech(t.id, t));
        s.focus = arr(s.focus).filter(f => f && f.id).map(f => canonFocus(f.id, f));
        return s;
      }
    } catch (e) { /* fall through */ }
    return { cats: seedCats(), games: [], classes: [], techniques: [], focus: [] };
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
  const getClass = id => state.classes.find(c => c.id === id) || null;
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
  let editUrls = [], techUrls = [], editTags = [], techTags = [];
  let view = 'library', gameId = null, editingId = null, draft = {}, editLinks = [], editFrom = [], editLevel = '';
  // Where you are on the Games tab: the category list ('home'), one category ('cat'), or everything ('all').
  let lib = { mode: 'home', cat: null };
  let levelFilter = null;
  let libScroll = 0;

  // Class plans: classId = the class being viewed; cdraft = working copy in the class editor.
  // gameFrom = 'class' when a game was opened from a class, so Back returns there.
  let classId = null, classEditing = null, cdraft = null, cdraftStart = '', gameFrom = null;
  const classDirty = () => !!cdraft && JSON.stringify(cdraft) !== cdraftStart;

  const TAB_OF = () => ({
    library: 'library', detail: gameFrom === 'class' ? 'classes' : gameFrom === 'tag' ? tagTab : 'library',
    tag: tagTab, tags: tagTab,
    edit: editingId ? (gameFrom === 'class' ? 'classes' : 'library') : 'new', cats: 'cats', backup: 'backup',
    classes: 'classes', class: 'classes', classEdit: 'classes', techs: 'classes', tech: techFrom === 'tag' ? tagTab : 'classes', techEdit: 'classes',
    focus: 'classes', focusItem: 'classes', focusEdit: 'classes'
  })[view];
  const TITLES = { library: 'Games', detail: 'Game', cats: 'Categories', backup: 'Sync & backup', classes: 'Classes', class: 'Class', techs: 'Techniques', tech: 'Technique', focus: 'Working on', focusItem: 'Working on', tags: 'Tags', tag: 'Tag' };
  const BACK_VIEWS = ['detail', 'class', 'classEdit', 'techs', 'tech', 'techEdit', 'focus', 'focusItem', 'focusEdit', 'tag', 'tags'];

  function go(v, opts) {
    if (view === 'classEdit' && v !== 'classEdit' && classDirty() && !confirm('Leave without saving this class?')) return false;
    if (view === 'library') libScroll = window.scrollY;
    if (opts && opts.top) libScroll = 0;
    view = v;
    document.querySelectorAll('.view').forEach(el => el.classList.toggle('active', el.id === 'view-' + v));
    document.querySelectorAll('.tabbar button').forEach(b => b.classList.toggle('active', b.dataset.tab === TAB_OF()));
    $('#title').textContent = v === 'edit' ? (editingId ? 'Edit game' : 'New game')
      : v === 'classEdit' ? (classEditing ? 'Edit class' : 'Plan a class')
      : v === 'techEdit' ? (techEditing ? 'Edit technique' : 'New technique')
      : v === 'focusEdit' ? (fdraft && fdraft.id ? 'Edit' : 'Something to work on') : TITLES[v];
    const hasBack = BACK_VIEWS.includes(v) || (v === 'edit' && editingId);
    $('#backBtn').hidden = !hasBack;
    $('.topbar').classList.toggle('has-back', !!hasBack);
    const top = { detail: 'Edit', class: 'Edit', classEdit: 'Save', tech: 'Edit', techEdit: 'Save', focusItem: 'Edit', focusEdit: 'Save' }[v];
    $('#topAction').hidden = !top;
    if (top) $('#topAction').textContent = top;
    ({
      library: renderLibrary, detail: renderDetail, edit: renderEdit, cats: renderCats, backup: renderBackup,
      classes: renderClasses, class: renderClass, classEdit: renderClassEdit, techs: renderTechs,
      tech: renderTech, techEdit: renderTechEdit, focus: renderFocusList, focusItem: renderFocus, focusEdit: renderFocusEdit,
      tags: renderTags, tag: renderTag
    })[v]();
    window.scrollTo(0, v === 'library' ? libScroll : 0);
    return true;
  }

  $('#backBtn').addEventListener('click', () => {
    if (view === 'edit' && editingId) { gameId = editingId; go('detail'); }
    else if (view === 'detail' && gameFrom === 'class' && getClass(classId)) go('class');
    else if (view === 'detail' && gameFrom === 'tag') go('tag');
    else if (view === 'tag') go(tagPrev);
    else if (view === 'tags') go(tagsPrev);
    else if (view === 'library') setLib('home');
    else if (view === 'techs' && tlib.mode !== 'home') setTechLib('home');
    else if (view === 'class' || view === 'techs') go('classes');
    else if (view === 'tech') {
      if (techFrom === 'class' && getClass(classId)) go('class');
      else if (techFrom === 'focus' && getFocus(focusId)) go('focusItem');
      else if (techFrom === 'tag') go('tag');
      else go('techs');
    }
    else if (view === 'focus') go('classes');
    else if (view === 'focusItem') focusBack();
    else if (view === 'focusEdit') {
      if (fdraft && fdraft.id && getFocus(fdraft.id)) { focusId = fdraft.id; fdraft = null; go('focusItem'); }
      else { fdraft = null; focusBack(); }
    }
    else if (view === 'techEdit') { if (techEditing && getTech(techEditing)) { techId = techEditing; go('tech'); } else go('techs'); }
    else if (view === 'classEdit') {
      if (classEditing && getClass(classEditing)) { classId = classEditing; go('class'); }
      else go('classes');
    }
    else go('library');
  });
  $('#topAction').addEventListener('click', () => {
    if (view === 'detail') startEdit(gameId);
    else if (view === 'class') editClass(classId);
    else if (view === 'classEdit') saveClass();
    else if (view === 'tech') startTechEdit(techId);
    else if (view === 'techEdit') saveTech();
    else if (view === 'focusItem') editFocus(focusId);
    else if (view === 'focusEdit') saveFocus();
  });
  document.querySelectorAll('.tabbar button').forEach(b => b.addEventListener('click', () => {
    const t = b.dataset.tab;
    if (view === 'classEdit' && classDirty() && !confirm('Leave without saving this class?')) return;
    if (view === 'classEdit') cdraft = null;
    if (t !== 'new') gameFrom = null;
    if (t === 'new') startNew();
    else if (t === 'library' && view === 'library' && lib.mode !== 'home') setLib('home');
    else go(t);
  }));

  function startNew() {
    editingId = null;
    gameFrom = null;
    draft = {
      cat: lib.mode === 'cat' && lib.cat !== NONE ? lib.cat : null,
      sub: null
    };
    go('edit');
  }
  function startEdit(id) { editingId = id; go('edit'); }
  function openGame(id, from) {
    if (view !== 'detail') gameFrom = from || null; // following a connection keeps the way back
    gameId = id; go('detail');
  }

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
    const textOk = g => !q || [g.name, g.desc, g.constraints, g.goal, g.coaching, crumb(g), ...arr(g.tags), ...g.notes.map(n => n.text)]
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
      const tg = allTags();
      if (tg.length) root.append(catRow('Browse by tag', tg.length, tagSample(tg), openTags, ' tags'));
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

  function gameCard(g, from) {
    const snip = g.desc || g.constraints || g.goal || g.coaching || '';
    return h('button', { type: 'button', class: 'game' + (g.level ? ' lv-' + g.level : ''), onclick: () => openGame(g.id, from) },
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

    fill($('#detailBody'),
      h('div', { class: 'crumb big' }, crumb(g)),
      h('h2', { class: 'gname' }, g.name),
      g.level ? h('div', { class: 'lvl-line' }, levelPill(g)) : null,
      tagChips(g),
      h('div', { class: 'meta' }, `Updated ${fmtDay(new Date(g.updated || g.created || Date.now()).toLocaleDateString('en-CA'))}`),
      ...linkButtons(g),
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
  function pickGames({ title, selected, exclude, none }) {
    return new Promise(resolve => {
      const sheet = $('#picker'), list = $('#pickList'), search = $('#pickSearch');
      const pool = state.games.filter(g => !exclude.includes(g.id));
      const chosen = new Set(selected.filter(id => pool.some(g => g.id === id)));
      $('#pickTitle').textContent = title;
      search.value = '';
      search.placeholder = 'Search games';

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
        if (!pool.length) { list.append(empty(...(none || ['No other games yet', 'Save more games first, then connect them.']))); return; }
        let any = false;
        [...state.cats.map(c => [c.name, c.id]), ['Other', NONE]].forEach(([label, cid]) => {
          const items = pool.filter(g => gcat(g) === cid && (!q || `${g.name} ${crumb(g)} ${arr(g.tags).join(' ')}`.toLowerCase().includes(q))).sort(byName);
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
      desc: g.desc, constraints: g.constraints, goal: g.goal, coaching: g.coaching, links: g.links.slice(), level: g.level || '', urls: arr(g.urls).map(x => ({ url: x.url, label: x.label })),
      tags: arr(g.tags).slice()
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
    sec('Tags', arr(g.tags).join(', '));
    sec('Links', linkLines(g));
    if (withNotes && g.notes.length) {
      parts.push('', 'NOTES');
      g.notes.slice().sort((a, b) => a.ts - b.ts).forEach(n => parts.push(`- ${fmtDay(n.date)}: ${n.text}`));
    }
    return parts.join('\n');
  }

  const shareGame = g => shareText(g.name, gameToText(g, false));
  async function shareText(title, text) {
    if (navigator.share) {
      try { await navigator.share({ title, text }); return; }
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

  // Category + subcategory dropdowns; p = id prefix ('f' for games, 't' for techniques).
  function fillCat(cat, sub, p = 'f') {
    const sel = $('#' + p + 'Cat');
    sel.replaceChildren(h('option', { value: '' }, 'No category'), ...state.cats.map(c => h('option', { value: c.id }, c.name)));
    sel.value = catById(cat) ? cat : '';
    fillSub(sub, p);
  }
  function fillSub(sub, p = 'f') {
    const c = catById($('#' + p + 'Cat').value);
    const wrap = $('#' + p + 'SubWrap'), sel = $('#' + p + 'Sub');
    if (!c || !c.subs.length) { wrap.hidden = true; sel.replaceChildren(); return; }
    wrap.hidden = false;
    sel.replaceChildren(h('option', { value: '' }, 'No subcategory'), ...c.subs.map(s => h('option', { value: s.id }, s.name)));
    sel.value = c.subs.some(s => s.id === sub) ? sub : '';
  }
  $('#fCat').addEventListener('change', () => fillSub(null));
  $('#tCat').addEventListener('change', () => fillSub(null, 't'));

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
    editUrls = arr(g.urls).map(x => ({ url: x.url, label: x.label }));
    renderLinkRows($('#fLinks'), editUrls);
    editTags = arr(g.tags).slice();
    renderTagEditor($('#fTags'), editTags);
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
      urls: readLinkRows($('#fLinks'), editUrls),
      tags: readTags($('#fTags'), editTags),
      links: editLinks.filter(id => getGame(id) && id !== editingId)
    };
    if (!data.name) { toast('Give the game a name'); $('#fName').focus(); return; }
    if (data.urls === null) return;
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
      h('span', { class: 'count' }, count),
      h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Move up', disabled: i === 0, onclick: () => move(arr, i, -1) }, '↑'),
      h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Move down', disabled: i === len - 1, onclick: () => move(arr, i, 1) }, '↓'),
      h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Delete', onclick: del }, '×'));
  }

  // Games and techniques share one category list.
  function catCount(cid, sid, sep = '\n') {
    const hit = x => x.cat === cid && (sid === undefined || x.sub === sid);
    const g = state.games.filter(hit).length, t = state.techniques.filter(hit).length;
    return [g && plural(g, 'game'), t && plural(t, 'technique')].filter(Boolean).join(sep);
  }
  function delCat(c) {
    const n = catCount(c.id, undefined, ' and ');
    const msg = n ? `Delete "${c.name}"? Its ${n} will move to Other.` : `Delete "${c.name}"?`;
    if (!confirm(msg)) return;
    state.cats = state.cats.filter(x => x.id !== c.id);
    state.games.forEach(g => { if (g.cat === c.id) { g.cat = null; g.sub = null; } });
    state.techniques.forEach(t => { if (t.cat === c.id) { t.cat = null; t.sub = null; t.updated = Date.now(); } });
    save(); renderCats();
  }
  function delSub(c, s) {
    const n = catCount(c.id, s.id, ' and ');
    const msg = n ? `Delete "${s.name}"? Its ${n} stay in ${c.name}.` : `Delete "${s.name}"?`;
    if (!confirm(msg)) return;
    c.subs = c.subs.filter(x => x.id !== s.id);
    state.games.forEach(g => { if (g.cat === c.id && g.sub === s.id) g.sub = null; });
    state.techniques.forEach(t => { if (t.cat === c.id && t.sub === s.id) { t.sub = null; t.updated = Date.now(); } });
    save(); renderCats();
  }

  function renderCats() {
    const root = $('#catList');
    root.replaceChildren();
    if (!state.cats.length) root.append(empty('No categories', 'Add your first one below.'));
    state.cats.forEach((c, i) => {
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
        row(c.name, catCount(c.id), i, state.cats.length, true, v => { c.name = v; }, () => delCat(c), state.cats),
        ...c.subs.map((s, j) => row(s.name, catCount(c.id, s.id),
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

  // ---------- classes ----------
  // Each class belongs to the coach who planned it (owner = their sign-in id). Only they can change it.
  // "me" is remembered so this still works while signed out or offline.
  const ME_KEY = 'gamebook.me';
  let me = (() => { try { return JSON.parse(localStorage.getItem(ME_KEY)) || null; } catch (e) { return null; } })();
  const myId = () => (me ? me.uid : '');
  const isMine = c => !c.owner || c.owner === myId();
  const SCOPE_KEY = 'gamebook.classScope';
  let classScope = localStorage.getItem(SCOPE_KEY) === 'all' ? 'all' : 'mine';
  function setMe(u) {
    me = { uid: u.uid, name: tidy(u.name) || str(u.email).split('@')[0] || 'Coach' };
    try { localStorage.setItem(ME_KEY, JSON.stringify(me)); } catch (e) { /* ignore */ }
  }
  // Classes made before coaches were tracked (or while never signed in) become this coach's.
  function claimClasses() {
    if (!me) return 0;
    let n = 0;
    [...state.classes, ...state.focus].forEach(c => { if (!c.owner) { c.owner = me.uid; c.ownerName = me.name; c.updated = Date.now(); n++; } });
    return n;
  }
  const DEFAULT_BLOCKS = [['Warm-up', 10], ['Technique', 20], ['Games', 20], ['Live rounds', 10]];
  const newBlock = (label, minutes) => ({ id: uid(), label: label || '', minutes: minutes || 0, techs: [], games: [], text: '' });
  const totalMin = c => c.blocks.reduce((n, b) => n + (Number(b.minutes) || 0), 0);
  const cloneClass = c => JSON.parse(JSON.stringify(c));
  const sameName = (a, b) => a.toLowerCase() === b.toLowerCase();
  const tidy = s => str(s).trim().replace(/\s+/g, ' ');

  function dayDate(iso) {
    if (!ISO_DAY.test(iso || '')) return null;
    const [y, m, d] = iso.split('-').map(Number);
    return new Date(y, m - 1, d);
  }
  function fmtLong(iso) {
    const dt = dayDate(iso);
    if (!dt) return 'No date';
    const o = { weekday: 'long', month: 'short', day: 'numeric' };
    if (dt.getFullYear() !== new Date().getFullYear()) o.year = 'numeric';
    return dt.toLocaleDateString(undefined, o);
  }
  const validTime = hm => /^\d{1,2}:\d{2}$/.test(hm || '');
  function fmtTime(hm) {
    if (!validTime(hm)) return '';
    const [H, M] = hm.split(':').map(Number);
    return new Date(2000, 0, 1, H, M).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  }
  // Clock times for each block ("6:00–6:10"), when the class has a start time.
  function blockTimes(c) {
    if (!validTime(c.start)) return c.blocks.map(() => '');
    const [H, M] = c.start.split(':').map(Number);
    let t = H * 60 + M;
    const clock = m => `${(Math.floor(m / 60) % 12) || 12}:${String(m % 60).padStart(2, '0')}`;
    return c.blocks.map(b => { const from = t; t += Number(b.minutes) || 0; return `${clock(from)}–${clock(t)}`; });
  }
  function classSummary(c) {
    const techs = new Set(), games = new Set();
    c.blocks.forEach(b => {
      b.techs.forEach(t => techs.add(t.toLowerCase()));
      b.games.forEach(id => { if (getGame(id)) games.add(id); });
    });
    return [`${totalMin(c)} min`, techs.size && plural(techs.size, 'technique'), games.size && plural(games.size, 'game')]
      .filter(Boolean).join(' · ');
  }

  function openClass(id) { classId = id; go('class'); }
  function startClass(from) {
    classEditing = null;
    cdraft = from || {
      id: uid(), date: todayISO(), start: '', title: '', notes: '', created: 0, updated: 0,
      blocks: DEFAULT_BLOCKS.map(([l, m]) => newBlock(l, m))
    };
    cdraftStart = JSON.stringify(cdraft);
    go('classEdit');
  }
  function editClass(id) {
    const c = getClass(id);
    if (!c) return;
    if (!isMine(c)) return toast(`Only ${c.ownerName || 'the coach who planned it'} can change this class`);
    classEditing = id;
    cdraft = cloneClass(c);
    cdraftStart = JSON.stringify(cdraft);
    go('classEdit');
  }
  function copyClass(c) {
    const copy = cloneClass(c);
    Object.assign(copy, { id: uid(), date: todayISO(), notes: '', created: 0, updated: 0 });
    copy.blocks.forEach(b => { b.id = uid(); });
    startClass(copy);
    toast('Copied. Set the date, then save.');
  }
  function deleteClass(id) {
    const c = getClass(id);
    if (!c || !isMine(c)) return;
    if (!confirm(`Delete the class plan for ${fmtLong(c.date)}? This can't be undone.`)) return;
    state.classes = state.classes.filter(x => x.id !== id);
    save();
    cdraft = null; classEditing = null; classId = null;
    toast('Class deleted');
    go('classes');
  }

  // List: upcoming classes soonest first, then past classes newest first.
  function classCard(c) {
    const today = todayISO(), dt = dayDate(c.date);
    const top = !dt ? '' : c.date === today ? 'Today' : dt.toLocaleDateString(undefined, { weekday: 'short' });
    return h('button', { type: 'button', class: 'class-card' + (c.date === today ? ' today' : c.date < today ? ' past' : ''), onclick: () => openClass(c.id) },
      h('span', { class: 'cdate' },
        h('span', { class: 'm' }, top),
        h('span', { class: 'd' }, dt ? dt.getDate() : '?'),
        h('span', { class: 'm' }, dt ? dt.toLocaleDateString(undefined, { month: 'short' }) : '')),
      h('div', { class: 'cc-main' },
        h('span', { class: 'cc-name' }, c.title || 'Class'),
        h('span', { class: 'cc-sub' }, [!isMine(c) && (c.ownerName || 'Another coach'), fmtTime(c.start), classSummary(c)].filter(Boolean).join(' · '))),
      h('span', { class: 'chev' }, '›'));
  }

  function renderClasses() {
    const today = todayISO();
    const order = (a, b) => a.date.localeCompare(b.date) || a.start.localeCompare(b.start) || a.created - b.created;
    const others = state.classes.some(c => !isMine(c));
    const scope = others && classScope === 'all' ? state.classes : state.classes.filter(isMine);
    const upcoming = scope.filter(c => c.date >= today).sort(order);
    const past = scope.filter(c => c.date < today).sort((a, b) => order(b, a));
    const setScope = v => { classScope = v; try { localStorage.setItem(SCOPE_KEY, v); } catch (e) { /* ignore */ } renderClasses(); };
    const head = (label, n) => h('div', { class: 'group-head' }, h('span', null, label), n ? h('span', { class: 'c' }, n) : null);
    fill($('#classList'),
      ...focusSection(),
      h('div', { class: 'group-head' }, h('span', null, 'Classes')),
      h('button', { type: 'button', class: 'primary plan-btn', onclick: () => startClass() }, '+ Plan a class'),
      others ? h('div', { class: 'chips scope' },
        chip('My classes', classScope !== 'all', () => setScope('mine')),
        chip('All coaches', classScope === 'all', () => setScope('all'))) : null,
      head('Upcoming', upcoming.length),
      ...(upcoming.length ? upcoming.map(classCard) : [h('div', { class: 'conn-none' }, 'Nothing planned yet. Tap Plan a class to build one.')]),
      past.length ? head('Past', past.length) : null,
      ...past.map(classCard),
      head('Techniques'),
      h('button', { type: 'button', class: 'cat-card' + (state.techniques.length ? '' : ' zero'), onclick: () => setTechLib('home') },
        h('div', { class: 'cc-main' }, h('span', { class: 'cc-name' }, 'Technique list'),
          h('span', { class: 'cc-sub' }, 'Saved techniques to pick from when planning')),
        h('span', { class: 'cc-count' }, state.techniques.length),
        h('span', { class: 'chev' }, '›')));
  }

  // Class page: the plan block by block, notes after class, and actions.
  function blockCard(b, time) {
    const games = b.games.map(getGame).filter(Boolean);
    const isEmpty = !b.techs.length && !games.length && !b.text;
    return h('div', { class: 'card cblock' },
      h('div', { class: 'cb-head' },
        h('span', { class: 'cb-name' }, b.label || 'Block'),
        h('span', { class: 'cb-time' }, [time, `${b.minutes} min`].filter(Boolean).join(' · '))),
      b.techs.length ? h('div', { class: 'cb-sec' }, h('div', { class: 'label' }, 'Techniques'),
        h('ul', { class: 'tech-list' }, b.techs.map(n => {
          const t = techByName(n);
          if (!t) return h('li', null, n);
          return h('li', null, h('button', { type: 'button', class: 'tech-open', onclick: () => openTech(t.id, 'class') },
            h('span', null, t.name), goodLinks(t).length ? h('span', { class: 'link-ico' }, '↗') : null, h('span', { class: 'chev' }, '›')));
        }))) : null,
      games.length ? h('div', { class: 'cb-sec cb-games' }, h('div', { class: 'label' }, 'Games'),
        games.map(g => h('button', { type: 'button', class: 'cb-game', onclick: () => openGame(g.id, 'class') },
          h('div', { class: 'lr-main' }, h('span', { class: 'lr-name' }, g.name), h('span', { class: 'crumb' }, crumb(g))),
          levelPill(g), h('span', { class: 'chev' }, '›')))) : null,
      b.text ? h('div', { class: 'cb-sec' }, h('div', { class: 'text' }, b.text)) : null,
      isEmpty ? h('div', { class: 'cb-sec cb-empty' }, 'Nothing added to this block yet.') : null);
  }

  function renderClass() {
    const c = getClass(classId);
    if (!c) return go('classes');
    const mine = isMine(c);
    $('#topAction').hidden = !mine; // only the coach who planned it can edit
    const times = blockTimes(c);
    const notes = h('textarea', { id: 'classNotes', rows: '3', placeholder: 'How did it go? What would you change next time?' });
    notes.value = c.notes;
    notes.dataset.saved = c.notes; // what was last shown/saved, so a sync refresh can tell real unsaved typing
    notes.addEventListener('input', () => autosize(notes));
    const saveNotes = () => {
      const v = clean(notes.value.trim());
      if (v === c.notes) return toast(v ? 'Already saved' : 'Write a note first');
      c.notes = v; c.updated = Date.now();
      notes.value = v; notes.dataset.saved = v;
      save();
      document.activeElement && document.activeElement.blur();
      toast('Notes saved');
    };
    fill($('#classBody'),
      h('div', { class: 'crumb big' }, [fmtLong(c.date), fmtTime(c.start)].filter(Boolean).join(' · ')),
      h('h2', { class: 'gname' }, c.title || 'Class'),
      mine ? null : h('div', { class: 'coach-line' }, `Planned by ${c.ownerName || 'another coach'}`),
      h('div', { class: 'meta' }, classSummary(c)),
      ...(c.blocks.length
        ? c.blocks.map((b, i) => blockCard(b, times[i]))
        : [h('div', { class: 'card muted-card' }, 'No blocks yet. Tap Edit to plan this class.')]),
      mine || c.notes ? h('div', { class: 'section-title' }, 'After class notes') : null,
      mine ? h('div', { class: 'card note-add' }, notes, h('button', { type: 'button', class: 'primary', onclick: saveNotes }, 'Save notes'))
        : c.notes ? h('div', { class: 'card' }, h('div', { class: 'text' }, c.notes)) : null,
      h('div', { class: 'actions' },
        h('button', { type: 'button', class: 'secondary', onclick: () => copyClass(c) }, mine ? 'Copy to a new class' : 'Copy to my classes'),
        h('button', { type: 'button', class: 'secondary', onclick: () => shareText(c.title || 'Class plan', classToText(c)) }, 'Share as text'),
        mine ? h('button', { type: 'button', class: 'danger-link', onclick: () => deleteClass(c.id) }, 'Delete this class') : null));
    if (mine) autosize(notes);
  }

  function classToText(c) {
    const lines = [[fmtLong(c.date), fmtTime(c.start)].filter(Boolean).join(' · ')];
    if (c.title) lines.push(c.title);
    lines.push(`Total: ${totalMin(c)} min`);
    const times = blockTimes(c);
    c.blocks.forEach((b, i) => {
      lines.push('', `${(b.label || 'Block').toUpperCase()} · ${b.minutes} min${times[i] ? ` (${times[i]})` : ''}`);
      const withLinks = (line, o) => { lines.push(line); goodLinks(o).forEach(x => lines.push(`    ${x.label ? x.label + ': ' : ''}${x.url}`)); };
      b.techs.forEach(n => withLinks(`- ${n}`, techByName(n) || {}));
      b.games.map(getGame).filter(Boolean).forEach(g => withLinks(`- Game: ${g.name}`, g));
      if (b.text) lines.push(b.text);
    });
    return lines.join('\n');
  }

  // Class editor. Works on cdraft (a copy) so nothing changes until Save.
  function blockEditor(b, i, c, redraw, paintTotal) {
    const name = h('input', { class: 'name-input', type: 'text', value: b.label, placeholder: 'Block name', 'aria-label': 'Block name', autocapitalize: 'words', enterkeyhint: 'done' });
    name.addEventListener('input', () => { b.label = name.value; });
    name.addEventListener('keydown', e => { if (e.key === 'Enter') name.blur(); });
    const mins = h('input', { class: 'min-input', type: 'number', inputmode: 'numeric', min: '0', max: '600', value: b.minutes ? String(b.minutes) : '', placeholder: '0', 'aria-label': 'Minutes' });
    mins.addEventListener('input', () => { b.minutes = Math.max(0, Math.min(600, parseInt(mins.value, 10) || 0)); paintTotal(); });
    mins.addEventListener('keydown', e => { if (e.key === 'Enter') mins.blur(); });
    const text = h('textarea', { rows: '2', placeholder: 'Notes for this block (optional)' });
    text.value = b.text;
    text.addEventListener('input', () => { b.text = text.value; autosize(text); });

    const moveBlock = d => { const j = i + d; [c.blocks[i], c.blocks[j]] = [c.blocks[j], c.blocks[i]]; redraw(); };
    const removeBlock = () => {
      const has = b.techs.length || b.games.length || b.text.trim();
      if (has && !confirm(`Remove the "${b.label || 'untitled'}" block and what's in it?`)) return;
      c.blocks.splice(i, 1); redraw();
    };
    const xChip = (cls, label, onRemove, lead) => h('span', { class: 'link-chip ' + cls }, lead || null, label,
      h('button', { type: 'button', 'aria-label': `Remove ${label}`, onclick: onRemove }, '×'));

    const games = b.games.map(getGame).filter(Boolean);
    return h('div', { class: 'card cb-edit' },
      h('div', { class: 'cbe-head' }, name, mins, h('span', { class: 'min-lbl' }, 'min'),
        h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Move up', disabled: i === 0, onclick: () => moveBlock(-1) }, '↑'),
        h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Move down', disabled: i === c.blocks.length - 1, onclick: () => moveBlock(1) }, '↓'),
        h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Remove block', onclick: removeBlock }, '×')),
      h('div', { class: 'cbe-body' },
        h('div', { class: 'cbe-label' }, 'Techniques'),
        h('div', { class: 'link-chips' },
          ...b.techs.map(t => xChip('tchip', t, () => { b.techs = b.techs.filter(x => x !== t); redraw(); })),
          h('button', {
            type: 'button', class: 'add-mini', onclick: async () => {
              const r = await pickTechniques(b.techs);
              if (r) { b.techs = r; redraw(); }
            }
          }, b.techs.length ? 'Change' : '+ Add techniques')),
        h('div', { class: 'cbe-label' }, 'Games'),
        h('div', { class: 'link-chips' },
          ...games.map(g => xChip('gchip', g.name, () => { b.games = b.games.filter(x => x !== g.id); redraw(); },
            g.level ? h('span', { class: 'ldot ' + g.level }) : null)),
          h('button', {
            type: 'button', class: 'add-mini', onclick: async () => {
              const r = await pickGames({ title: 'Games for this block', selected: b.games, exclude: [], none: ['No games yet', 'Add games on the New tab first.'] });
              if (r) { b.games = r; redraw(); }
            }
          }, games.length ? 'Change' : '+ Add games')),
        text));
  }

  function renderClassEdit() {
    const c = cdraft;
    if (!c) return go('classes');
    const root = $('#classForm');
    const totalEl = h('span', { class: 'c' });
    const paintTotal = () => { totalEl.textContent = `${totalMin(c)} min total`; };
    const redraw = () => { const y = window.scrollY; renderClassEdit(); window.scrollTo(0, y); };

    const date = h('input', { type: 'date', value: c.date, 'aria-label': 'Date' });
    date.addEventListener('input', () => { c.date = date.value; });
    const start = h('input', { type: 'time', value: c.start, 'aria-label': 'Start time' });
    start.addEventListener('input', () => { c.start = start.value; });
    const title = h('input', { type: 'text', value: c.title, placeholder: 'e.g. Half guard retention', autocapitalize: 'sentences', enterkeyhint: 'done' });
    title.addEventListener('input', () => { c.title = title.value; });
    title.addEventListener('keydown', e => { if (e.key === 'Enter') title.blur(); });

    const blocks = c.blocks.map((b, i) => blockEditor(b, i, c, redraw, paintTotal));
    paintTotal();
    fill(root,
      h('div', { class: 'two' },
        h('label', { class: 'field' }, h('span', null, 'Date'), date),
        h('label', { class: 'field' }, h('span', null, 'Start ', h('em', null, 'optional')), start)),
      h('label', { class: 'field' }, h('span', null, 'Title ', h('em', null, 'optional')), title),
      h('div', { class: 'group-head plan-head' }, h('span', null, 'Plan'), totalEl),
      ...blocks,
      h('button', {
        type: 'button', class: 'secondary add-block', onclick: () => {
          c.blocks.push(newBlock('', 10)); redraw();
          const inputs = root.querySelectorAll('.cbe-head .name-input');
          if (inputs.length) inputs[inputs.length - 1].focus();
        }
      }, '+ Add a block'),
      h('button', { type: 'button', class: 'primary save-class', onclick: saveClass }, classEditing ? 'Save changes' : 'Save class'),
      classEditing ? h('button', { type: 'button', class: 'danger-link', onclick: () => deleteClass(classEditing) }, 'Delete this class') : null);
    root.querySelectorAll('textarea').forEach(autosize);
  }

  function saveClass() {
    const c = cdraft;
    if (!c) return;
    if (!ISO_DAY.test(c.date)) { toast('Pick a date for the class'); return; }
    const data = {
      date: c.date, start: validTime(c.start) ? c.start : '', title: tidy(c.title), updated: Date.now(),
      blocks: c.blocks.map(b => canonBlock(Object.assign({}, b, {
        label: tidy(b.label), text: clean(b.text.trim()), games: b.games.filter(getGame)
      })))
    };
    if (classEditing) {
      const ex = getClass(classEditing);
      if (!ex) {
        toast('This class was removed on another device');
        cdraft = null; classEditing = null;
        return go('classes');
      }
      if (!isMine(ex)) { toast('Only the coach who planned this class can change it'); return; }
      if (me) Object.assign(data, { owner: me.uid, ownerName: me.name });
      Object.assign(ex, data);
      classId = ex.id;
    } else {
      const nc = canonClass(c.id, Object.assign({ notes: '', created: Date.now() }, data,
        { owner: myId(), ownerName: me ? me.name : '' }));
      state.classes.push(nc);
      classId = nc.id;
    }
    save();
    document.activeElement && document.activeElement.blur();
    cdraft = null; classEditing = null;
    toast('Class saved');
    go('class');
  }

  // Technique picker: tick saved techniques, or type a new one to save it to the list.
  function pickTechniques(selected) {
    return new Promise(resolve => {
      const sheet = $('#picker'), list = $('#pickList'), search = $('#pickSearch');
      const chosen = selected.slice();
      const isOn = n => chosen.some(x => sameName(x, n));
      let pcat = null; // category chip: null = all, NONE = no category
      $('#pickTitle').textContent = 'Techniques';
      search.value = '';
      search.placeholder = 'Search or add a technique';

      function updateDone() { $('#pickDone').textContent = chosen.length ? `Done (${chosen.length})` : 'Done'; }
      function finish(result) {
        sheet.hidden = true;
        document.body.classList.remove('noscroll');
        $('#pickDone').onclick = $('#pickCancel').onclick = search.oninput = search.onkeydown = null;
        resolve(result);
      }
      function addNew(raw) {
        const name = tidy(raw);
        if (!name) return;
        let t = state.techniques.find(x => sameName(x.name, name));
        if (!t) {
          const c = catById(pcat);
          t = canonTech(uid(), { name, cat: c ? c.id : null, created: Date.now(), updated: Date.now() });
          state.techniques.push(t); save();
        }
        if (!isOn(t.name)) chosen.push(t.name);
        search.value = '';
        updateDone(); draw();
      }
      function row(n) {
        const check = h('span', { class: 'check' });
        const t = techByName(n);
        const btn = h('button', { type: 'button', class: 'pick-row' }, check, h('span', { class: 'pr-main' }, h('span', { class: 'lr-name' }, n),
          t && t.desc ? h('span', { class: 'crumb clamp1' }, t.desc.split('\n')[0]) : null));
        const paint = () => { const on = isOn(n); btn.classList.toggle('on', on); check.textContent = on ? '✓' : ''; };
        btn.addEventListener('click', () => {
          const i = chosen.findIndex(x => sameName(x, n));
          if (i < 0) chosen.push(n); else chosen.splice(i, 1);
          paint(); updateDone();
        });
        paint();
        return btn;
      }
      function draw() {
        const q = tidy(search.value), ql = q.toLowerCase();
        // Names ticked on this class but no longer in the list still show (under Other) so they can be unticked.
        const pool = state.techniques.slice();
        chosen.forEach(n => { if (!pool.some(t => sameName(t.name, n))) pool.push({ name: n, cat: null, sub: null, desc: '' }); });
        list.replaceChildren();
        const usedCats = state.cats.filter(c => pool.some(t => gcat(t) === c.id));
        if (pcat && pcat !== NONE && !usedCats.some(c => c.id === pcat)) pcat = null;
        if (usedCats.length) {
          const pick = v => () => { pcat = v; draw(); };
          list.append(h('div', { class: 'chips pick-cats' },
            chip('All', !pcat, pick(null)),
            ...usedCats.map(c => chip(c.name, pcat === c.id, pick(c.id))),
            pool.some(t => gcat(t) === NONE) ? chip('Other', pcat === NONE, pick(NONE)) : null));
        }
        if (q && !pool.some(t => sameName(t.name, q))) {
          const c = catById(pcat);
          list.append(h('button', { type: 'button', class: 'pick-row pick-add', onclick: () => addNew(q) },
            h('span', { class: 'check' }, '+'),
            h('span', { class: 'pr-main' }, h('span', { class: 'lr-name' }, `Add “${q}”`),
              h('span', { class: 'crumb' }, c ? `Saves it to your technique list under ${c.name}` : 'Saves it to your technique list'))));
        }
        if (!pool.length) {
          if (!q) list.append(empty('No techniques yet', 'Type one in the box above to add it. It will be saved here for next time.'));
          return;
        }
        const shown = pool.filter(t => (!pcat || gcat(t) === pcat) && (!ql || `${t.name} ${catById(t.cat) ? crumb(t) : ''} ${arr(t.tags).join(' ')}`.toLowerCase().includes(ql)));
        techGroups(shown).forEach(g => {
          if (g.title) list.append(h('div', { class: 'group-head' }, h('span', null, g.title)));
          g.items.forEach(t => list.append(row(t.name)));
        });
        if (!shown.length && !q) list.append(empty('Nothing here', 'Pick another category.'));
      }

      $('#pickDone').onclick = () => finish(chosen.slice());
      $('#pickCancel').onclick = () => finish(null);
      search.oninput = draw;
      search.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); addNew(search.value); } };
      updateDone(); draw();
      sheet.hidden = false;
      document.body.classList.add('noscroll');
      $('.sheet-body').scrollTop = 0;
    });
  }

  // Technique list, technique page and technique editor.
  // Classes store technique NAMES; the list adds what it is, key details and a link.
  const techByName = n => state.techniques.find(t => sameName(t.name, n)) || null;
  // Group techniques the way the category list is ordered: "Guard › Closed guard", then "Guard", ..., then Other.
  // Only shows headings once at least one technique has a category.
  function techGroups(list) {
    const sorted = list.slice().sort(byName);
    if (!sorted.some(t => catById(t.cat))) return [{ title: null, items: sorted }];
    const out = [];
    state.cats.forEach(c => {
      const inCat = sorted.filter(t => gcat(t) === c.id);
      c.subs.forEach(sb => out.push({ title: `${c.name} › ${sb.name}`, items: inCat.filter(t => gsub(t) === sb.id) }));
      out.push({ title: c.name, items: inCat.filter(t => !gsub(t)) });
    });
    out.push({ title: 'Other', items: sorted.filter(t => gcat(t) === NONE) });
    return out.filter(g => g.items.length);
  }
  const getTech = id => state.techniques.find(t => t.id === id) || null;
  const techUses = n => state.classes.filter(c => c.blocks.some(b => b.techs.some(t => sameName(t, n)))).length;
  let techId = null, techEditing = null, techFrom = null;

  function openTech(id, from) { techId = id; techFrom = from || null; go('tech'); }

  function techRow(t, withSub, from) {
    const n = techUses(t.name);
    const sc = withSub && gsub(t) ? catById(t.cat).subs.find(x => x.id === t.sub).name : '';
    const sub = [sc, t.desc ? t.desc.split('\n')[0] : (sc ? '' : 'No details yet'), n && plural(n, 'class', 'classes')].filter(Boolean).join(' · ');
    return h('button', { type: 'button', class: 'tech-row', onclick: () => openTech(t.id, from) },
      h('div', { class: 'cc-main' }, h('span', { class: 'tr-name' }, t.name), h('span', { class: 'cc-sub' }, sub)),
      goodLinks(t).length ? h('span', { class: 'link-ico', 'aria-label': 'Has links' }, '↗') : null,
      h('span', { class: 'chev' }, '›'));
  }

  // Technique list works like the Games tab: categories first ('home'), then one category ('cat'), or everything ('all').
  let tlib = { mode: 'home', cat: null };
  function setTechLib(mode, cat) {
    tlib = { mode, cat: cat || null };
    $('#techSearch').value = '';
    go('techs');
  }
  function techLibTitle() {
    if (tlib.mode === 'all') return 'All techniques';
    if (tlib.mode === 'cat') return tlib.cat === NONE ? 'Other techniques' : (catById(tlib.cat) || {}).name || 'Techniques';
    return 'Techniques';
  }

  function renderTechs() {
    if (tlib.mode === 'cat' && tlib.cat !== NONE && !catById(tlib.cat)) tlib = { mode: 'home', cat: null };
    const cat = tlib.mode === 'cat' ? catById(tlib.cat) : null;
    $('#title').textContent = techLibTitle();
    $('#addTechBtn').textContent = cat ? `+ Add a technique to ${cat.name}` : '+ Add a technique';
    $('#techSearch').placeholder = tlib.mode === 'cat' ? `Search in ${techLibTitle()}` : 'Search techniques';
    const jump = $('#techJump');
    jump.replaceChildren(); jump.hidden = true;

    const q = $('#techSearch').value.trim().toLowerCase();
    const scope = state.techniques.filter(t => tlib.mode !== 'cat' || gcat(t) === tlib.cat);
    const visible = scope.filter(t => !q || `${t.name} ${crumb(t)} ${arr(t.tags).join(' ')} ${t.desc} ${t.details}`.toLowerCase().includes(q));

    const byCategory = items => [
      ...state.cats.map(c => ({ key: c.id, title: c.name, items: items.filter(t => gcat(t) === c.id) })),
      { key: NONE, title: 'Other', items: items.filter(t => gcat(t) === NONE) }];
    const bySub = items => cat && cat.subs.length
      ? [...cat.subs.map(sb => ({ key: sb.id, title: sb.name, items: items.filter(t => gsub(t) === sb.id) })),
         { key: NONE, title: 'General', items: items.filter(t => !gsub(t)) }]
      : [{ key: 'all', title: null, items }];
    function groups(list, withJump, withSub) {
      const heads = {}, jumps = [], out = [];
      list.filter(gr => gr.items.length).forEach(gr => {
        if (gr.title) {
          heads[gr.key] = h('div', { class: 'group-head' }, h('span', null, gr.title), h('span', { class: 'c' }, gr.items.length));
          out.push(heads[gr.key]);
          jumps.push([gr.key, gr.title, gr.items.length]);
        }
        out.push(h('div', { class: 'card list techs' }, gr.items.sort(byName).map(t => techRow(t, withSub))));
      });
      if (withJump && jumps.length >= 3) {
        jump.replaceChildren(...jumps.map(([key, title, n]) =>
          chip(title, false, () => heads[key].scrollIntoView({ behavior: 'smooth', block: 'start' }), n)));
        jump.hidden = false;
      }
      return fill($('#techList'), ...out);
    }

    // Searching: matches grouped (inside this category if you're in one)
    if (q) {
      if (!visible.length) return fill($('#techList'), empty('No matches', 'Try a different search.'));
      return tlib.mode === 'cat' ? groups(bySub(visible), false, false) : groups(byCategory(visible), false, true);
    }

    if (tlib.mode === 'home') {
      const counts = {};
      state.techniques.forEach(t => { const k = gcat(t); counts[k] = (counts[k] || 0) + 1; });
      return fill($('#techList'),
        state.techniques.length
          ? catRow('All techniques', state.techniques.length, 'Everything in one list', () => setTechLib('all'), ' all')
          : empty('No techniques yet', 'Add one here, or add them while planning a class.'),
        ...state.cats.map(c => catRow(c.name, counts[c.id] || 0, c.subs.map(sb => sb.name).join(' · '), () => setTechLib('cat', c.id))),
        counts[NONE] ? catRow('Other', counts[NONE], 'No category', () => setTechLib('cat', NONE)) : null,
        allTags().length ? catRow('Browse by tag', allTags().length, tagSample(allTags()), openTags, ' tags') : null);
    }

    if (tlib.mode === 'all') return groups(byCategory(visible), true, true);

    // One category
    if (!scope.length) return fill($('#techList'), empty('No techniques here yet', 'Tap the button above to add one to this category.'));
    groups(bySub(visible), true, false);
  }
  $('#techSearch').addEventListener('input', renderTechs);
  $('#addTechBtn').addEventListener('click', () => startTechEdit(null));

  function renderTech() {
    const t = getTech(techId);
    if (!t) return go('techs');
    const n = techUses(t.name);
    fill($('#techBody'),
      h('div', { class: 'crumb big' }, catById(t.cat) ? 'Technique · ' + crumb(t) : 'Technique'),
      h('h2', { class: 'gname' }, t.name),
      tagChips(t),
      h('div', { class: 'meta' }, n ? `Used in ${plural(n, 'class', 'classes')}` : 'Not used in a class yet'),
      ...linkButtons(t),
      t.desc || t.details
        ? h('div', { class: 'card blocks' }, block('What it is', t.desc), block('Key details', t.details))
        : h('div', { class: 'card muted-card' }, 'No details yet. Tap Edit to explain the technique and add a link.'),
      h('div', { class: 'section-title' }, 'I’m working on'),
      ...state.focus.filter(f => isMine(f) && f.status === 'active' && f.kind === 'technique' && sameName(f.topic, t.name))
        .sort(recent).map(f => focusCard(f, 'tech')),
      h('button', { type: 'button', class: 'secondary add-focus', onclick: () => startFocus({ kind: 'technique', topic: t.name }, 'tech') },
        '+ Something to work on'),
      h('div', { class: 'actions' },
        h('button', { type: 'button', class: 'secondary', onclick: () => shareText(t.name, techToText(t)) }, 'Share as text')));
  }

  function techToText(t) {
    const parts = [t.name];
    if (catById(t.cat)) parts.push(crumb(t));
    const sec = (l, v) => { if (v) parts.push('', l.toUpperCase(), v); };
    sec('What it is', t.desc);
    sec('Key details', t.details);
    sec('Tags', arr(t.tags).join(', '));
    sec('Links', linkLines(t));
    return parts.join('\n');
  }

  function startTechEdit(id) {
    techEditing = id;
    go('techEdit');
  }

  function renderTechEdit() {
    const t = techEditing ? getTech(techEditing) : { name: '', cat: tlib.mode === 'cat' && tlib.cat !== NONE ? tlib.cat : null, sub: null, desc: '', details: '', urls: [] };
    if (!t) return go('techs');
    $('#tName').value = t.name;
    fillCat(t.cat, t.sub, 't');
    $('#tDesc').value = t.desc;
    $('#tDetails').value = t.details;
    techUrls = arr(t.urls).map(x => ({ url: x.url, label: x.label }));
    techTags = arr(t.tags).slice();
    renderTagEditor($('#tTags'), techTags);
    renderLinkRows($('#tLinks'), techUrls);
    $('#tSave').textContent = techEditing ? 'Save changes' : 'Save technique';
    $('#tDelete').hidden = !techEditing;
    ['#tDesc', '#tDetails'].forEach(s => autosize($(s)));
  }
  ['#tDesc', '#tDetails'].forEach(s => $(s).addEventListener('input', e => autosize(e.target)));

  function saveTech() {
    const name = tidy($('#tName').value);
    if (!name) { toast('Give the technique a name'); $('#tName').focus(); return; }
    const urls = readLinkRows($('#tLinks'), techUrls);
    if (urls === null) return;
    if (state.techniques.some(x => x.id !== techEditing && sameName(x.name, name))) { toast('That technique is already in the list'); return; }
    const data = { name, cat: $('#tCat').value || null, sub: $('#tSub').value || null, tags: readTags($('#tTags'), techTags), desc: clean($('#tDesc').value.trim()), details: clean($('#tDetails').value.trim()), urls, updated: Date.now() };
    let t;
    if (techEditing) {
      t = getTech(techEditing);
      if (!t) { toast('This technique was removed on another device'); techEditing = null; return go('techs'); }
      const old = t.name;
      Object.assign(t, data);
      // Renaming: update your own classes that use the old name.
      if (old !== name) state.focus.filter(f => isMine(f) && f.kind === 'technique' && sameName(f.topic, old))
        .forEach(f => { f.topic = name; f.updated = Date.now(); });
      if (old !== name) state.classes.filter(isMine).forEach(c => {
        let hit = false;
        c.blocks.forEach(b => { b.techs = b.techs.map(x => (sameName(x, old) ? (hit = true, name) : x)); });
        if (hit) c.updated = Date.now();
      });
    } else {
      t = canonTech(uid(), Object.assign({ created: Date.now() }, data));
      state.techniques.push(t);
    }
    save();
    document.activeElement && document.activeElement.blur();
    toast('Saved');
    techEditing = null;
    techId = t.id;
    go('tech');
  }
  $('#techForm').addEventListener('submit', ev => { ev.preventDefault(); saveTech(); });
  $('#tDelete').addEventListener('click', () => {
    const t = getTech(techEditing);
    if (!t) return;
    const n = techUses(t.name);
    if (!confirm(`Delete "${t.name}" from the technique list?${n ? ' Classes that use it keep the name.' : ''}`)) return;
    state.techniques = state.techniques.filter(x => x.id !== t.id);
    save();
    techEditing = null; techId = null;
    toast('Technique deleted');
    go('techs');
  });

  // ---------- tags ----------
  // A tag page shows every technique and game with that tag, whatever their category.
  let tagName = '', tagPrev = 'library', tagsPrev = 'library', tagTab = 'library';
  const tagSample = list => list.slice().sort((a, b) => (b.games + b.techs) - (a.games + a.techs)).slice(0, 4).map(t => t.name).join(' · ');
  const tagCount = t => [t.techs && plural(t.techs, 'technique'), t.games && plural(t.games, 'game')].filter(Boolean).join(' · ');

  function openTag(name) {
    if (view !== 'tag') { tagPrev = view; tagTab = TAB_OF() || 'library'; }
    tagName = name;
    go('tag');
  }
  function openTags() {
    tagsPrev = view; tagTab = TAB_OF() || 'library';
    $('#tagSearch').value = '';
    go('tags');
  }
  function tagChips(o) {
    const list = arr(o.tags);
    if (!list.length) return null;
    return h('div', { class: 'tag-row show' }, ...list.map(t => h('button', { type: 'button', class: 'tag', onclick: () => openTag(t) }, t)));
  }

  function renderTags() {
    const q = $('#tagSearch').value.trim().toLowerCase();
    const all = allTags();
    const list = all.filter(t => !q || t.name.toLowerCase().includes(q));
    $('#tagSearch').hidden = all.length < 8 && !q;
    if (!all.length) return fill($('#tagList'), empty('No tags yet', 'Add tags when you edit a game or technique.'));
    if (!list.length) return fill($('#tagList'), empty('No matches', 'Try a different search.'));
    fill($('#tagList'), ...list.map(t => catRow(t.name, t.games + t.techs, tagCount(t), () => openTag(t.name))));
  }
  $('#tagSearch').addEventListener('input', renderTags);

  function renderTag() {
    const techs = state.techniques.filter(t => hasTag(t, tagName)).sort(byName);
    const games = state.games.filter(g => hasTag(g, tagName)).sort(byName);
    const known = allTags().find(t => t.name.toLowerCase() === tagName.toLowerCase());
    if (known) tagName = known.name;
    $('#title').textContent = tagName;
    const head = (label, n) => h('div', { class: 'group-head' }, h('span', null, label), h('span', { class: 'c' }, n));
    fill($('#tagBody'),
      !techs.length && !games.length ? empty('Nothing has this tag now', 'It may have been removed on another device.') : null,
      techs.length ? head('Techniques', techs.length) : null,
      techs.length ? h('div', { class: 'card list techs' }, techs.map(t => techRow(t, false, 'tag'))) : null,
      games.length ? head('Games', games.length) : null,
      ...games.map(g => gameCard(g, 'tag')),
      techs.length || games.length ? h('div', { class: 'actions' },
        h('button', { type: 'button', class: 'secondary', onclick: renameTag }, 'Rename this tag'),
        h('button', { type: 'button', class: 'danger-link', onclick: removeTag }, 'Remove this tag from everything')) : null);
  }
  // Rename (or merge into another tag by giving its name) on every game and technique.
  function renameTag() {
    const v = prompt('New name for this tag', tagName);
    const n = v == null ? '' : v.trim().replace(/\s+/g, ' ').replace(/^#/, '').slice(0, 40);
    if (!n || n === tagName) return;
    const other = allTags().find(t => t.name.toLowerCase() === n.toLowerCase() && t.name.toLowerCase() !== tagName.toLowerCase());
    const target = other ? other.name : n;
    [...state.games, ...state.techniques].forEach(o => {
      if (!hasTag(o, tagName)) return;
      o.tags = canonTags(o.tags.map(t => (t.toLowerCase() === tagName.toLowerCase() ? target : t)));
      o.updated = Date.now();
    });
    save();
    tagName = target;
    toast(other ? `Merged into ${target}` : 'Tag renamed');
    renderTag();
  }
  function removeTag() {
    const items = [...state.games, ...state.techniques].filter(o => hasTag(o, tagName));
    if (!confirm(`Remove the tag "${tagName}" from ${plural(items.length, 'item')}? The games and techniques stay.`)) return;
    items.forEach(o => { o.tags = o.tags.filter(t => t.toLowerCase() !== tagName.toLowerCase()); o.updated = Date.now(); });
    save();
    toast('Tag removed');
    go(tagPrev === 'tag' ? 'library' : tagPrev);
  }

  // ---------- working on ----------
  // Personal training focus points: a detail in a technique, a concept, or anything else.
  // Private unless you choose to let other coaches see it. Only the person who wrote one can change it.
  const getFocus = id => state.focus.find(f => f.id === id) || null;
  const kindName = k => (FOCUS_KINDS.find(x => x[0] === k) || FOCUS_KINDS[2])[1];
  const FSCOPE_KEY = 'gamebook.focusScope';
  let focusScope = (() => { try { return localStorage.getItem(FSCOPE_KEY) || 'mine'; } catch (e) { return 'mine'; } })();
  let focusId = null, focusFrom = null, fdraft = null;

  function openFocus(id, from) { focusId = id; focusFrom = from || 'focus'; go('focusItem'); }
  function focusBack() {
    if (focusFrom === 'tech' && getTech(techId)) go('tech');
    else if (focusFrom === 'classes') go('classes');
    else go('focus');
  }
  const lastCheck = f => f.log.reduce((a, n) => (n.ts > a.ts ? n : a), { ts: 0, date: '' });
  const recent = (a, b) => (b.updated || b.created) - (a.updated || a.created);

  function focusCard(f, from) {
    const lc = lastCheck(f);
    const meta = [
      !isMine(f) && (f.ownerName || 'Another coach'),
      f.status === 'done' ? (f.doneAt ? 'Got it ' + fmtDay(new Date(f.doneAt).toLocaleDateString('en-CA')) : 'Got it') : null,
      f.log.length ? plural(f.log.length, 'check-in') + (lc.date ? ' · last ' + fmtDay(lc.date) : '') : null,
      isMine(f) && f.shared ? 'Coaches can see' : null
    ].filter(Boolean).join(' · ');
    return h('button', { type: 'button', class: 'focus-card' + (f.status === 'done' ? ' done' : ''), onclick: () => openFocus(f.id, from) },
      h('div', { class: 'fc-main' },
        h('div', { class: 'fc-top' }, h('span', { class: 'kind ' + f.kind }, kindName(f.kind)), f.topic ? h('span', { class: 'fc-topic' }, f.topic) : null),
        h('div', { class: 'fc-text' }, f.text),
        meta ? h('div', { class: 'cc-sub' }, meta) : null),
      h('span', { class: 'chev' }, '›'));
  }

  // The "Working on" section at the top of the Classes tab: your current items, newest first.
  function focusSection() {
    const mine = state.focus.filter(f => isMine(f) && f.status === 'active').sort(recent);
    const shown = mine.slice(0, 3);
    const others = state.focus.some(f => !isMine(f));
    const done = state.focus.some(f => isMine(f) && f.status === 'done');
    return [
      h('div', { class: 'group-head' }, h('span', null, 'Working on'), mine.length ? h('span', { class: 'c' }, mine.length) : null),
      ...(shown.length ? shown.map(f => focusCard(f, 'classes'))
        : [h('div', { class: 'conn-none' }, 'Nothing yet. Add a detail, concept or idea you want to work on in your own training.')]),
      h('div', { class: 'focus-actions' },
        h('button', { type: 'button', class: 'secondary', onclick: () => startFocus({}, 'classes') }, '+ Add'),
        mine.length > 3 || done || others
          ? h('button', { type: 'button', class: 'secondary', onclick: () => go('focus') },
              mine.length > 3 ? `See all ${mine.length}` : done ? 'See all & got it' : 'See all')
          : null)
    ];
  }

  function renderFocusList() {
    const others = state.focus.some(f => !isMine(f));
    const all = others && focusScope === 'all';
    const scope = state.focus.filter(f => all || isMine(f));
    const active = scope.filter(f => f.status === 'active').sort(recent);
    const done = scope.filter(f => f.status === 'done').sort((a, b) => b.doneAt - a.doneAt);
    const setScope = v => { focusScope = v; try { localStorage.setItem(FSCOPE_KEY, v); } catch (e) { /* ignore */ } renderFocusList(); };
    const head = (label, n) => h('div', { class: 'group-head' }, h('span', null, label), n ? h('span', { class: 'c' }, n) : null);
    fill($('#focusList'),
      h('button', { type: 'button', class: 'primary plan-btn', onclick: () => startFocus({}, 'focus') }, '+ Something to work on'),
      others ? h('div', { class: 'chips scope' },
        chip('Mine', !all, () => setScope('mine')),
        chip('All coaches', all, () => setScope('all'))) : null,
      head('Working on', active.length),
      ...(active.length ? active.map(f => focusCard(f, 'focus')) : [h('div', { class: 'conn-none' }, 'Nothing right now.')]),
      done.length ? head('Got it', done.length) : null,
      ...done.map(f => focusCard(f, 'focus')),
      h('p', { class: 'hint' }, all ? 'Other coaches’ items show here only when they choose to share them.'
        : 'Only you can see these unless you choose “Other coaches can see” on an item.'));
  }

  function renderFocus() {
    const f = getFocus(focusId);
    if (!f) return go('focus');
    const mine = isMine(f);
    $('#topAction').hidden = !mine;
    const tech = f.kind === 'technique' && f.topic ? techByName(f.topic) : null;
    const input = h('textarea', { id: 'checkInput', rows: '2', placeholder: 'How did it go? What did you notice?' });
    input.addEventListener('input', () => autosize(input));
    const redraw = () => { const y = window.scrollY; renderFocus(); window.scrollTo(0, y); };
    const addCheck = () => {
      const text = clean(input.value.trim());
      if (!text) return toast('Write a check-in first');
      f.log.push({ id: uid(), ts: Date.now(), date: todayISO(), text });
      f.updated = Date.now();
      save(); redraw(); toast('Check-in added');
    };
    const setStatus = st => {
      f.status = st; f.doneAt = st === 'done' ? Date.now() : 0; f.updated = Date.now();
      save(); redraw(); toast(st === 'done' ? 'Nice work' : 'Back on your list');
    };
    const started = f.created ? fmtDay(new Date(f.created).toLocaleDateString('en-CA')) : '';
    const log = f.log.slice().sort((a, b) => b.ts - a.ts).map(n =>
      h('div', { class: 'card note' },
        h('div', { class: 'note-head' },
          h('span', { class: 'note-date' }, fmtDay(n.date)),
          mine ? h('button', {
            type: 'button', class: 'icon-btn', 'aria-label': 'Delete check-in',
            onclick: () => {
              if (!confirm('Delete this check-in?')) return;
              f.log = f.log.filter(x => x.id !== n.id); f.updated = Date.now();
              save(); redraw();
            }
          }, '×') : null),
        h('div', { class: 'text' }, n.text)));
    fill($('#focusBody'),
      h('div', { class: 'crumb big' }, [kindName(f.kind), mine ? (f.shared ? 'Coaches can see' : 'Only you') : null].filter(Boolean).join(' · ')),
      h('h2', { class: 'gname' + (f.topic ? '' : ' as-text') }, f.topic || f.text),
      mine ? null : h('div', { class: 'coach-line' }, `Shared by ${f.ownerName || 'another coach'}`),
      h('div', { class: 'meta' }, f.status === 'done'
        ? `Got it${f.doneAt ? ' ' + fmtDay(new Date(f.doneAt).toLocaleDateString('en-CA')) : ''}${started ? ' · started ' + started : ''}`
        : started ? `Working on it since ${started}` : 'Working on it'),
      f.topic ? h('div', { class: 'card focus-text' }, f.text) : null,
      tech ? h('button', { type: 'button', class: 'tech-open', onclick: () => openTech(tech.id, 'focus') },
        h('span', null, `Open technique: ${tech.name}`), h('span', { class: 'chev' }, '›')) : null,
      mine ? h('button', { type: 'button', class: f.status === 'done' ? 'secondary' : 'primary got-it', onclick: () => setStatus(f.status === 'done' ? 'active' : 'done') },
        f.status === 'done' ? 'Back to working on it' : '✓ Got it') : null,
      mine || f.log.length ? h('div', { class: 'section-title' }, 'Check-ins') : null,
      mine ? h('div', { class: 'card note-add' }, input, h('button', { type: 'button', class: 'primary', onclick: addCheck }, 'Add check-in')) : null,
      ...(log.length ? log : mine ? [h('div', { class: 'hint' }, 'After training, add a quick note on how it went.')] : []),
      h('div', { class: 'actions' },
        mine ? null : h('button', { type: 'button', class: 'secondary', onclick: () => {
          const c = canonFocus(uid(), { kind: f.kind, topic: f.topic, text: f.text, owner: myId(), ownerName: me ? me.name : '', created: Date.now(), updated: Date.now() });
          state.focus.push(c); save(); toast('Added to your list'); openFocus(c.id, 'focus');
        } }, 'Add to my list'),
        mine ? h('button', { type: 'button', class: 'danger-link', onclick: () => {
          if (!confirm('Delete this item and its check-ins?')) return;
          state.focus = state.focus.filter(x => x.id !== f.id);
          save(); toast('Deleted'); focusBack();
        } }, 'Delete') : null));
  }

  // Editor. fdraft holds what's typed so switching the kind doesn't lose it.
  function startFocus(init, from) {
    focusFrom = from || 'focus';
    fdraft = Object.assign({ id: null, kind: 'technique', topic: '', text: '', shared: false }, init);
    go('focusEdit');
  }
  function editFocus(id) {
    const f = getFocus(id);
    if (!f || !isMine(f)) return;
    fdraft = { id: f.id, kind: f.kind, topic: f.topic, text: f.text, shared: f.shared };
    go('focusEdit');
  }
  function renderFocusEdit() {
    if (!fdraft) return go('focus');
    const d = fdraft;
    const text = h('textarea', { id: 'fxText', rows: '3', placeholder: d.kind === 'technique' ? 'e.g. Pull them forward more and look away.'
      : d.kind === 'concept' ? 'e.g. Force them flat, square to the mat, before settling the pin.' : 'e.g. Breathe and stay calm under side control.' });
    text.value = d.text;
    text.addEventListener('input', () => { d.text = text.value; autosize(text); });
    const topic = h('input', { type: 'text', id: 'fxTopic', value: d.topic, autocapitalize: 'sentences', enterkeyhint: 'next',
      placeholder: d.kind === 'concept' ? 'e.g. Pinning' : 'e.g. Breathing' });
    topic.addEventListener('input', () => { d.topic = topic.value; });
    const pickTech = async () => {
      const res = await pickTechniques(d.topic ? [d.topic] : []);
      if (!res) return;
      d.topic = res.length ? res[res.length - 1] : '';
      renderFocusEdit();
    };
    const setKind = k => {
      if (k === d.kind) return;
      if (k === 'technique' || d.kind === 'technique') d.topic = ''; // a technique name isn't a concept name and vice versa
      d.kind = k; renderFocusEdit();
    };
    fill($('#focusForm'),
      h('div', { class: 'field' }, h('span', null, 'What kind?'),
        h('div', { class: 'chips' }, ...FOCUS_KINDS.map(([k, label]) => chip(label, d.kind === k, () => setKind(k))))),
      d.kind === 'technique'
        ? h('div', { class: 'field' }, h('span', null, 'Technique'),
            h('button', { type: 'button', class: 'pick-tech' + (d.topic ? '' : ' empty'), onclick: pickTech },
              h('span', null, d.topic || 'Choose a technique'), h('span', { class: 'chev' }, '›')))
        : h('label', { class: 'field' }, h('span', null, d.kind === 'concept' ? 'Concept' : 'Topic', h('em', null, ' optional')), topic),
      h('label', { class: 'field' }, h('span', null, 'What I’m working on'), text),
      h('div', { class: 'field' }, h('span', null, 'Who can see it'),
        h('div', { class: 'chips' },
          chip('Only me', !d.shared, () => { d.shared = false; renderFocusEdit(); }),
          chip('Other coaches can see', d.shared, () => { d.shared = true; renderFocusEdit(); }))),
      h('button', { type: 'button', class: 'primary', onclick: saveFocus }, d.id ? 'Save changes' : 'Save'));
    autosize(text);
  }
  function saveFocus() {
    const d = fdraft;
    if (!d) return;
    d.text = clean(str(d.text).trim());
    d.topic = tidy(d.topic);
    if (!d.text) { toast('Write what you’re working on'); $('#fxText').focus(); return; }
    let f;
    if (d.id) {
      f = getFocus(d.id);
      if (!f) { toast('This item was removed on another device'); fdraft = null; return go('focus'); }
      Object.assign(f, { kind: d.kind, topic: d.topic, text: d.text, shared: d.shared, updated: Date.now() });
    } else {
      f = canonFocus(uid(), { kind: d.kind, topic: d.topic, text: d.text, shared: d.shared, owner: myId(), ownerName: me ? me.name : '',
        created: Date.now(), updated: Date.now() });
      state.focus.push(f);
    }
    save();
    document.activeElement && document.activeElement.blur();
    fdraft = null;
    toast('Saved');
    focusId = f.id;
    go('focusItem');
  }

  // ---------- backup ----------
  // Asks the live site which version is current, to tell you whether this phone is up to date.
  async function checkLatest() {
    const el = $('#versionCheck');
    el.textContent = '';
    if (!navigator.onLine) return;
    try {
      const txt = await (await fetch('sw.js', { cache: 'no-store' })).text();
      const m = txt.match(/gamebook-v(\d+)/);
      if (!m) return;
      const latest = Number(m[1]), mine = Number(VERSION.split('.')[1]);
      el.classList.toggle('stale', latest > mine);
      el.textContent = latest > mine
        ? `Version 1.${latest} is available. Close and reopen the app to update.`
        : 'Up to date.';
    } catch (e) { /* offline or blocked: just show the version */ }
  }
  function renderBackup() {
    const last = localStorage.getItem(BACKUP_KEY);
    const nNotes = state.games.reduce((n, g) => n + g.notes.length, 0);
    const what = `${plural(state.games.length, 'game')}, ${plural(nNotes, 'note')}, ${plural(state.classes.length, 'class', 'classes')}`;
    $('#backupInfo').textContent = !state.games.length && !state.classes.length
      ? 'Nothing to back up yet.'
      : last
        ? `${what}. Last backup: ${new Date(Number(last)).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}`
        : `${what}. No backup yet.`;
    $('#about').textContent = `Game Book ${VERSION}. ${sync.user && sync.ready ? 'Synced to your account.' : 'Stored on this device.'}`;
    checkLatest();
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
    if (!state.games.length && !state.classes.length) return toast('Nothing to back up yet');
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
      urls: canonLinks(b).map(x => ({ url: safeUrl(x.url), label: x.label })).filter(x => x.url),
      links: (Array.isArray(b.links) ? b.links : []).filter(Boolean).map(String), tags: canonTags(b.tags),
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
      let nClasses = 0;
      arr(data.classes).forEach(bc => {
        if (!bc || !bc.id) return;
        const c = canonClass(bc.id, bc), lc = getClass(c.id);
        if (!isMine(c) || (lc && !isMine(lc))) return; // other coaches' classes come from sync, not backups
        if (!lc) { state.classes.push(c); nClasses++; }
        else if (c.updated > lc.updated) { Object.assign(lc, c); nClasses++; }
      });
      arr(data.techniques).forEach(bt => {
        if (!bt || !bt.id || !bt.name) return;
        const t = canonTech(bt.id, bt), lt = getTech(t.id);
        if (lt) { if (t.updated > lt.updated) Object.assign(lt, t); }
        else if (!techByName(t.name)) state.techniques.push(t);
      });
      arr(data.focus).forEach(bf => {
        if (!bf || !bf.id) return;
        const f = canonFocus(bf.id, bf), lf = getFocus(f.id);
        if (!isMine(f) || (lf && !isMine(lf))) return; // other coaches' items come from sync, not backups
        if (!lf) state.focus.push(f);
        else if (f.updated > lf.updated) Object.assign(lf, f);
      });
      save(); renderBackup();
      const parts = [added + updated && plural(added + updated, 'game'), nClasses && plural(nClasses, 'class', 'classes')].filter(Boolean);
      toast(parts.length ? `Restored ${parts.join(' and ')}` : 'Everything was already here');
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

  const canonGame = (id, d) => ({
    id: String(id), name: str(d.name), cat: d.cat || null, sub: d.sub || null,
    level: LEVELS.some(l => l[0] === d.level) ? d.level : '',
    desc: str(d.desc), constraints: str(d.constraints), goal: str(d.goal), coaching: str(d.coaching), urls: canonLinks(d),
    tags: canonTags(d.tags), links: Array.isArray(d.links) ? d.links.map(String) : [],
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
    arr(st.classes).forEach(c => { docs['classes/' + c.id] = canonClass(c.id, c); });
    arr(st.techniques).forEach(t => { docs['techniques/' + t.id] = canonTech(t.id, t); });
    arr(st.focus).forEach(f => { docs['focus/' + f.id] = canonFocus(f.id, f); });
    return docs;
  }
  function remoteDocs(r) {
    const docs = {};
    if (r.cats) docs['meta/cats'] = canonCats(r.cats.cats);
    Object.entries(r.games).forEach(([id, d]) => { docs['games/' + id] = canonGame(id, d); });
    Object.entries(r.notes).forEach(([id, d]) => { if (d && d.gameId) docs['notes/' + id] = canonNote(d.gameId, d); });
    // An older cached sync.js doesn't send classes or techniques: keep this device's copies rather than wiping them.
    // Same for "Working on" when the Firestore rules don't allow it yet.
    const local = (r.classes && r.techniques && r.focus) ? null : flatten(state);
    [['classes', canonClass], ['techniques', canonTech], ['focus', canonFocus]].forEach(([k, canon]) => {
      if (r[k]) Object.entries(r[k]).forEach(([id, d]) => { if (d) docs[k + '/' + id] = canon(id, d); });
      else Object.keys(local).forEach(p => { if (p.startsWith(k + '/')) docs[p] = local[p]; });
    });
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
    // Deep copies, so editing a class never changes sync.base behind our back.
    const pick = pre => Object.keys(docs).filter(p => p.startsWith(pre)).map(p => JSON.parse(JSON.stringify(docs[p])))
      .sort((x, y) => x.created - y.created || x.id.localeCompare(y.id));
    return { cats, games, classes: pick('classes/'), techniques: pick('techniques/'), focus: pick('focus/') };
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
      // Another coach's class or item: only they can write it, and the server copy is the truth.
      if (/^(classes|focus)\//.test(p) && !isMine(local[p])) continue;
      if (!(p in out)) out[p] = local[p];
      else if (/^(games|classes|techniques|focus)\//.test(p) && local[p].updated > out[p].updated) out[p] = local[p];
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

  // While the rules refuse "Working on", keep those changes on this device and merge them in once allowed.
  function writable({ up, del }) {
    if (!sync.focusDenied) return { up, del };
    const isF = p => p.startsWith('focus/');
    if (up.some(([p]) => isF(p)) || del.some(isF)) try { localStorage.setItem(DIRTY_KEY, '1'); } catch (e) { /* ignore */ }
    return { up: up.filter(([p]) => !isF(p)), del: del.filter(p => !isF(p)) };
  }
  function pushChanges() {
    if (!sync.on) return;
    if (!sync.ready) { try { localStorage.setItem(DIRTY_KEY, '1'); } catch (e) { /* ignore */ } return; }
    const next = flatten(state);
    const { up, del } = writable(diffDocs(next, sync.base));
    if (!up.length && !del.length) { sync.base = next; return; }
    sync.base = next;
    sync.pending = true;
    refreshSyncUI();
    Sync.write(up, del).catch(syncWriteError);
  }
  function syncWriteError(err) {
    console.error(err);
    toast(err && err.code === 'permission-denied'
      ? (sync.focusDenied ? "“Working on” can't sync until the Firebase rules are updated" : "This account can't change the shared library")
      : "Couldn't sync. It will retry.");
  }

  function applyIncoming(docs) {
    const next = inflate(docs, state.cats);
    if (docsKey(flatten(next)) === docsKey(flatten(state))) return;
    state = next;
    try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (e) { /* ignore */ }
    rerenderAfterRemote();
  }

  function rerenderAfterRemote() {
    if (view === 'edit' || view === 'classEdit' || view === 'techEdit' || view === 'focusEdit') return; // never disturb a form someone is typing in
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
    } else if (view === 'class') {
      if (!getClass(classId)) { toast('This class was removed on another device'); return go('classes'); }
      const box = $('#classNotes');
      if (box && (document.activeElement === box || box.value !== box.dataset.saved)) {
        // Keep half-typed notes: redraw everything but leave the notes box alone.
        if (document.activeElement === box) return;
        const keep = box.value; renderClass(); const n = $('#classNotes'); n.value = keep; autosize(n);
      } else renderClass();
    } else if (view === 'tech') {
      if (!getTech(techId)) { toast('This technique was removed on another device'); return go('techs'); }
      renderTech();
    } else if (view === 'focusItem') {
      if (!getFocus(focusId)) { toast('This item was removed'); return go('focus'); }
      const box = $('#checkInput');
      if (box && document.activeElement === box) return; // typing a check-in
      const keep = box ? box.value : '';
      renderFocus();
      if (keep) { const n = $('#checkInput'); n.value = keep; autosize(n); }
    } else if (view === 'focus') renderFocusList();
    else if (view === 'tag') renderTag();
    else if (view === 'tags') { if (document.activeElement !== $('#tagSearch')) renderTags(); }
    else if (view === 'classes') renderClasses();
    else if (view === 'techs') {
      const a = document.activeElement;
      renderTechs();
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
    const firstReady = !sync.ready;
    if (!sync.ready) {
      claimClasses(); // so classes made on this device go up already marked as this coach's
      const migrated = localStorage.getItem(migratedKey()) === '1';
      const dirty = localStorage.getItem(DIRTY_KEY) === '1';
      if (!migrated && !r.fromServer) { refreshSyncUI(); return; } // first time: wait for the real server copy
      if (!migrated || dirty) {
        incoming = mergeDocs(flatten(state), remote);
        const { up, del } = writable(diffDocs(incoming, remote));
        if (up.length || del.length) { sync.pending = true; Sync.write(up, del).catch(syncWriteError); }
      }
      try { localStorage.setItem(migratedKey(), '1'); localStorage.removeItem(DIRTY_KEY); } catch (e) { /* ignore */ }
      sync.ready = true;
      sync.status = 'ready';
    }
    sync.base = incoming;
    applyIncoming(incoming);
    if (firstReady && claimClasses()) { save(); rerenderAfterRemote(); }
    // "Working on" isn't reaching the server yet: merge again next time so nothing written meanwhile is lost.
    if (sync.focusDenied) try { localStorage.setItem(DIRTY_KEY, '1'); } catch (e) { /* ignore */ }
    refreshSyncUI();
  }

  function onAuth(u) {
    if (u && u.verified) setMe(u);
    sync.user = u; sync.ready = false; sync.base = null; sync.pending = false; sync.fromServer = false; sync.focusDenied = false;
    sync.busy = false;
    sync.status = !u ? 'signedout' : u.verified ? 'connecting' : 'unverified';
    refreshSyncUI(true);
  }
  // The Firestore rules don't have the "Working on" section yet: everything else still syncs.
  function onFocusError(err) {
    console.error(err);
    sync.focusDenied = true;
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
    if (sync.focusDenied && sync.status === 'ready') rows.push(h('div', { class: 'sync-msg' },
      '“Working on” is saved on this device only until the Firebase rules are updated (see the README).'));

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
  if (sync.on) Sync.init({ onAuth, onRemote, onError: onSyncError, onFocusError });
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
  if ('serviceWorker' in navigator) window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
})();
