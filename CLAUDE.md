# Game Book (BJJ constraint-led games library)

Personal PWA for a jiu-jitsu instructor. Library of constraint-led games used on an iPhone.
Hosted on GitHub Pages, installed via Safari > Share > Add to Home Screen. No paid Apple account.

## Layout
Flat folder at repo root (owner struggles with subfolders on GitHub uploads; keep it flat).
index.html, styles.css, app.js (whole app, one IIFE), sw.js (service worker), sync.js (BUILT bundle, do not hand-edit),
firebase-config.js (owner's REAL Firebase settings, never overwrite or commit placeholders over it),
firestore.rules, manifest.webmanifest, icon-180/192/512.png, README.md.
tools/sync-src/ holds the source for sync.js (not deployed; keep it out of the Pages root if flat layout matters, or just leave it).

## Rebuild sync.js (only if sync code changes)
cd tools/sync-src && npm install && npx esbuild sync.js --bundle --minify --format=iife --target=es2020 --outfile=../../sync.js
(Do not use target safari14; idb syntax fails.) Node is not installed on the owner's Mac; download a temporary copy to the scratchpad to build or run Playwright. Exposes window.GBSync. Firebase SDK 13.5.0.

## Data
- Local: localStorage key `gamebook.v1`.
- Cloud: Firebase Auth (Google popup + email/password fallback; Google popup inside iOS Home Screen PWA is risky) and Firestore, Spark plan, `(default)` db, project `bjj-game-book`.
- Firestore: games/{id} {id,name,cat,sub,level,desc,constraints,goal,coaching,urls:[{url,label}],tags:[str],links,created,updated} (links = game connections, urls = web links); notes/{id} {gameId,text,date,ts}; meta/cats {cats:[{id,name,subs:[{id,name}]}]}; classes/{id} {id,date,start,title,owner(uid),ownerName,blocks:[{id,label,minutes,techs:[names],games:[ids],text}],notes,created,updated}; techniques/{id} {id,name,cat,sub,tags:[str],desc,details,urls:[{url,label}],created,updated}.
- Sync = local-first. save() -> pushChanges() diffs flatten(state) vs sync.base, writes via Sync.write(upserts, deletes). Remote snapshots -> onRemote -> mergeDocs (first sync or dirty) -> applyIncoming -> rerenderAfterRemote. No pushes until first snapshot (mass-delete protection). Category list is a single doc (last write wins).
- Rules in firestore.rules: allowlist by verified email (placeholder you@gmail.com; owner pasted theirs into Firebase console).

## Features built
Two-level categories (seeded with deterministic ids like c-standup), games with description/constraints/goal/coaching, dated notes log,
Leads to / Comes from links (gold / blue) with multi-select picker, Easy/Intermediate/Advanced level (green/orange/red) with filter,
Files-app-style category browser home (category rows with counts, All games row, category page grouped by subcategory, quick-jump chips,
Back/Games re-tap returns home, search scoped to category), backup/restore/export, Sync tab.
Classes tab (class planner): dated plans with optional start time, timed blocks (default Warm-up/Technique/Games/Live rounds), techniques stored by NAME in blocks plus a reusable technique list (picker adds new names to it; renaming in the list updates classes), games picked from library, after-class notes, copy class, share as text. Unsaved class edits prompt before leaving.
Per-coach classes: owner = signing-in uid (remembered in localStorage gamebook.me); only owner edits/deletes/writes notes; others see read-only + 'Copy to my classes'. Classes tab has My classes / All coaches chips (shown once another coach has classes). Unowned classes are claimed on first sync-ready. firestore.rules has per-collection matches; classes writes require owner == auth.uid (a denied doc fails the whole write batch, so never write other coaches' classes).
Use fill(el, ...) not replaceChildren when kids can be null (replaceChildren renders null as the text "null").

## Service worker rule
sw.js cache name `gamebook-vN`. BUMP N on EVERY release or phones keep stale files. Currently v20. ALSO bump VERSION in app.js to '1.N' (same N): the Sync tab shows it and checkLatest() fetches sw.js no-store to say 'Up to date' or 'Version 1.N is available'.
Install uses Request(cache:'reload'); revalidation uses fetch(cache:'no-cache') because GitHub Pages HTTP caching made the SW cache stale.

## Testing
Playwright, 390x844 viewport, `python3 -m http.server`. Sync tested only with a mock GBSync backend (two simulated devices), not live Firebase.
Known open item: quick-jump chip scroll test showed heading at top=439 (probably page too short to scroll further; unverified).

## Deploy
Push to main; GitHub Pages serves root. Deploys sometimes time out on GitHub's side: re-run, or push a trivial commit. A `.nojekyll` file at root is recommended.
Owner is comfortable with GitHub but not the command line, so explain git steps plainly.

## Owner preferences
Mobile-first, dark theme with gold accent (#e8b04a), subtle not dramatic color changes, simple and professional.

Working on (focus/{id} {id,kind:technique|concept|other,topic,text,owner,ownerName,shared,status:active|done,doneAt,log:[{id,ts,date,text}],created,updated}): personal training items, section at top of Classes tab (focusSection), views focus/focusItem/focusEdit. Private unless shared. sync.js reads focus via TWO queries (owner==uid, shared==true) because rules only allow those; a whole-collection listener would be denied. Writes to focus go in a separate batch. If the focus listener is denied (rules not pasted), sync.js calls onFocusError: app sets sync.focusDenied, keeps focus local (writable() strips focus writes, sets DIRTY so the next launch merges). mergeDocs never resurrects/overwrites another coach's classes/focus.

Links: games and techniques have a list of web links with optional labels (urls; canonLinks migrates the old single `url` field; editor = renderLinkRows/readLinkRows; normUrl adds https://, only http/https allowed via safeUrl), each shown as a button titled with its label or 'Open link' (target _blank). Techniques have their own page (view 'tech') and editor ('techEdit'); tapping a technique on a class opens it, Back returns to the class.

Technique categories: techniques use the SAME category tree as games (cat/sub ids; fillCat(cat, sub, 't') drives #tCat/#tSub, games use prefix 'f' with #fSubWrap). Technique list is a category browser like the Games tab (tlib = {mode: home|cat|all}, setTechLib; Back steps out of a category first; '+ Add a technique to X' prefills the category; jump chips #techJump). The class picker groups by 'Category › Sub' via techGroups (headings only once any technique has a category); picker has category chips and a new technique typed there gets the selected category. Categories tab counts show games and techniques; deleting a category/sub also clears it on techniques.

Tags: games and techniques have tags[] (canonTags: trimmed, case-insensitive unique, max 30). No tag collection: allTags() derives the list. Editor renderTagEditor/readTags (#fTags, #tTags). Tag chips open view 'tag' (games + techniques with it, rename/merge, remove); 'tags' lists all (Browse by tag row on Games home and Technique home). tagPrev/tagsPrev/tagTab remember where you came from; gameFrom/techFrom = 'tag' returns there. Searches and pickers match tags. h() onclick uses addEventListener, so pass a 'from' arg instead of reassigning onclick.
