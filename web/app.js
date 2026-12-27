// Book Finder UI. Vanilla ES module, hash routing, no build step.
import { HERO, FLIP, STACK, LAMP, COMPASS } from './art.js';
const app = document.getElementById('app');
// Each navigation bumps routeGen. A GET that returns after the reader has moved to another page never resolves,
// so a slow page can no longer paint over the one she is looking at.
let routeGen = 0;
let enrichPoll = 0;
const api = async (method, url, body) => {
  const gen = routeGen;
  const r = await fetch(url, { method, headers: { 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json().catch(() => ({}));
  if (method === 'GET' && gen !== routeGen) return new Promise(() => {});
  if (!r.ok) throw new Error(j.error || r.statusText);
  return j;
};
// Button actions: one run at a time (no double submits), the button is disabled meanwhile, errors become a toast.
const busy = new WeakSet();
const act = (btn, fn) => async (...a) => {
  if (btn && busy.has(btn)) return;
  if (btn) { busy.add(btn); btn.disabled = true; }
  try { await fn(...a); }
  catch (e) { toast(e.message || 'Something went wrong'); }
  finally { if (btn) { busy.delete(btn); btn.disabled = false; } }
};
// Anything that still fails without its own handler is shown instead of disappearing into the console.
// Rating stars work from the keyboard too: Tab to a star, Enter or Space to choose it.
document.addEventListener('keydown', (e) => {
  if ((e.key === 'Enter' || e.key === ' ') && e.target.matches?.('.rating-input [data-n]')) { e.preventDefault(); e.stopPropagation(); e.target.click(); }
}, true);
window.addEventListener('unhandledrejection', (e) => { toast(e.reason?.message || 'Something went wrong'); });
const get = (u) => api('GET', u), post = (u, b) => api('POST', u, b || {}), patch = (u, b) => api('PATCH', u, b), del = (u) => api('DELETE', u);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
class Raw { constructor(s) { this.s = s; } }
const raw = (s) => new Raw(s);
const h = (strings, ...vals) => strings.map((s, i) => s + (i < vals.length ? render(vals[i]) : '')).join('');
const render = (v) => (v instanceof Raw ? v.s : Array.isArray(v) ? v.map(render).join('') : v == null || v === false ? '' : esc(v));
const fmtN = (n) => (n == null ? '?' : Number(n).toLocaleString());
const when = (iso) => new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
const toast = (msg) => { const t = document.getElementById('toast'); if (!t) return; t.textContent = msg; t.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(() => (t.hidden = true), 4000); };
const rating = (r, n) => (r ? raw(h`<span class="rating"><span class="star">★</span>${Number(r).toFixed(1)}${n != null ? raw(h`<span>· ${fmtN(n)}</span>`) : ''}</span>`) : '');
const coverImg = (src, title, cls = 'cover') => (src ? raw(h`<img class="${cls}" src="/api/cover?u=${encodeURIComponent(src)}" alt="${title}" onerror="this.outerHTML='<div class=&quot;${cls} fallback&quot;>'+this.alt.replace(/</g,'')+'</div>'">`) : raw(h`<div class="${cls} fallback">${title}</div>`));
// Minimal, safe Markdown: escape first, then paragraphs, lists, bold/italic.
function md(text) {
  const blocks = String(text || '').trim().split(/\n{2,}/);
  const inline = (t) => esc(t).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/(^|[\s(])\*(?!\s)(.+?)\*(?=[\s.,;:!?)]|$)/g, '$1<i>$2</i>').replace(/`([^`]+)`/g, '<code>$1</code>').replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>');
  return blocks.map((b) => {
    const lines = b.split('\n');
    if (lines.every((l) => /^\s*([-*•]|\d+[.)])\s+/.test(l))) {
      const ol = /^\s*\d/.test(lines[0]);
      return `<${ol ? 'ol' : 'ul'}>${lines.map((l) => `<li>${inline(l.replace(/^\s*([-*•]|\d+[.)])\s+/, ''))}</li>`).join('')}</${ol ? 'ol' : 'ul'}>`;
    }
    if (/^#{1,4}\s/.test(lines[0])) return `<h4>${inline(lines[0].replace(/^#+\s/, ''))}</h4>${lines.length > 1 ? `<p>${lines.slice(1).map(inline).join('<br>')}</p>` : ''}`;
    return `<p>${lines.map(inline).join('<br>')}</p>`;
  }).join('');
}
// POST that streams server-sent events back; onEvent gets each parsed event.
async function streamPost(url, body, onEvent) {
  const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  if (!r.ok) { const j = await r.json().catch(() => ({})); throw new Error(j.error || r.statusText); }
  const reader = r.body.getReader(); const dec = new TextDecoder(); let buf = '';
  for (;;) {
    const { value, done } = await reader.read(); if (done) break;
    buf += dec.decode(value, { stream: true });
    let i; while ((i = buf.indexOf('\n\n')) >= 0) { const chunk = buf.slice(0, i); buf = buf.slice(i + 2); if (chunk.startsWith('data: ')) { try { onEvent(JSON.parse(chunk.slice(6))); } catch {} } }
  }
}
const bar = document.getElementById('progressbar');
const setBar = (pct) => { if (pct == null) { bar.hidden = true; return; } bar.hidden = false; bar.firstElementChild.style.width = pct + '%'; };

// ---------- dialogs ----------
// One small dialog for every question the app has to ask in passing (a reason, a name, "are you sure?").
function dialogBox({ title, body = '', input = false, prefill = '', placeholder = '', ok = 'OK', cancel = 'Cancel' }) {
  return new Promise((resolve) => {
    const d = document.createElement('dialog'); d.className = 'dlg';
    d.innerHTML = h`<form method="dialog"><div class="t">${title}</div>${body ? raw(h`<div class="b">${body}</div>`) : ''}${input ? raw(h`<textarea rows="2" placeholder="${placeholder}">${prefill}</textarea>`) : ''}<div class="row" style="justify-content:flex-end;margin-top:18px">${cancel ? raw(h`<button class="btn ghost" type="button" data-x>${cancel}</button>`) : ''}<button class="btn primary">${ok}</button></div></form>`;
    document.body.appendChild(d);
    const ta = d.querySelector('textarea');
    const done = (v) => { try { d.close(); } catch {} d.remove(); resolve(v); };
    d.querySelector('[data-x]')?.addEventListener('click', () => done(input ? null : false));
    d.addEventListener('cancel', (e) => { e.preventDefault(); done(input ? null : false); });
    d.querySelector('form').addEventListener('submit', (e) => { e.preventDefault(); done(input ? ta.value.trim() : true); });
    d.addEventListener('keydown', (e) => e.stopPropagation());
    if (ta) ta.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); done(ta.value.trim()); } });
    d.showModal(); (ta || d.querySelector('.btn.primary')).focus();
  });
}
const askLine = (title, opts = {}) => dialogBox({ title, input: true, ok: 'Save', ...(typeof opts === 'string' ? { prefill: opts } : opts) });
const confirmBox = (title, opts = {}) => dialogBox({ title, ok: 'Yes', ...opts });
const infoBox = (title, body) => dialogBox({ title, body, ok: 'Close', cancel: '' });

// Answer shortcuts: 1 to 9, then a, b, c… so a long list has a key on every row.
const optKey = (i) => (i < 9 ? String(i + 1) : String.fromCharCode(65 + i - 9));
const optIndex = (e) => { if (e.ctrlKey || e.metaKey || e.altKey || e.key.length !== 1) return -1; const k = e.key.toLowerCase(); return /[1-9]/.test(k) ? Number(k) - 1 : /[a-z]/.test(k) ? k.charCodeAt(0) - 97 + 9 : -1; };

// ---------- theme ----------
const themeBtn = document.getElementById('themeBtn');
themeBtn.onclick = () => {
  const next = document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
  document.documentElement.setAttribute('data-theme', next);
  try { localStorage.setItem('bf-theme', next); } catch {}
  toast(next === 'dark' ? 'Dark theme' : 'Light theme');
};

// ---------- text size ----------
const sizeBtns = [...document.querySelectorAll('.sizes button')];
const showSize = () => { const cur = document.documentElement.getAttribute('data-size') || 'standard'; sizeBtns.forEach(b => b.setAttribute('aria-pressed', String(b.dataset.size === cur))); };
sizeBtns.forEach(b => b.onclick = () => {
  document.documentElement.setAttribute('data-size', b.dataset.size);
  try { localStorage.setItem('bf-size', b.dataset.size); } catch {}
  showSize();
});
showSize();

// Go to a page, also when it is the page already shown (setting the same hash fires no event, so nothing would redraw).
const go = (hash) => { if (location.hash === '#' + hash) router(); else location.hash = hash; };

// ---------- router ----------
const routes = { home, interview, results, shelves, profile, history, settings, book, session: results, check, followups: followupsPage, report, past, debrief: debriefPage, trainer, add: addPage };
async function router() {
  routeGen++;
  const [name, ...args] = (location.hash.slice(1) || 'home').split('/');
  document.querySelectorAll('nav a').forEach((a) => a.classList.toggle('active', a.dataset.nav === name || (['interview', 'book', 'session', 'debrief', 'followups'].includes(name) && a.dataset.nav === 'home') || (name === 'results' && a.dataset.nav === 'past') || (['history', 'report', 'trainer'].includes(name) && a.dataset.nav === 'profile') || (name === 'add' && a.dataset.nav === 'shelves')));
  window.onkeydown = null; setBar(null); document.title = 'Book Finder';
  app.className = ['interview', 'settings', 'check', 'followups', 'report', 'debrief', 'add'].includes(name) ? 'narrow' : '';
  app.innerHTML = '<p class="sec ui" style="padding:40px 0">Loading…</p>';
  try { await (routes[name] || home)(...args); } catch (e) { const stale = /no such (session|book|shelf|recommendation)/i.test(e.message || '');
    app.innerHTML = h`<div class="section"><h2>${stale ? 'This page no longer exists' : 'Something broke'}</h2><p class="sec" style="margin-top:8px">${stale ? 'The link points to something that was deleted, or that never existed on this copy of your data.' : e.message}</p><p style="margin-top:16px"><a class="btn" href="#home">Home</a></p></div>`; }
}
window.addEventListener('hashchange', router);
// Menu overflow hint on narrow screens.
{
  const nav = document.querySelector('nav');
  const edge = () => nav && nav.classList.toggle('more-right', nav.scrollLeft + nav.clientWidth < nav.scrollWidth - 4);
  nav?.addEventListener('scroll', edge, { passive: true }); window.addEventListener('resize', edge); setTimeout(edge, 0);
}

// ---------- home ----------
async function home() {
  const st = await get('/api/state');
  const recent = st.sessions.filter((s) => s.status !== 'closed').slice(0, 6);
  const first = !st.onboardingDone;
  app.innerHTML = h`
  ${st.health?.problems?.length ? raw(h`<div class="banner warn"><b>Data source problem.</b> ${st.health.problems.join(' ')} Recommendations may fail until it clears; see Settings.</div>`) : ''}
  ${st.followups ? raw(h`<div class="banner"><b>Last time I suggested ${st.followups} ${st.followups === 1 ? 'book' : 'books'}.</b> Thirty seconds on what happened teaches the tool more than anything else. <a class="btn sm primary" href="#followups">Tell me</a></div>`) : ''}
  ${st.reading?.length || st.upNext?.items?.length ? raw(nowSection(st)) : ''}
  <section class="hero">
    <div class="hero-text">
      <div class="eyebrow">${first ? 'Welcome' : 'Good to see you'}</div>
      <h1>What should you read next?</h1>
      <p class="lede">A few closed questions about how you are and what you need. Then real reviews on every candidate, and a ranked list of books with honest reasons. Or a whole path of them.</p>
      <p class="lede-small">Mood, not genre. Reviews, not ratings. Honest about the risk.</p>
    </div>
    <div class="hero-pic">${raw(HERO)}</div>
    <div class="modes-wrap">
      <div class="modes-head"><span class="eyebrow">${first ? 'Start here' : 'A new report'}</span><span class="cap sec">${first ? 'The first interview also builds your taste profile. After that, every option below ends in a page of books with real reviews.' : 'Each one ends in a page of books, with real reviews and honest reasons.'}</span></div>
      <div class="modes">
        <button class="mode primary" data-mode="full"><span class="t">${first ? 'Start the interview' : 'Find my next book'}</span><span class="d">${first ? 'About 17 questions about your taste, asked once, then 13 about right now. Then a ranked list of books with real reviews.' : 'The full interview: thirteen questions about right now and a few follow-ups written for you, then a ranked list of books chosen for today.'}</span><span class="k">${first ? 'About twelve minutes · press 1 to 9 to answer' : 'About eight minutes · press 1 to 9 to answer'}</span></button>
        <button class="mode" data-mode="quick" ${first ? 'disabled' : ''}><span class="t">Quick picks</span><span class="d">Eight questions and a few follow-ups, the same report. For when you already know the mood and want the books.</span><span class="k">${first ? 'After the first interview' : 'About four minutes'}</span></button>
        <button class="mode" data-mode="path" ${first ? 'disabled' : ''}><span class="t">A reading path</span><span class="d">Two to four books in order over a few weeks, from where you are to where you want to be. Each one moves you a step.</span><span class="k">${first ? 'After the first interview' : 'About fifteen questions, then the plan'}</span></button>
        <button class="mode" data-mode="gift"><span class="t">A gift for someone else</span><span class="d">Eight questions about them. Your own taste stays out of it. The picks land on your Gifts shelf.</span><span class="k">Birthday, hard time, just because</span></button>
      </div>
      ${first ? '' : raw(h`<p class="cap sec modes-foot">Your taste profile is what every report starts from${st.tasteConfirmedAt ? `; you last confirmed it ${when(st.tasteConfirmedAt)}` : ''}. <a href="#" id="redoTaste">Revisit the taste questions</a> when it has drifted, <a href="#trainer">teach it with books you already know</a>, or <a href="#profile">read your Reader DNA</a>.</p>`)}
    </div>
  </section>
  ${recent.length ? raw(h`<section class="section"><div class="eyebrow">Recent</div><div class="recent">${recent.map((s) => raw(h`<div class="r"><div><div class="t">${when(s.started_at)} · ${({ quick: 'quick check-in', onboarding: 'taste profile', path: 'reading path', gift: 'gift for someone else' })[s.mode] || 'full interview'} · ${s.status === 'recommended' ? 'done' : s.status === 'researching' ? 'researching' : 'unfinished'}</div>${s.summary ? raw(h`<div class="s">${s.summary.slice(0, 160)}…</div>`) : ''}</div><div class="row"><a class="btn sm" href="#${s.status === 'recommended' ? 'results' : 'interview'}/${s.id}">${s.status === 'recommended' ? 'Open the report' : 'Continue'}</a><button class="btn sm ghost" data-del="${s.id}" title="Delete">✕</button></div></div>`))}</div><p class="cap" style="margin-top:14px"><a href="#past">All past picks, and what became of each book →</a></p></section>`) : ''}
  <section class="section grid">
    <div><div class="eyebrow">Thinking about a specific book?</div>
    <form class="row" id="checkForm" style="margin-top:12px"><input type="text" id="checkQ" placeholder="Title and author" style="flex:1;min-width:200px" autocomplete="off"><button class="btn primary">Should I read it?</button></form>
    <p class="cap sec" style="margin-top:8px">Real reviews plus your profile, judged in about a minute. Then you can ask it anything about the book.</p>
    ${st.verdicts?.length ? raw(h`<div class="row" style="margin-top:14px;gap:8px">${st.verdicts.map((v) => raw(h`<a class="chip ${['yes', 'probably'].includes(v.verdict?.verdict) ? 'lamp' : ''}" href="#book/${v.book_id}" title="${v.verdict?.headline || ''}">${v.title} · ${verdictLabel(v.verdict?.verdict)}</a>`))}</div>`) : ''}</div>
    <div><div class="eyebrow">Read or found one somewhere else?</div>
    <form class="row" id="addForm" style="margin-top:12px"><input type="text" id="addQ" placeholder="Title and author" style="flex:1;min-width:200px" autocomplete="off"><button class="btn">Add it</button></form>
    <p class="cap sec" style="margin-top:8px">From the library, a friend, a shop. Say how it went and answer a few questions; it counts in every pick from then on, and is never suggested to you again.</p></div>
  </section>
  <section class="section grid">
    <div><div class="eyebrow">Shelves</div><div class="row" style="margin-top:12px">${st.shelves.filter((s) => s.count || s.kind === 'system').slice(0, 7).map((s) => raw(h`<a href="#shelves/${s.id}" class="chip ${s.count ? 'lamp' : ''}">${s.name} <span class="tabular">${s.count}</span></a>`))}</div></div>
    <div><div class="eyebrow">Reader DNA</div><p class="sec" style="margin-top:12px;font-size:17px">${st.readerDna ? st.readerDna.slice(0, 200) + '…' : 'Not built yet. After the taste questions, import your Goodreads or StoryGraph history and rebuild it on the Reader DNA page.'}</p><p style="margin-top:12px"><a href="#profile" class="btn sm">Open</a></p></div>
  </section>`;
  app.querySelectorAll('.mode').forEach((m) => m.onclick = act(m, async () => { const s = await post('/api/sessions', { mode: m.dataset.mode }); location.hash = `interview/${s.id}`; }));
  const ns = document.getElementById('nowSave'); if (ns) ns.onclick = act(ns, async () => { await patch(`/api/shelf-items/${ns.dataset.item}`, { page: Number(document.getElementById('nowPage').value) || 0 }); toast('Saved'); home(); });
  // A ten-second check-in on the book in hand. "Losing me" offers the two honest exits: not now, or not for me.
  const nc = document.getElementById('nowCheck');
  if (nc) nc.querySelectorAll('[data-ci]').forEach((c) => c.onclick = async () => {
    const page = Number(document.getElementById('nowPage')?.value) || null;
    nc.querySelectorAll('[data-ci]').forEach((x) => x.setAttribute('aria-pressed', String(x === c)));
    try { await post('/api/notes', { bookId: Number(nc.dataset.book), kind: 'checkin', page, text: `${page ? `At page ${page}` : 'Part-way in'}: ${c.dataset.ci}` }); } catch (e) { return toast(e.message); }
    const out = document.getElementById('nowOut');
    if (c.dataset.ci !== 'losing me') { out.innerHTML = ''; return toast('Noted. It will count when I choose your next books.'); }
    out.innerHTML = h`<div class="remind" style="max-width:560px"><p style="margin:0">Stopping is allowed. The librarian Nancy Pearl's rule: fifty pages is a fair trial, and life is short.</p><div class="row" style="margin-top:12px"><a class="btn sm" href="#book/${nc.dataset.book}">Ask: is it worth continuing?</a><button class="btn sm" id="parkIt">Not now: park it for another mood</button><a class="btn sm" href="#debrief/${nc.dataset.book}/${nc.dataset.rec}/dropped">Not for me: drop it</a></div></div>`;
    const park = document.getElementById('parkIt');
    park.onclick = act(park, async () => { const someday = st.shelves.find((x) => x.name === 'Someday'); await post(`/api/shelves/${someday.id}/items`, { bookId: Number(nc.dataset.book), note: `Parked${page ? ` at page ${page}` : ''}: right book, wrong moment` }); toast('Parked on Someday. It will come back when the mood fits.'); home(); });
  });
  const redo = document.getElementById('redoTaste'); if (redo) redo.onclick = (e) => { e.preventDefault(); act(redo, async () => { const s = await post('/api/sessions', { mode: 'onboarding' }); location.hash = `interview/${s.id}`; })(); };
  document.getElementById('checkForm').onsubmit = (e) => { e.preventDefault(); const q = document.getElementById('checkQ').value.trim(); if (q) location.hash = `check/${encodeURIComponent(q)}`; };
  document.getElementById('addForm').onsubmit = (e) => { e.preventDefault(); const q = document.getElementById('addQ').value.trim(); location.hash = q ? `add/${encodeURIComponent(q)}` : 'add'; };
  app.querySelectorAll('[data-del]').forEach((b) => b.onclick = act(b, async () => { await del(`/api/sessions/${b.dataset.del}`); router(); }));
}

// The top of the home page once there are books: the one in hand, then the shelf that is waiting, best fit first.
function nowSection(st) {
  const b = (st.reading || [])[0]; const up = st.upNext?.items || [];
  return h`<section class="section nowsec" style="padding-top:8px">
    ${b ? raw(h`<div class="eyebrow">Reading now</div><div class="nowbook"><a href="#book/${b.book_id}">${coverImg(b.cover, b.title)}</a><div>
      <div class="ttl"><a href="#book/${b.book_id}" style="color:inherit">${b.title}</a></div><div class="by">${b.author || ''}${b.page ? ` · page ${b.page}${b.pages ? ' of ' + b.pages : ''}` : ''}</div>
      ${b.pages && b.page ? raw(h`<div class="prog"><div style="width:${Math.min(100, Math.round((b.page / b.pages) * 100))}%"></div></div>`) : ''}
      <div class="row" style="margin-top:12px"><label class="cap sec" for="nowPage">I am on page</label><input type="number" id="nowPage" min="0" value="${b.page || ''}" placeholder="${b.pages ? 'of ' + b.pages : ''}" style="width:110px"><button class="btn sm" id="nowSave" data-item="${b.item_id}">Save</button></div>
      <div class="row" style="margin-top:12px"><a class="btn sm primary" href="#debrief/${b.book_id}/${b.rec_id || 0}/finished">Finished it</a><a class="btn sm" href="#debrief/${b.book_id}/${b.rec_id || 0}/dropped">Dropped it</a><a class="btn sm ghost" href="#book/${b.book_id}">Is it worth continuing?</a></div>
      <div class="row" style="margin-top:14px;gap:8px" id="nowCheck" data-book="${b.book_id}" data-rec="${b.rec_id || 0}" data-title="${b.title}"><span class="cap sec">How is it going?</span><button class="chip" data-ci="pulling me in">Pulling me in</button><button class="chip" data-ci="not sure yet">Not sure yet</button><button class="chip" data-ci="losing me">Losing me</button></div>
      <div id="nowOut"></div>
      ${st.reading.length > 1 ? raw(h`<p class="cap sec" style="margin-top:10px">Also reading: ${st.reading.slice(1).map((x, k) => raw(h`${k ? ', ' : ''}<a href="#book/${x.book_id}">${x.title}</a>`))}</p>`) : ''}
    </div></div>`) : ''}
    ${up.length ? raw(h`<div class="eyebrow" style="margin-top:${b ? 28 : 0}px">Up next · <span class="tabular">${up.length}</span> ${up.length === 1 ? 'book' : 'books'}${up.some((x) => x.fit != null) ? ' · best fit first' : ''}</div>
      <div class="uprow">${up.slice(0, 8).map((x) => raw(h`<a href="#book/${x.book_id}" title="${x.title}">${coverImg(x.cover, x.title)}<span class="fit tabular">${x.fit != null ? x.fit + '%' : ' '}</span></a>`))}</div>
      <p class="cap" style="margin-top:10px"><a href="#shelves/${st.upNext.id}">${up.length > 1 ? 'Which of these tonight? →' : 'Open the shelf →'}</a>${up.length > 8 ? raw(h`<span class="sec"> ${up.length - 8} more on the shelf.</span>`) : ''}</p>`) : ''}
  </section>`;
}

// ---------- interview ----------
const REACT = {
  mood_now: { good_energetic: 'Good. Let us use that.', curious: 'Curious is the best state to choose in.', good_calm: 'Calm is a fine reading state. I will not disturb it.', tired: 'Tired, noted. The book does the carrying.', bored: 'Bored wants something to happen. Noted.', numb: 'Flat is honest. We can work with flat.', flat: 'Flat is honest. We can work with flat.', stressed: 'Noted. Nothing that feels like homework.', anxious: 'Noted. Nothing that winds you tighter.', irritable: 'Fair. Nothing that tests your patience.', low: 'Okay. No forced cheer.', lonely: 'Good company on the page, then.', raw: 'Thank you for saying so. Gently, then.', restless: 'Short chapters, then.' },
  need_now: { distract: 'Grip first, everything else second.', comfort: 'Warm and safe. Got it.', sit_with_it: 'No flinching, no fixing.', thrill: 'Dread and twists, coming up.', think: 'Ideas with teeth.', laugh: 'Funny is the hardest brief. Noted.', indulge: 'A guilty pleasure, chosen with care.', awe: 'Scale and strangeness.', learn: 'Something true, well told.', feel: 'Tissues on standby.' },
  demand_now: { 1: 'Easy. The book carries you.', 2: 'Light on effort.', 3: 'Medium effort.', 4: 'Up for some work.', 5: 'Demanding. You want to work.' },
  time_now: { one_sitting: 'Short and immersive.', binge: 'Full focus. Length is no object, grip is.', this_week: 'A week or two. Good range.', slow_month: 'A companion book.', commute: 'Fragment-friendly, then.', audio: 'The narrator will matter.' },
  familiar_now: { familiar: 'More of what works.', adjacent: 'Same feeling, new ground.', strange: 'A wildcard slot, then.' },
  tone_now: { 1: 'Light it is.', 5: 'Dark it is.' }, safe_now: { 1: 'Nothing that will haunt you.', 5: 'You can take it. Noted.' },
  form_now: { fiction: 'Fiction.', nonfiction: 'Nonfiction.', either: 'Whatever fits.' },
  abandoned_books: { _: 'This is the most useful answer you will give.' }, loved_books: { _: 'Thank you. That tells me a lot.' }, dealbreakers: { _: 'These become hard filters.' }, proxies: { _: 'Taste crosses media. Noted.' },
};
const reactionFor = (q, answer, text) => { const m = REACT[q.id]; if (!m) return text ? 'Read and noted.' : 'Noted.'; const key = Array.isArray(answer) ? answer[0] : answer; return m[key] || m._ || 'Noted.'; };

async function interview(id) {
  const s = await get(`/api/sessions/${id}`);
  if (s.status === 'recommended') return go(`results/${id}`);
  if (s.status === 'researching' || s.running) return renderProgress(id);
  // Loop closer: before a new interview, ask what happened with the last picks (once per session).
  let asked = false; try { asked = sessionStorage.getItem('bf-fu-' + id) === '1'; } catch {}
  if (!asked && !s.answers.length && ['full', 'quick', 'path'].includes(s.mode)) {
    const fu = await get(`/api/followups?exclude=${id}`);
    if (fu.length) { try { sessionStorage.setItem('bf-fu-' + id, '1'); } catch {} return renderFollowups(fu, () => interview(id)); }
  }
  return renderQuestion(id, await get(`/api/sessions/${id}/next`), s.mode, '');
}

// ---------- loop closer ----------
const OUTCOMES = [['finished', 'Finished it', 'Rate it and say a word'], ['dropped', 'Dropped it', 'Where, and why'], ['later', 'Not started yet, still want it', 'Stays on Up next'], ['maybe', 'Curious, but not sure', 'Keep it on my radar: it goes to Maybe'], ['forgot', 'Not started, and I forgot what it was', 'I remind you, then you keep it or let it go'], ['not_interested', 'Not interested after all', 'One line teaches the tool']];
// The book header on every "what happened" and debrief screen: cover, title, a "remind me" panel with what the
// book was and why it was suggested, and a link to the full book page (opens in a new tab so the flow is not lost).
function bookHead(r, { eyebrow = null } = {}) {
  const d = r.review_digest; const f = r.fit || {};
  const hasRemind = !!(r.description || d?.one_line || f.why_now || f.headline);
  return raw(h`<div class="fuhead"><a href="#book/${r.book_id || r.id}" target="_blank" rel="noopener" title="Open the book page in a new tab">${coverImg(r.cover, r.title, 'cover small')}</a>
      <div><div class="text" style="margin-bottom:4px">${r.title}</div><div class="help" style="margin-bottom:0">${r.author || ''}${r.year ? ` · ${r.year}` : ''}${r.pages ? ` · ${r.pages} pages` : ''}${r.created_at ? ` · suggested ${when(r.created_at)}` : ''}${f.headline ? raw(h` · <i>${f.headline}</i>`) : ''}</div>
        <div class="row" style="gap:8px;margin-top:8px">${hasRemind ? raw(h`<button class="btn sm" id="remindBtn">Remind me what it was</button>`) : ''}<a class="btn sm ghost" href="#book/${r.book_id || r.id}" target="_blank" rel="noopener">Open the book page ↗</a></div></div></div>
    ${hasRemind ? raw(h`<div class="remind" id="remind" hidden>
      ${d?.one_line ? raw(h`<p class="hl" style="margin-top:0">${d.one_line}</p>`) : ''}
      ${r.description ? raw(h`<p class="prose" style="font-size:17px;margin-top:8px">${r.description.slice(0, 600)}${r.description.length >= 600 ? '…' : ''}</p>`) : ''}
      <dl class="facts" style="margin-top:12px">
        ${f.why_now ? raw(h`<dt>Why I suggested it</dt><dd>${f.why_now}</dd>`) : ''}
        ${f.what_readers_love ? raw(h`<dt>Readers love</dt><dd>${f.what_readers_love}</dd>`) : ''}
        ${f.risk_for_you ? raw(h`<dt>Risk I named</dt><dd>${f.risk_for_you}</dd>`) : ''}
        ${d?.first_100_pages ? raw(h`<dt>First 100 pages</dt><dd>${d.first_100_pages}</dd>`) : ''}
      </dl></div>`) : ''}`);
}
function wireRemind() {
  const b = document.getElementById('remindBtn'); const p = document.getElementById('remind');
  if (b && p) b.onclick = () => { p.hidden = !p.hidden; b.textContent = p.hidden ? 'Remind me what it was' : 'Hide the reminder'; };
}

// One "what happened" screen for one pick. Calls done({outcome, rating, page, reason}) once saved, or skip().
function askOutcome(r, { index = 0, total = 1, eyebrow = 'What happened', previous = null } = {}, done, skip) {
  setBar(Math.round((index / total) * 100));
  app.innerHTML = h`<div class="interview"><div class="q">
    <div class="meta"><span class="eyebrow">${eyebrow}${total > 1 ? raw(h` · <span class="tabular">${index + 1} of ${total}</span>`) : ''}</span></div>
    ${index === 0 && total > 1 ? raw(h`<p class="help" style="margin-bottom:16px">Before the new questions: what became of the books I suggested earlier? It takes a moment and teaches me the most. "Skip for now" goes straight to the questions.</p>`) : ''}
    ${bookHead(r)}
    ${previous ? raw(h`<div class="prev">Last time you said: <b>${labelFeedback(previous.feedback)}${previous.outcome?.rating ? `, ${previous.outcome.rating}/5` : ''}${previous.feedback_note ? ` · ${previous.feedback_note}` : ''}</b>. Change it below, or go back.</div>`) : ''}
    <div class="opts" style="margin-top:20px">${OUTCOMES.map(([id, label, hint], k) => raw(h`<button class="opt" data-id="${id}"><span class="kbd">${k + 1}</span><span><span class="l">${label}</span><span class="h">${hint}</span></span><span class="ck">✓</span></button>`))}</div>
    <div id="detail" hidden style="margin-top:16px"></div>
    <div class="qactions"><button class="btn primary" id="next" hidden>Save and continue <span class="kbd" style="background:transparent;color:inherit;border-color:currentColor;opacity:.7">↵</span></button><button class="btn ghost" id="skipAll">${total > 1 ? 'Skip for now' : 'Cancel'}</button><span class="hint">Press a number.</span></div>
  </div></div>`;
  wireRemind();
  let outcome = null;
  const detail = document.getElementById('detail'); const next = document.getElementById('next');
  const pick = (id) => {
    outcome = id; app.querySelectorAll('.opt').forEach((x) => x.classList.toggle('on', x.dataset.id === id));
    detail.hidden = false; next.hidden = false;
    if (id === 'finished') detail.innerHTML = h`<label class="lbl">Your rating</label><div class="rating-input" role="radiogroup" aria-label="Your rating" data-r="0">${[1, 2, 3, 4, 5].map((n) => raw(h`<span data-n="${n}" role="radio" tabindex="0" aria-label="${n} of 5 stars">★</span>`))}</div><p class="cap sec" style="margin-top:10px">Next: five quick questions on what worked and what did not, while it is fresh.</p>`;
    else if (id === 'dropped') detail.innerHTML = h`<label class="lbl">Around which page?</label><input type="number" id="page" min="1" style="width:120px" placeholder="${r.pages ? 'of ' + r.pages : ''}"><p class="cap sec" style="margin-top:10px">Next: four quick questions on what made you stop. The most useful answers in the app.</p>`;
    else if (id === 'not_interested') detail.innerHTML = h`<label class="lbl">Why not? One line.</label><textarea id="reason" rows="2"></textarea>`;
    else if (id === 'maybe') detail.innerHTML = h`<p class="cap sec">It goes to your Maybe shelf and stays on your radar. I will not suggest it again or ask about it again; "Which of these fits me right now?" on that shelf brings it back when the mood is right.</p><label class="lbl">What makes you unsure? Optional.</label><textarea id="reason" rows="2" placeholder="e.g. sounds good but long; not sure about the darkness"></textarea>`;
    else if (id === 'forgot') {
      // Open the reminder (what the book is, why it was suggested), then two plain choices. Letting go is not a verdict on the book.
      const panel = document.getElementById('remind'), rb = document.getElementById('remindBtn');
      if (panel) { panel.hidden = false; if (rb) rb.textContent = 'Hide the reminder'; }
      next.hidden = true;
      detail.innerHTML = h`<p class="cap sec">${panel ? 'That is what it was, and why I suggested it.' : 'I have no notes on this one beyond the title; its page has the description.'} Keep it, or let it go? Letting go says nothing against the book, and I will not ask about it again.</p><div class="row" style="margin-top:10px"><button class="btn sm primary" id="keepIt">Keep it for later</button><button class="btn sm" id="letGo">Let it go</button></div>`;
      document.getElementById('keepIt').onclick = () => { outcome = 'later'; next.click(); };
      document.getElementById('letGo').onclick = () => { outcome = 'forgot'; next.click(); };
    }
    else detail.innerHTML = h`<p class="cap sec">Kept on Up next. It will not be suggested again, and I will ask again later.</p>`;
    const ri = detail.querySelector('.rating-input'); if (ri) ri.querySelectorAll('span').forEach((sp) => sp.onclick = () => { ri.dataset.r = sp.dataset.n; ri.querySelectorAll('span').forEach((x) => x.classList.toggle('on', Number(x.dataset.n) <= Number(sp.dataset.n))); });
    const ta = detail.querySelector('textarea'); if (ta) ta.focus(); const inp = detail.querySelector('input'); if (inp) inp.focus();
  };
  app.querySelectorAll('.opt').forEach((b) => b.onclick = () => pick(b.dataset.id));
  let saving = false;
  next.onclick = async () => {
    if (!outcome || saving) return;
    saving = true; next.disabled = true;
    const body = { outcome, reason: detail.querySelector('#reason')?.value.trim() || null, page: Number(detail.querySelector('#page')?.value) || null, rating: Number(detail.querySelector('.rating-input')?.dataset.r) || null };
    try { if (r.id && r.book_id) await post(`/api/recommendations/${r.id}/outcome`, body); }
    catch (e) { saving = false; next.disabled = false; return toast(e.message || 'Could not save'); }
    window.onkeydown = null;
    done(body);
  };
  document.getElementById('skipAll').onclick = () => skip();
  window.onkeydown = (e) => {
    if (e.target.tagName === 'TEXTAREA' || e.target.tagName === 'INPUT') { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); next.click(); } return; }
    if (/^[1-6]$/.test(e.key)) { e.preventDefault(); pick(OUTCOMES[Number(e.key) - 1][0]); }
    // Enter saves only when the Save button is on screen (the "forgot" answer has its own two buttons), and never
    // takes over a focused button such as "Skip for now".
    else if (e.key === 'Enter' && !next.hidden && (e.target.tagName !== 'BUTTON' || e.target.classList.contains('opt'))) { e.preventDefault(); next.click(); }
  };
}

// One closed (or free-text) question, same look as the interview, answered through a callback.
function askClosed(q, { index = 0, total = 1, eyebrow = 'After reading', head = null, reaction = '', noOther = false } = {}, cb) {
  setBar(Math.round(Math.min(96, ((index + 1) / Math.max(total + 1, 1)) * 100)));
  const isMulti = q.type === 'multi', isText = q.type === 'text';
  let sel = [];
  app.innerHTML = h`<div class="interview"><div class="q">
    <div class="meta"><span class="eyebrow">${eyebrow}${total > 1 ? raw(h` · <span class="tabular">${index + 1} of ${total}</span>`) : ''}</span><span class="react">${reaction}</span></div>
    ${head ? raw(h`<div class="fuhead small" style="margin-bottom:16px">${coverImg(head.cover, head.title, 'cover small')}<div class="cap sec" style="font-size:15px"><b style="color:var(--ink)">${head.title}</b><br>${head.author || ''}</div></div>`) : ''}
    <div class="text">${q.text}</div>
    ${q.help ? raw(h`<p class="help">${q.help}</p>`) : ''}
    ${isText ? raw(h`<textarea id="free" placeholder="${q.placeholder || ''}"></textarea>`) : raw(h`
      <div class="opts">${q.options.map((o, i) => raw(h`<button class="opt" data-id="${o.id}"><span class="kbd">${optKey(i)}</span><span><span class="l">${o.label}</span>${o.hint ? raw(h`<span class="h">${o.hint}</span>`) : ''}</span><span class="ck">✓</span></button>`))}</div>
      <div class="other" ${noOther ? 'hidden' : ''}><button class="btn sm ghost" id="otherBtn">✎ Other / my own words</button><textarea id="free" hidden placeholder="Say it your way. Free text is read as the strongest signal."></textarea></div>`)}
    <div class="qactions"><button class="btn primary" id="next">Continue <span class="kbd" style="background:transparent;color:inherit;border-color:currentColor;opacity:.7">↵</span></button><button class="btn ghost" id="skip">Skip</button><span class="hint">${isMulti ? (q.max ? `Pick up to ${q.max}, then Continue.` : 'Pick any that apply, then Continue.') : isText ? 'Ctrl+Enter to continue.' : 'Press a number, or click.'}</span></div>
  </div></div>`;
  const free = document.getElementById('free'); const otherBtn = document.getElementById('otherBtn');
  if (otherBtn) otherBtn.onclick = () => { free.hidden = !free.hidden; if (!free.hidden) free.focus(); };
  let leaving = false;
  const finish = async (skipped) => {
    if (leaving) return; leaving = true;
    const qEl = app.querySelector('.q'); if (qEl) { qEl.classList.add('out'); await new Promise((r) => setTimeout(r, 170)); }
    cb({ answer: skipped ? null : isText ? null : isMulti ? sel : sel[0] ?? null, text: skipped ? null : free?.value.trim() || null, skipped });
  };
  app.querySelectorAll('.opt').forEach((b) => b.onclick = () => {
    if (leaving) return; // a click during the leave animation must not change the answer already being saved
    const v = b.dataset.id;
    if (isMulti) {
      const excl = q.options.filter((o) => o.exclusive).map((o) => o.id);
      if (q.max && !sel.includes(v) && sel.length >= q.max) return toast(`Up to ${q.max}. Unpick one first.`);
      sel = sel.includes(v) ? sel.filter((x) => x !== v) : excl.includes(v) ? [v] : [...sel.filter((x) => !excl.includes(x)), v];
      app.querySelectorAll('.opt').forEach((x) => x.classList.toggle('on', sel.includes(x.dataset.id)));
    }
    else { sel = [v]; app.querySelectorAll('.opt').forEach((x) => x.classList.toggle('on', x.dataset.id === v)); if (free.hidden) setTimeout(() => finish(false), 400); }
  });
  document.getElementById('next').onclick = () => { if (!isText && !sel.length && !free.value.trim()) return toast('Pick an option, write your own, or skip.'); finish(false); };
  document.getElementById('skip').onclick = () => finish(true);
  window.onkeydown = (e) => {
    if (e.target.tagName === 'TEXTAREA') { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); document.getElementById('next')?.click(); } return; }
    if (e.target.tagName === 'INPUT') return;
    if (optIndex(e) >= 0 && !isText) { const b = app.querySelectorAll('.opt')[optIndex(e)]; if (b) { e.preventDefault(); b.click(); } }
    else if (e.key === 'Enter') { e.preventDefault(); document.getElementById('next')?.click(); }
  };
  // Screen readers land on the new question; sighted readers see no outline (the focus is not from the keyboard).
  if (isText) free.focus(); else { const qt = app.querySelector('.q .text'); if (qt) { qt.tabIndex = -1; qt.focus({ preventScroll: true }); } }
}

// The after-reading debrief: closed questions for this book, one LLM-written follow-up, then saved as evidence.
// base: {bookId, recId, outcome, rating, page, reason}. done(saved) when finished; skip() when abandoned (the outcome itself is already saved).
async function runDebrief(base, done, skip) {
  let plan;
  const own = !!base.outside; // a book she found herself: other questions, and the last one is written from her whole profile
  const eyebrow = own ? 'Your own find' : 'After reading';
  try { plan = await get(`/api/debrief/plan?bookId=${base.bookId}&rec=${base.recId || ''}&outcome=${base.outcome}${own ? `&outside=1&rating=${base.rating || ''}&when=${base.when || ''}` : ''}`); }
  catch (e) { toast(e.message); return skip(); }
  const head = plan.book;
  const qs = plan.questions;
  const answers = {}; let text = null; let i = 0;
  const REACTIONS = { worked: 'Good to know.', bothered: 'That is the useful part. Thank you.', fit_mood: 'Noted.', warning: 'That calibrates me.', more_like: 'Noted for next time.', read_as: 'That tells me which of your tastes it belongs to.', blame: 'That keeps me from over-reading one bad book.' };
  const stepQ = (reaction = '') => {
    if (i >= qs.length) return followup();
    const q = qs[i];
    askClosed(q, { index: i, total: qs.length + 1, head, reaction, eyebrow }, (a) => {
      if (!a.skipped) { if (q.type === 'text') text = a.text; else { if (!(Array.isArray(a.answer) && !a.answer.length)) answers[q.id] = a.answer; if (a.text) answers[q.id + '_text'] = a.text; } }
      i++; stepQ(a.skipped ? 'Skipped.' : REACTIONS[q.id] || 'Noted.');
    });
  };
  const followup = async () => {
    const gen = routeGen; // she may walk away while the question is being written: then save quietly, do not paint over her page
    setBar(96);
    app.innerHTML = h`<div class="interview"><div class="q"><div class="eyebrow">${eyebrow} · one more</div><div class="text">${own ? 'Reading what you said against what I know about you…' : 'Reading what you said against the reviews…'}</div><p class="help"><span class="spinner"></span> &nbsp;${own ? 'One question that only this book can answer. About twenty seconds.' : 'One question written for this book. A few seconds.'}</p><div class="qactions"><button class="btn ghost" id="skipFu">Skip it</button></div></div></div>`;
    let skipped = false; document.getElementById('skipFu').onclick = () => { skipped = true; save(); };
    let fu = null;
    try { fu = await Promise.race([post('/api/debrief/followup', { ...base, answers, text }), new Promise((r) => setTimeout(() => r(null), own ? 70000 : 40000))]); } catch { fu = null; }
    if (skipped) return;
    if (gen !== routeGen) { post('/api/debriefs', { ...base, answers, text }).catch(() => {}); return; }
    if (!fu?.ask) return save();
    askClosed(fu.question, { index: qs.length, total: qs.length + 1, head, eyebrow: own ? 'Your own find · written for you' : 'After reading · written for this book' }, (a) => {
      if (!a.skipped) answers.followup = { question: fu.question.text, answer: a.answer, labels: (Array.isArray(a.answer) ? a.answer : a.answer ? [a.answer] : []).map((id) => fu.question.options.find((o) => o.id === id)?.label || id), text: a.text };
      save();
    });
  };
  const save = async () => {
    setBar(100);
    try { const r = await post('/api/debriefs', { ...base, answers, text }); done(r); }
    catch (e) { toast(e.message); skip(); }
  };
  stepQ();
}

function renderFollowups(list, done) {
  let i = 0;
  const step = () => {
    if (i >= list.length) { setBar(null); return done(); }
    const r = list[i];
    askOutcome(r, { index: i, total: list.length }, (body) => {
      i++;
      if (body.outcome === 'finished' || body.outcome === 'dropped') runDebrief({ bookId: r.book_id, recId: r.id, ...body }, () => step(), () => step());
      else step();
    }, () => { setBar(null); done(); });
  };
  step();
}
async function followupsPage(which) {
  const fu = await get(`/api/followups${which === 'all' ? '?all=1' : ''}`);
  if (!fu.length) { app.innerHTML = h`<div class="interview"><div class="q"><div class="eyebrow">What happened</div><div class="text">Nothing waiting right now.</div><p class="help">You can still change any outcome from <a href="#past">Past picks</a>.</p><p><a class="btn" href="#home">Home</a></p></div></div>`; return; }
  renderFollowups(fu, () => { toast('Thank you. That teaches the tool.'); location.hash = 'home'; });
}

// #debrief/<bookId>/<recId or 0>/<finished|dropped|ask>  (returns to the page it was opened from)
async function debriefPage(bookId, recId = '0', outcome = 'ask') {
  bookId = Number(bookId); recId = Number(recId) || null;
  // The way back is set by goDebrief and used once; a debrief opened from a plain link goes home.
  let back = 'home'; try { back = sessionStorage.getItem('bf-return') || 'home'; sessionStorage.removeItem('bf-return'); } catch {}
  const b = await get(`/api/books/${bookId}`);
  const plan = await get(`/api/debrief/plan?bookId=${bookId}&rec=${recId || ''}&outcome=${outcome === 'dropped' ? 'dropped' : 'finished'}`);
  const r = { id: recId, book_id: bookId, title: b.title, author: b.author, cover: b.cover, pages: b.pages, year: b.year, description: b.description, review_digest: b.review_digest, created_at: plan.rec?.created_at || null, fit: plan.rec ? { headline: plan.rec.headline, risk_for_you: plan.rec.risk_for_you } : {} };
  const finish = (saved) => { setBar(null); toast(saved ? 'Thank you. That teaches the tool.' : 'Saved.'); location.hash = back; };
  const start = (body) => runDebrief({ bookId, recId, ...body }, () => finish(true), () => finish(false));
  if (outcome === 'finished' || outcome === 'dropped') {
    // Outcome already chosen (home page, book page, shelves): ask only rating or page, then the questions.
    setBar(0);
    app.innerHTML = h`<div class="interview"><div class="q"><div class="meta"><span class="eyebrow">After reading</span></div>${bookHead(r)}
      <div style="margin-top:20px">${outcome === 'finished' ? raw(h`<label class="lbl">Your rating</label><div class="rating-input" role="radiogroup" aria-label="Your rating" data-r="${plan.previous?.rating || 0}">${[1, 2, 3, 4, 5].map((n) => raw(h`<span class="${n <= (plan.previous?.rating || 0) ? 'on' : ''}" data-n="${n}" role="radio" tabindex="0" aria-label="${n} of 5 stars">★</span>`))}</div>`) : raw(h`<label class="lbl">Around which page did you stop?</label><input type="number" id="page" min="1" style="width:120px" placeholder="${b.pages ? 'of ' + b.pages : ''}">`)}
      ${plan.previous ? raw(h`<p class="cap sec" style="margin-top:12px">You debriefed this one on ${when(plan.previous.created_at)}. Doing it again replaces what the tool reads.</p>`) : ''}</div>
      <div class="qactions"><button class="btn primary" id="go">Continue <span class="kbd" style="background:transparent;color:inherit;border-color:currentColor;opacity:.7">↵</span></button><a class="btn ghost" href="#${back}">Cancel</a><span class="hint">${outcome === 'finished' ? 'Five quick questions follow.' : 'Four quick questions follow.'}</span></div></div></div>`;
    wireRemind();
    const ri = app.querySelector('.rating-input'); if (ri) ri.querySelectorAll('span').forEach((sp) => sp.onclick = () => { ri.dataset.r = sp.dataset.n; ri.querySelectorAll('span').forEach((x) => x.classList.toggle('on', Number(x.dataset.n) <= Number(sp.dataset.n))); });
    let started = false;
    const go = () => { if (started) return; started = true; window.onkeydown = null; start({ outcome, rating: Number(ri?.dataset.r) || null, page: Number(document.getElementById('page')?.value) || null, reason: null }); };
    document.getElementById('go').onclick = go;
    window.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); go(); } };
    return;
  }
  // Ask the outcome first (Past picks, results page): finished / dropped / keep / not interested.
  const prev = plan.rec?.feedback ? { feedback: plan.rec.feedback, outcome: plan.rec.outcome, feedback_note: null } : null;
  askOutcome(r, { previous: prev }, (body) => {
    if (body.outcome === 'finished' || body.outcome === 'dropped') start(body);
    else if (recId) finish(false);
    else { toast('Only finished or dropped books get a debrief.'); location.hash = back; }
  }, () => (location.hash = back));
}
const goDebrief = (bookId, recId, outcome = 'ask') => { try { sessionStorage.setItem('bf-return', location.hash.slice(1) || 'home'); } catch {} location.hash = `debrief/${bookId}/${recId || 0}/${outcome}`; };
function outcomeChip(r) {
  const take = r.reaction === 'love' ? raw('<span class="chip lamp">loved the suggestion</span>') : r.reaction === 'hate' ? raw('<span class="chip amber">hated the suggestion</span>') : '';
  if (!r.feedback) return take || raw('<span class="chip">no outcome yet</span>');
  const o = r.outcome || {};
  const txt = `${labelFeedback(r.feedback)}${o.rating ? ` · ${'★'.repeat(o.rating)}` : ''}${o.page ? ` · p. ${o.page}` : ''}`;
  const cls = r.feedback === 'finished' ? 'lamp' : r.feedback === 'dropped' || r.feedback === 'not_for_me' ? 'amber' : '';
  return raw(h`<span class="chip ${cls}" title="${r.feedback_note || ''}">${txt}</span>${r.debrief_id ? raw('<span class="chip lamp" title="Debriefed">debriefed ✓</span>') : ''}${take}`);
}

// ---------- past picks: every report, every book, with what became of it ----------
async function past() {
  const list = await get('/api/past');
  const MODE = { quick: 'quick check-in', path: 'reading path', gift: 'gift for someone else', full: 'full interview' };
  const total = list.reduce((a, s) => a + s.picks.filter((p) => !['runner_up', 'exception'].includes(p.fit?.kind)).length, 0);
  // The number on the button is the number the next screen will really ask about.
  const untold = (await get('/api/followups/count')).n;
  app.innerHTML = h`<section class="section" style="padding-top:8px"><div class="row between"><h1>Past picks</h1>${untold ? raw(h`<a class="btn sm primary" href="#followups/all">Tell me about the ${untold} without an outcome</a>`) : ''}</div>
    <p class="sec" style="margin-top:12px;max-width:65ch">Every report the tool has written, newest first, and what became of each book. ${total ? `${total} ${total === 1 ? 'pick' : 'picks'} so far.` : ''} Open a report to reread it; use "What happened?" on any book to record, rate, review or correct it. Everything you say here feeds the next recommendation.</p></section>
  ${list.length ? list.map((s) => raw(h`<section class="section pastsess">
    <div class="row between" style="align-items:flex-start"><div><div class="eyebrow">${when(s.started_at)} · ${MODE[s.mode] || s.mode}${s.status === 'researching' ? ' · still researching' : ''}</div>${s.reader_now ? raw(h`<p class="readernow" style="margin-top:10px;font-size:18px;max-width:65ch">${s.reader_now}</p>`) : ''}</div><div class="row noprint"><a class="btn sm" href="#results/${s.id}">Open the report</a><button class="btn sm ghost" data-del="${s.id}" title="Delete this report">✕</button></div></div>
    <div class="pastpicks">${s.picks.filter((p) => !['runner_up', 'exception'].includes(p.fit?.kind)).map((p) => raw(h`<div class="pastpick">
      <a href="#book/${p.book_id}">${coverImg(p.cover, p.title, 'cover small')}</a>
      <div><div class="ttl"><a href="#book/${p.book_id}" style="color:inherit">${p.title}</a></div><div class="by">${p.author || ''}${p.year ? ` · ${p.year}` : ''}${p.pages ? ` · ${p.pages} pages` : ''}${p.slot ? ` · ${p.slot.replace(/_/g, ' ')}` : ''}</div>${p.fit?.headline ? raw(h`<div class="cap sec" style="margin-top:4px"><i>${p.fit.headline}</i></div>`) : ''}
        <div class="row" style="margin-top:8px;gap:8px">${outcomeChip(p)}${p.feedback_note ? raw(h`<span class="cap sec">${p.feedback_note.slice(0, 140)}</span>`) : ''}</div></div>
      <div class="row" style="align-self:center">${s.mode === 'gift' ? '' : raw(h`<button class="btn sm" data-happened="${p.id}" data-book="${p.book_id}">${p.feedback ? 'Change' : 'What happened?'}</button>`)}${p.debrief_id ? raw(h`<a class="btn sm ghost" href="#book/${p.book_id}">Review</a>`) : ''}</div>
    </div>`))}</div>
    ${s.picks.some((p) => ['runner_up', 'exception'].includes(p.fit?.kind)) ? raw(h`<details><summary>Also considered (${s.picks.filter((p) => ['runner_up', 'exception'].includes(p.fit?.kind)).length})</summary><div class="row" style="gap:8px;margin-top:8px">${s.picks.filter((p) => ['runner_up', 'exception'].includes(p.fit?.kind)).map((p) => raw(h`<a class="chip" href="#book/${p.book_id}">${p.title}</a>`))}</div></details>`) : ''}
  </section>`)) : raw(h`<section class="section"><div class="empty">${raw(STACK)}<div class="big">No reports yet</div><div>Run an interview and the picks land here, with what became of each.</div><a class="btn primary" href="#home">Find a book</a></div></section>`)}`;
  app.querySelectorAll('[data-happened]').forEach((b) => b.onclick = () => goDebrief(b.dataset.book, b.dataset.happened, 'ask'));
  app.querySelectorAll('[data-del]').forEach((b) => b.onclick = async () => { if (!await confirmBox('Delete this report and its picks? The books stay on your shelves.')) return; await del(`/api/sessions/${b.dataset.del}`); past(); });
}

async function renderQuestion(id, nx, mode, reaction) {
  if (nx.needsAnchors) {
    setBar(Math.round(Math.min(96, 4 + (nx.index / Math.max(nx.total, 1)) * 92)));
    app.innerHTML = h`<div class="interview"><div class="q"><div class="eyebrow">Your books</div><div class="text">Reading what you wrote about the books you loved…</div><p class="help"><span class="spinner"></span> &nbsp;One question per book: which part of it did the work?</p></div></div>`;
    let r; try { r = await post(`/api/sessions/${id}/anchors`); } catch (e) { return interviewRetry(id, mode, e); }
    return renderQuestion(id, r.next, mode, '');
  }
  if (nx.needsAdaptive) {
    setBar(88);
    app.innerHTML = h`<div class="interview"><div class="q"><div class="eyebrow">Follow-ups</div><div class="text">Reading your answers…</div><p class="help"><span class="spinner"></span> &nbsp;Two or three sharper questions, written for you.</p></div></div>`;
    let r; try { r = await post(`/api/sessions/${id}/adaptive`); } catch (e) { return interviewRetry(id, mode, e); }
    return renderQuestion(id, r.next, mode, '');
  }
  if (nx.done) { setBar(100); return mode === 'onboarding' ? renderOnboardingDone() : renderSummary(id); }
  const q = nx.question;
  const total = Math.max(nx.total, 1);
  setBar(Math.round(Math.min(96, 4 + (nx.index / total) * 92)));
  const phase = { onboarding: 'About you', anchors: 'Your books', checkin: 'Right now', path: 'The path', gift: 'About them', adaptive: 'A few more' }[nx.phase] || '';
  const isScale = q.type === 'scale', isMulti = q.type === 'multi', isText = q.type === 'text';
  let sel = Array.isArray(q.previous?.answer) ? [...q.previous.answer] : q.previous?.answer != null && !isText ? [q.previous.answer] : [];
  const prevText = q.previous?.text || '';
  app.innerHTML = h`
  <div class="interview"><div class="q">
    <div class="meta"><span class="eyebrow">${q.must ? 'Pinning down your must-haves' : phase} · <span class="tabular">${nx.index + 1} of ${total}</span></span><span class="react">${reaction}</span></div>
    ${q.context ? raw(h`<p class="qctx"><span>${q.context.label}</span>${q.context.text}</p>`) : ''}
    <div class="text">${q.text}</div>
    ${q.help ? raw(h`<p class="help">${q.help}</p>`) : ''}
    ${q.previous ? raw(h`<div class="prev">Last time: <b>${(q.previous.labels || []).join(', ')}${q.previous.text ? (q.previous.labels?.length ? ' · ' : '') + q.previous.text : ''}</b>. Press Enter to keep it, or change it.</div>`) : ''}
    ${isText ? raw(h`<textarea id="free" placeholder="${q.placeholder || ''}">${prevText}</textarea>${q.suggestions?.length ? raw(h`<div class="sugg"><span class="cap sec">You asked for this before. Tap to use it again:</span>${q.suggestions.map((x) => raw(h`<button type="button" class="chip" data-sug="${x.text}">${x.text.length > 92 ? x.text.slice(0, 90).trimEnd() + '…' : x.text}</button>`))}</div>`) : ''}`) : raw(h`
      <div class="opts ${isScale ? 'scale' : ''}">
        ${q.options.map((o, i) => raw(h`${o.group && o.group !== q.options[i - 1]?.group ? raw(h`<div class="optgroup">${o.group}</div>`) : ''}<button class="opt ${sel.includes(o.id) ? 'on' : ''} ${q.pair ? 'pair' : ''}" data-id="${o.id}"><span class="kbd">${isScale ? o.id : optKey(i)}</span><span${isScale && !o.label ? raw(h` aria-label="${o.id} of 5"`) : ''}><span class="l">${q.pair ? o.hint || o.label : o.label || (isScale ? '' : o.id)}</span>${!q.pair && o.hint ? raw(h`<span class="h">${o.hint}</span>`) : ''}${q.pair && o.hint ? raw(h`<span class="h">${o.label}</span>`) : ''}</span><span class="ck">✓</span></button>`))}
      </div>
      ${isScale ? raw(h`<div class="scale-ends"><span>${q.left || ''}</span><span>${q.right || ''}</span></div>`) : ''}
      <div class="other"><button class="btn sm ghost" id="otherBtn">✎ Other / my own words</button><textarea id="free" hidden placeholder="Say it your way. Free text is read as the strongest signal.">${prevText}</textarea></div>`)}
    <div class="qactions">
      <button class="btn primary" id="next">Continue <span class="kbd" style="background:transparent;color:inherit;border-color:currentColor;opacity:.7">↵</span></button>
      ${nx.index > 0 ? raw(h`<button class="btn ghost" id="back">← Back</button>`) : ''}
      ${q.required ? '' : raw(h`<button class="btn ghost" id="skip">Skip</button>`)}
      <span class="hint">${isMulti ? (q.max ? `Pick up to ${q.max}, then Continue.` : 'Pick any that apply, then Continue.') : isText ? 'Ctrl+Enter to continue.' : isScale ? 'Press 1 to 5.' : 'Press a number, or click.'}</span>
    </div>
  </div></div>`;
  const free = document.getElementById('free');
  const otherBtn = document.getElementById('otherBtn');
  if (otherBtn) otherBtn.onclick = () => { free.hidden = !free.hidden; if (!free.hidden) free.focus(); };
  if (prevText && free && otherBtn) free.hidden = false;
  app.querySelectorAll('[data-sug]').forEach((b) => b.onclick = () => { const t = b.dataset.sug; if (!free.value.includes(t)) free.value = free.value.trim() ? `${free.value.trim()}; ${t}` : t; b.classList.add('lamp'); free.focus(); });
  let leaving = false;
  const leave = async (fn) => {
    if (leaving) return; leaving = true;
    const qEl = app.querySelector('.q'); if (qEl) { qEl.classList.add('out'); await new Promise((r) => setTimeout(r, 170)); }
    // If saving fails, the question comes back instead of fading into an empty page.
    try { await fn(); } catch (e) { leaving = false; qEl?.classList.remove('out'); toast(e.message || 'Could not save; try again'); }
  };
  const submit = (skipped = false) => {
    if (!skipped && q.required && !free?.value.trim() && !sel.length) return toast('This one matters. Please answer it.');
    const payload = { qId: q.id, skipped, answer: skipped ? null : isText ? null : isMulti ? sel : sel[0] ?? null, freeText: skipped ? null : free?.value.trim() || null };
    if (!skipped && !isText && payload.answer == null && !payload.freeText) return toast('Pick an option or write your own.');
    leave(async () => {
      const r = await post(`/api/sessions/${id}/answer`, payload);
      await renderQuestion(id, r, mode, skipped ? 'Skipped.' : reactionFor(q, payload.answer, payload.freeText));
    });
  };
  app.querySelectorAll('.opt').forEach((b) => b.onclick = () => {
    const v = b.dataset.id;
    if (isMulti && q.max && !sel.includes(v) && sel.length >= q.max) return toast(`Up to ${q.max}. Unpick one first.`);
    if (isMulti) {
      const excl = q.options.filter((o) => o.exclusive).map((o) => o.id);
      sel = sel.includes(v) ? sel.filter((x) => x !== v) : excl.includes(v) ? [v] : [...sel.filter((x) => !excl.includes(x)), v];
      app.querySelectorAll('.opt').forEach((x) => x.classList.toggle('on', sel.includes(x.dataset.id)));
    }
    else { sel = [v]; app.querySelectorAll('.opt').forEach((x) => x.classList.toggle('on', x.dataset.id === v)); if (free.hidden) setTimeout(() => submit(), 400); }
  });
  document.getElementById('next').onclick = () => submit(false);
  const skip = document.getElementById('skip'); if (skip) skip.onclick = () => submit(true);
  const back = document.getElementById('back'); if (back) back.onclick = () => leave(async () => renderQuestion(id, await post(`/api/sessions/${id}/back`), mode, ''));
  window.onkeydown = (e) => {
    if (e.target.tagName === 'TEXTAREA') { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); submit(false); } return; }
    if (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT') return;
    if (optIndex(e) >= 0 && !isText) { const b = app.querySelectorAll('.opt')[optIndex(e)]; if (b) { e.preventDefault(); b.click(); } }
    else if (e.key === 'Enter') { e.preventDefault(); submit(false); }
    else if (e.key === 'Backspace' && back) { e.preventDefault(); back.click(); }
  };
  // Screen readers land on the new question; sighted readers see no outline (the focus is not from the keyboard).
  if (isText) free.focus(); else { const qt = app.querySelector('.q .text'); if (qt) { qt.tabIndex = -1; qt.focus({ preventScroll: true }); } }
}

// The model-written questions failed (network, login): say so and offer a retry instead of a spinner forever.
function interviewRetry(id, mode, e) {
  setBar(null);
  app.innerHTML = h`<div class="interview"><div class="q"><div class="eyebrow">A hiccup</div><div class="text">I could not write the next questions.</div><p class="help">${e.message || ''}</p><div class="qactions"><button class="btn primary" id="retryQ">Try again</button><a class="btn ghost" href="#home">Home</a></div></div></div>`;
  document.getElementById('retryQ').onclick = () => interview(id);
}

function renderOnboardingDone() {
  app.innerHTML = h`<div class="interview"><div class="q"><div class="eyebrow">Taste profile</div><div class="text">Saved. Every answer keeps its date, so when your taste drifts, the old answer stays visible.</div>
    <p class="help">Next: import your reading history, or find a book for tonight.</p>
    <div class="row"><a class="btn primary big" href="#home">Find a book now</a><a class="btn big" href="#history">Import history</a><a class="btn big ghost" href="#profile">See profile</a></div></div></div>`;
}

async function renderSummary(id) {
  const s = await get(`/api/sessions/${id}`);
  const rows = s.answers.filter((a) => !a.skipped && !['onboarding', 'anchors'].includes(a.layer)).map((a) => {
    const opts = a.options || [];
    const ids = Array.isArray(a.answer) ? a.answer : a.answer != null ? [a.answer] : [];
    const labels = ids.map((x) => opts.find((o) => o.id === x)?.label || opts.find((o) => o.id === x)?.hint || x).filter(Boolean);
    return { q: a.question, a: [labels.join(', '), a.free_text].filter(Boolean).join(' · ') };
  });
  app.innerHTML = h`<div class="interview"><div class="q"><div class="eyebrow">That is everything</div><div class="text">Here is what I heard. Ready when you are.</div>
    <p class="help">${s.mode === 'path' ? 'Next I design the arc, think of candidates for every stage, read real reviews on each, and put the books in order with checkpoints and swaps. About six minutes; you can leave the page.' : s.mode === 'gift' ? 'Next I write a brief about them, think of candidates, read real reviews, and choose three to five safe-to-give books. About five minutes.' : 'Next I write a brief, think of 12 to 22 candidates, read real reviews on each, rank the ones worth your time, and then ask "Should I read this?" about each one so nothing doubtful gets through. About ten minutes; you can leave the page.'}</p>
    <div class="summary">${rows.map((r) => raw(h`<div class="s"><span class="k">${r.q.replace(/\?$/, '')}</span><span>${r.a}</span></div>`))}</div>
    <div class="qactions"><button class="btn primary big" id="go">${s.mode === 'path' ? 'Build my path' : s.mode === 'gift' ? 'Find the gift' : 'Find my books'}</button><button class="btn ghost" id="back">← Change an answer</button></div></div></div>`;
  const goBtn = document.getElementById('go'), backBtn = document.getElementById('back');
  goBtn.onclick = act(goBtn, async () => { window.onkeydown = null; await post(`/api/sessions/${id}/recommend`); renderProgress(id); });
  backBtn.onclick = act(backBtn, async () => { window.onkeydown = null; await renderQuestion(id, await post(`/api/sessions/${id}/back`), s.mode, ''); });
  // A fast pick when earlier searches left enough researched books behind: no new research, about three minutes.
  if (['full', 'quick'].includes(s.mode)) get('/api/researched').then((r) => {
    if (r.count < 8 || !document.contains(goBtn)) return;
    const fast = document.createElement('button'); fast.className = 'btn big'; fast.textContent = 'Fast pick, about five minutes';
    goBtn.after(fast);
    const cap = document.createElement('p'); cap.className = 'cap sec'; cap.style.marginTop = '10px';
    cap.textContent = `The fast pick skips new research: it chooses among ${r.count} books earlier searches already read up on and set aside. Good when you want an answer now; the full search finds books it has never looked at.`;
    goBtn.parentNode.after(cap);
    fast.onclick = act(fast, async () => { window.onkeydown = null; await post(`/api/sessions/${id}/recommend`, { instant: true }); renderProgress(id); });
  }).catch(() => {});
  window.onkeydown = (e) => { if (e.key === 'Enter' && document.getElementById('go') === goBtn) { e.preventDefault(); goBtn.click(); } };
}

// ---------- the research job ----------
const STEPS = [['brief', 'Reading your answers', 60], ['candidates', 'Thinking of candidates', 170], ['enrich', 'Fetching real descriptions, ratings and reviews', 60], ['digest', 'Reading the reviews, book by book', 90], ['rank', 'Choosing and ordering the list', 80], ['verify', 'A second, stricter look at every book', 110], ['rescue', 'Searching once more for your must-haves', 240]];
const WAIT_LINES = ['Librarians call this a readers\' advisory interview. It usually takes a desk and a cup of tea.', 'Ratings cluster between 3.8 and 4.2, so the reviews matter more than the stars.', 'Nearly half of abandoned books are dropped for a slow start. The opening pages get checked.', 'A must-have is a rule. A book that misses one is never slipped onto the list.', 'Everything you reject teaches the next session.'];
function renderProgress(id) {
  const log = []; const t0 = Date.now();
  let stepStart = t0; let lineIdx = 0; let timer; let es = null;
  const kept = new Set();
  // The progress screen belongs to the page it was opened on; once the reader navigates away it stops drawing.
  const gen = routeGen;
  const alive = () => { if (gen === routeGen) return true; clearInterval(timer); es?.close(); return false; };
  app.innerHTML = h`<div class="job"><div id="jobTop"></div><div id="jobFoot"></div><div id="jobCards"></div></div>`;
  const top = document.getElementById('jobTop'), cardsEl = document.getElementById('jobCards'), foot = document.getElementById('jobFoot');
  const current = () => { const last = log.length ? log[log.length - 1].step : 'brief'; return ['done', 'error'].includes(last) ? last : log.some((l) => l.step === 'rescue') ? 'rescue' : last; };
  const drawTop = () => {
    if (!alive()) return;
    const cur = current(); const done = cur === 'done';
    // A fast pick thinks of no new books and fetches nothing: two of the steps do not exist for it.
    const fast = log.some((l) => l.instant);
    const steps = STEPS.filter((x) => (x[0] !== 'rescue' || log.some((l) => l.step === 'rescue')) && !(fast && x[0] === 'enrich')).map((x) => (fast && x[0] === 'candidates' ? ['candidates', 'Gathering the books already researched', 5] : x));
    const total = steps.reduce((a, x) => a + x[2], 0);
    const ci = Math.max(0, steps.findIndex((x) => x[0] === cur));
    const before = steps.slice(0, ci).reduce((a, x) => a + x[2], 0);
    const inStep = Math.min(1, (Date.now() - stepStart) / 1000 / steps[ci][2]);
    const pct = done ? 100 : Math.min(97, Math.round(((before + inStep * steps[ci][2] * 0.95) / total) * 100));
    const leftSec = done ? 0 : Math.max(20, total - before - inStep * steps[ci][2]);
    const err = log.find((l) => l.step === 'error');
    const brief = log.find((l) => l.brief)?.brief;
    const hl = document.getElementById('howLong'); if (hl && fast) hl.textContent = 'A fast pick takes about five minutes and keeps going if you leave the page.';
    const wasOpen = [...top.querySelectorAll('details')].map((d) => d.open); // redrawn every second: keep what she opened open
    queueMicrotask(() => top.querySelectorAll('details').forEach((d, i) => { if (wasOpen[i]) d.open = true; }));
    top.innerHTML = h`
      ${!done && !err ? raw(h`<div class="flipwrap">${raw(FLIP)}</div>`) : ''}
      <div class="eyebrow">Working on it</div>
      <h2 style="margin-top:8px">${done ? 'Done. Opening your books.' : err ? (/Goodreads is not answering/.test(err.msg) ? 'Goodreads is not answering' : 'Something went wrong') : steps[ci][1] + '…'}</h2>
      <div class="bar"><div style="width:${pct}%"></div></div>
      <div class="pct"><span class="tabular">${pct}%</span><span>${done ? '' : err ? '' : leftSec > 90 ? `About ${Math.ceil(leftSec / 60)} minutes left` : 'Under two minutes left'}</span></div>
      ${err ? raw(h`<p style="color:var(--danger);margin-top:16px">${err.msg}</p><p class="row" style="margin-top:12px"><button class="btn primary" id="retry">Try again</button>${/Goodreads is not answering/.test(err.msg) ? raw('<button class="btn" id="fastInstead">Fast pick instead</button>') : ''}</p>`) : ''}
      <ul class="steps">${steps.map(([k, label], i) => {
        const msgs = log.filter((l) => l.step === k);
        const state = done || i < ci ? 'done' : i === ci ? 'active' : 'todo';
        const sub = msgs.length ? msgs[msgs.length - 1].msg : '';
        return raw(h`<li class="${state}"><span class="ico">${state === 'done' ? '✓' : state === 'active' ? raw('<span class="spinner"></span>') : ''}</span><span>${label}${sub && state !== 'todo' ? raw(h`<span class="sub">${sub}</span>`) : ''}</span></li>`);
      })}</ul>
      ${brief ? raw(h`<details style="margin-top:20px"><summary>How I read you today</summary><p class="readernow" style="font-size:18px">${brief.reader_now}</p>${brief.must_haves?.length ? raw(h`<p class="cap" style="margin-top:8px"><b>Your must-haves, as I will apply them:</b> ${brief.must_haves.join(' · ')}</p>`) : ''}</details>`) : ''}
      ${!done && !err ? raw(h`<p class="wait">${WAIT_LINES[lineIdx % WAIT_LINES.length]}</p>`) : ''}`;
    if (!err) document.title = done ? 'Your books are ready · Book Finder' : `${pct}% · Book Finder`;
    const retry = document.getElementById('retry'); if (retry) retry.onclick = act(retry, async () => { await post(`/api/sessions/${id}/recommend`); renderProgress(id); });
    const fi = document.getElementById('fastInstead'); if (fi) fi.onclick = act(fi, async () => { await post(`/api/sessions/${id}/recommend`, { instant: true }); renderProgress(id); });
  };
  // One card per candidate, drawn only when something about the books changes (so covers do not flicker).
  const drawCards = () => {
    if (!alive()) return;
    const cards = new Map();
    for (const ev of log) {
      if (ev.book) { const c = cards.get(ev.book.id) || {}; cards.set(ev.book.id, { ...c, ...ev.book, read: c.read || ev.step === 'digest' }); }
      if (ev.drop && cards.has(ev.drop.id)) cards.get(ev.drop.id).drop = ev.drop.reason;
      if (ev.verdict && cards.has(ev.verdict.id)) cards.get(ev.verdict.id).verdict = ev.verdict;
    }
    const list = [...cards.values()];
    if (!list.length) { cardsEl.innerHTML = ''; return; }
    const status = (c) => (c.verdict ? `Second look: ${verdictLabel(c.verdict.verdict)}, ${c.verdict.fit}%${c.verdict.missing?.length ? ' · misses a must-have' : ''}` : c.drop ? `Set aside: ${c.drop}` : c.read ? 'Reviews read' : 'Found. Its reviews are next.');
    cardsEl.innerHTML = h`<div class="section" style="margin-top:8px"><div class="eyebrow">Books I am looking at · <span class="tabular">${list.length}</span></div>
      <p class="cap sec" style="margin-top:6px;max-width:66ch">Each book appears as I find it, with what it is. If one catches your eye, or I set one aside and you disagree, press "Keep it in": it will be on your list whatever I decide, with an honest verdict beside it. "Look closer" opens its page in a new tab.</p>
      <div class="cands">${list.map((c) => raw(h`<div class="cand ${(c.drop || ['no', 'probably_not'].includes(c.verdict?.verdict)) && !kept.has(c.id) ? 'out' : ''}">${coverImg(c.cover, c.title, 'cover small')}<div>
        <div class="ttl">${c.title}</div><div class="by">${c.author || ''}${c.pages ? ` · ${c.pages} pages` : ''}${c.rating ? ` · ★ ${Number(c.rating).toFixed(1)}` : ''}</div>
        ${c.line ? raw(h`<p class="line">${c.line}</p>`) : ''}
        <div class="st">${status(c)}${kept.has(c.id) ? ' · kept by you' : ''}</div>
        <div class="row" style="gap:6px;margin-top:8px"><button class="btn sm ${kept.has(c.id) ? 'on' : ''}" data-keep="${c.id}">${kept.has(c.id) ? '✓ Kept in' : 'Keep it in'}</button><a class="btn sm ghost" href="#book/${c.id}" target="_blank" rel="noopener">Look closer ↗</a></div>
      </div></div>`))}</div></div>`;
  };
  cardsEl.onclick = async (e) => {
    const b = e.target.closest('[data-keep]'); if (!b) return;
    const bookId = Number(b.dataset.keep); const on = !kept.has(bookId);
    if (on) kept.add(bookId); else kept.delete(bookId);
    drawCards();
    try { await post(`/api/sessions/${id}/keep`, { bookId, keep: on }); toast(on ? 'It will be on your list.' : 'Left to my judgement again.'); } catch (er) { toast(er.message); }
  };
  fetch(`/api/sessions/${id}/kept`).then((r) => r.json()).then((j) => { for (const k of j.kept || []) kept.add(k); drawCards(); }).catch(() => {});
  // Something to do meanwhile, and a way to be called back.
  const canNotify = 'Notification' in window;
  foot.innerHTML = h`<div class="meanwhile"><span class="cap sec" id="howLong">This takes about ten minutes and keeps going if you leave the page.</span>${canNotify ? raw(h`<button class="btn sm" id="notifyBtn">${Notification.permission === 'granted' ? '✓ I will tell you when it is ready' : 'Tell me when it is ready'}</button>`) : ''}<span id="meanLinks"></span></div>`;
  const nb = document.getElementById('notifyBtn');
  if (nb) nb.onclick = async () => { const p = await Notification.requestPermission(); nb.textContent = p === 'granted' ? '✓ I will tell you when it is ready' : 'Notifications are blocked in this browser'; };
  fetch('/api/state').then((r) => r.json()).then((st) => {
    const el = document.getElementById('meanLinks'); if (!el || gen !== routeGen) return;
    const rd = (st.reading || [])[0];
    el.innerHTML = h`<a class="btn sm ghost" href="#trainer" target="_blank" rel="noopener">Meanwhile: rate a few books you know ↗</a>${rd ? raw(h`<a class="btn sm ghost" href="#book/${rd.book_id}" target="_blank" rel="noopener">Meanwhile: how is ${rd.title} going? ↗</a>`) : ''}${st.followups ? raw(h`<a class="btn sm ghost" href="#followups" target="_blank" rel="noopener">Meanwhile: tell me about ${st.followups} earlier ${st.followups === 1 ? 'pick' : 'picks'} ↗</a>`) : ''}`;
  }).catch(() => {});
  drawTop();
  clearInterval(renderProgress.timer);
  timer = renderProgress.timer = setInterval(() => { if ((Date.now() - t0) % 12000 < 1000) lineIdx++; drawTop(); }, 1000);
  es = new EventSource(`/api/sessions/${id}/events`);
  es.onmessage = (e) => {
    if (!alive()) return;
    const ev = JSON.parse(e.data);
    if (ev.step === 'idle') { es.close(); clearInterval(timer); return get(`/api/sessions/${id}`).then((s) => (s.status === 'recommended' ? go(`results/${id}`) : interview(id))); }
    const prevStep = current();
    log.push(ev); if (current() !== prevStep) stepStart = Date.now(); drawTop();
    if (ev.book || ev.drop || ev.verdict) drawCards();
    if (ev.step === 'done') {
      es.close(); clearInterval(timer);
      if (document.hidden && canNotify && Notification.permission === 'granted') { try { new Notification('Book Finder', { body: 'Your books are ready.' }); } catch {} }
      setTimeout(() => { if (gen === routeGen) go(`results/${id}`); }, 600);
    }
    if (ev.step === 'error') { es.close(); clearInterval(timer); }
  };
  es.onerror = () => { es.close(); setTimeout(() => { if (!alive()) return; get(`/api/sessions/${id}`).then((s) => (s.status === 'recommended' ? go(`results/${id}`) : s.running ? renderProgress(id) : null)); }, 2000); };
}

// ---------- results ----------
// The fit of one book: for today (the judge's number), and in general (lasting taste) when the judge gave both.
function fitBlock(f) {
  const c = f.check;
  const n = c?.fit ?? (f.confidence != null && f.confidence > 0 ? Math.round(f.confidence * 100) : null);
  if (n == null) return '';
  return raw(h`<div class="fitb"><b class="tabular">${n}%</b><div class="m"><i style="width:${Math.max(4, Math.min(100, n))}%"></i></div><span>${c ? `${verdictLabel(c.verdict)} · ${f.nudged ? 'judged before your change' : 'for today'}` : 'my estimate'}</span>${c?.fit_general != null ? raw(h`<span><span class="tabular">${c.fit_general}%</span> in general</span>`) : ''}${c && !f.nudged && bestFitEver && c.fit >= bestFitEver && c.fit >= 50 ? raw('<span class="best">the highest I have given you</span>') : ''}</div>`);
}
// The labels on a book: romance and series always, then whatever this search made relevant. Older picks fall back to the digest.
function strip(g, d) {
  let items = Array.isArray(g) && g.length ? g : null;
  if (!items && d?.romance) {
    const ro = d.romance;
    items = [{ label: 'Romance', value: ro.role === 'none' ? 'none' : [{ hint: 'a hint', subplot: 'a subplot', central: 'at the centre' }[ro.role] || ro.role, (ro.tropes || [])[0], ro.heat && !['none', 'unknown'].includes(ro.heat) ? HEAT[ro.heat] || ro.heat : ''].filter(Boolean).join(', ') }, d.series ? { label: 'Series', value: String(d.series).split(/[;(]|\. |, (?=readers|reviewers|sequels)/)[0].trim().slice(0, 70) } : null].filter(Boolean);
  }
  if (!items) return '';
  // One Romance label and one Series label: older reports also carry "Romance weight" and the like.
  items = items.filter((x, i) => !(i > 0 && /^(romance|love story|series)\b/i.test(x.label) && items.slice(0, i).some((y) => y.label.split(' ')[0].toLowerCase() === x.label.split(' ')[0].toLowerCase())));
  return raw(h`<div class="strip">${items.map((x) => raw(h`<span class="chip ${/unclear|unknown/i.test(x.value) ? '' : 'lamp'}">${x.label} <b>${x.value}</b></span>`))}</div>`);
}
const NUDGES = ['More romance', 'Less romance', 'Funnier', 'Faster start', 'Better written', 'Shorter', 'Standalone only', 'Less young-adult', 'Stranger', 'Safer choices'];
const SLIDERS = [['Lighter', 'Darker'], ['Slower burn', 'Faster'], ['Sweeter', 'Spicier'], ['Cleverer', 'More pure fun']];
let bestFitEver = null;
const REMOVED = 'Removed from the list';
// One line of answers under every book in a report: where to keep it, what you think of it, or take it off the list.
// What happened to a book outranks where it is kept: such a row shows the outcome instead of the Keep answers.
const RECORDED = ['finished', 'dropped', 'not_for_me', 'already_read', 'started'];
const placeOf = (r) => (r.feedback_note === REMOVED ? '' : r.shelf === 'Up next' ? 'up_next' : r.shelf === 'Maybe' ? 'maybe' : '');
function rowActs(r) {
  const place = placeOf(r);
  const tog = (attr, val, label, tip, on) => raw(h`<button class="tog" ${attr}="${val}" data-rec="${r.id}" aria-pressed="${on ? 'true' : 'false'}" title="${tip}">${label}</button>`);
  const keep = RECORDED.includes(r.feedback)
    ? raw(h`<span class="actgrp"><span class="actlbl">Outcome</span><span class="outcome">${labelFeedback(r.feedback)}</span><a class="cap" href="#past">change</a></span>`)
    : raw(h`<span class="actgrp" data-keep><span class="actlbl">Keep</span>${tog('data-place', 'up_next', 'Up next', 'Puts the book on your Up next shelf. Press again to take it off.', place === 'up_next')}${tog('data-place', 'maybe', 'Maybe', 'Puts the book on your Maybe shelf: curious, not sure yet. Press again to take it off.', place === 'maybe')}${tog('data-place', 'removed', 'Remove', 'Takes the book off this list. It says nothing about your taste.', false)}</span>`);
  return raw(h`${keep}
    <span class="actgrp"><span class="actlbl">Your take</span>${tog('data-react', 'love', 'Love it', 'A great suggestion: I look for more like it. This does not save the book; use Keep for that.', r.reaction === 'love')}${tog('data-react', 'hate', 'Hate it', 'A bad suggestion: I steer away from books like it. This does not remove the book; use Remove for that.', r.reaction === 'hate')}</span>
    <select class="linksel" data-more="${r.id}" data-title="${r.title}" aria-label="More answers"><option value="">More…</option>${RECORDED.includes(r.feedback) ? '' : raw('<option value="read">I have read it</option>')}<option value="more">Re-rank this list: more like this</option><option value="less">Re-rank this list: less like this</option></select>`);
}
// The small text after the answers says only what the buttons do not: a shelf other than Up next and Maybe.
const rowNote = (r) => (RECORDED.includes(r.feedback) || r.feedback_note === REMOVED || !r.shelf || ['Up next', 'Maybe'].includes(r.shelf) ? '' : `On ${r.shelf}`);
const rowGone = (r) => raw(h`<div class="rowgone noprint" hidden><span><b>${r.title}</b> is off this list.</span><button class="linkbtn" data-back="${r.id}">Put it back</button></div>`);
function pickRow(r, i, shelves, sessionId, giftFor) {
  if (r.feedback_note === REMOVED) return raw('');
  const f = r.fit;
  return raw(h`<div class="rowpick ${r.reaction === 'hate' ? 'faded' : ''}" data-row="${r.id}">
    <div class="rowhead" data-toggle="${r.id}" role="button" tabindex="0" aria-expanded="false">
      <span class="rn tabular">${i + 1}</span>
      ${coverImg(r.cover, r.title, 'cover small')}
      <div class="rmain"><div class="ttl">${r.title}</div><div class="by">${r.author}${r.pages ? ` · ${r.pages} pages` : ''}${f.slot ? raw(h` · <b>${f.slot.replace(/_/g, ' ')}</b>`) : ''}</div>
        <div class="hl2">${f.headline || ''}</div>${strip(f.check?.glance, r.review_digest)}
        ${f.check?.missing?.length ? raw(h`<div class="cap" style="color:var(--danger);margin-top:6px">Misses a must-have: ${f.check.missing.join('; ')}</div>`) : ''}</div>
      ${fitBlock(f)}
    </div>
    <div class="rowacts noprint"><button class="linkbtn" data-toggle="${r.id}" data-label>Read the full case</button>${giftFor ? '' : raw(h`${rowActs(r)}`)}<span class="saved" data-saved="${r.id}">${giftFor ? (r.feedback ? labelFeedback(r.feedback) : '') : rowNote(r)}</span></div>${giftFor ? '' : rowGone(r)}
    <div class="rowfull" id="full-${r.id}" hidden>${pickCard(r, shelves, sessionId, giftFor)}</div>
  </div>`);
}
// A borderline book in the same row format: the judge's one-line answer instead of a full case (that lives on its book page).
function maybeRow(r, i) {
  if (r.feedback_note === REMOVED) return raw('');
  const c = r.fit.check;
  return raw(h`<div class="rowpick ${r.reaction === 'hate' ? 'faded' : ''}" data-row="${r.id}">
    <div class="rowhead static">
      <span class="rn tabular">${i + 1}</span>
      <a href="#book/${r.book_id}">${coverImg(r.cover, r.title, 'cover small')}</a>
      <div class="rmain"><div class="ttl"><a href="#book/${r.book_id}" style="color:inherit">${r.title}</a></div><div class="by">${r.author}${r.pages ? ` · ${r.pages} pages` : ''}</div>
        <div class="hl2">${c.headline || r.fit.one_line || ''}</div>${strip(c.glance, r.review_digest)}</div>
      ${fitBlock(r.fit)}
    </div>
    <div class="rowacts noprint"><a href="#book/${r.book_id}">Read the verdict</a>${rowActs(r)}<span class="saved" data-saved="${r.id}">${rowNote(r)}</span></div>${rowGone(r)}
  </div>`);
}
async function results(id) {
  const s = await get(`/api/sessions/${id}`);
  if (s.status !== 'recommended') return interview(id);
  const shelves = await get('/api/shelves');
  const picks = s.recommendations.filter((r) => r.fit?.kind === 'pick');
  const runners = s.recommendations.filter((r) => r.fit?.kind === 'runner_up');
  const exceptions = s.recommendations.filter((r) => r.fit?.kind === 'exception');
  const b = s.brief || {};
  bestFitEver = s.best_fit_ever ?? null;
  const isPath = s.mode === 'path', isGift = s.mode === 'gift';
  const who = isGift ? (s.answers.find((a) => a.q_id === 'gift_who')?.free_text || 'them') : null;
  const musts = b.must_haves || []; const mr = b.must_report;
  // The must-haves were the bottleneck only when fewer than two judged books had them all.
  const mustFail = !isPath && !isGift && musts.length > 0 && picks.length < 2 && (!mr || mr.passed_all < 2);
  // Borderline books join the list below the picks: more choice, each with its number and the reason for the doubt.
  const maybes = isPath ? [] : runners.filter((r) => r.fit.check?.verdict === 'maybe' && !r.fit.check.missing?.length && r.feedback_note !== REMOVED).sort((x, y) => y.fit.check.fit - x.fit.check.fit);
  const others = runners.filter((r) => !maybes.includes(r));
  // A book she kept against the judge's advice stays on the page, below the ones the judge stands behind.
  const keptLow = isPath ? [] : picks.filter((r) => r.feedback_note !== REMOVED && r.fit.kept && r.fit.check && !['yes', 'probably'].includes(r.fit.check.verdict));
  const main = picks.filter((r) => !keptLow.includes(r) && (isPath || r.feedback_note !== REMOVED));
  const dropped = (b.dropped || []).filter((d) => d.title);
  const runnerRow = (r, body) => raw(h`<div class="runner">${coverImg(r.cover, r.title)}<div><div class="ttl"><a href="#book/${r.book_id}" style="color:inherit">${r.title}</a></div><div class="by">${r.author} · ${r.year || ''}</div>${body}${strip(r.fit.check?.glance, r.review_digest)}${checkLine(r.fit.check)}<div class="actions" style="border:0;padding-top:10px;margin-top:6px">${shelfMenu(r, shelves)}<span class="saved" data-saved="${r.id}">${r.feedback ? labelFeedback(r.feedback) : ''}</span></div></div></div>`);
  app.innerHTML = h`
  <section class="section" style="padding-top:8px">
    <div class="row between" style="align-items:flex-start"><div class="eyebrow">${when(s.started_at)} · ${isPath ? 'the arc' : isGift ? `a gift for ${who}` : 'your books for today'}</div>${isPath ? raw(h`<div class="spotwrap">${raw(COMPASS)}</div>`) : ''}</div>
    ${isPath ? raw(h`<p class="readernow" style="margin-top:12px">${b.reader_now || s.summary || ''}</p>`) : ''}
    ${b.note_to_reader ? raw(h`<p class="note" style="margin-top:12px">${b.note_to_reader}</p>`) : ''}
    ${b.nudges?.length ? raw(h`<p class="cap sec" style="margin-top:8px">Adjusted for: ${b.nudges.map((n) => n.text).join(' · ')}</p>`) : ''}
    ${isPath ? '' : raw(h`<details><summary>How I read you today</summary><p class="readernow" style="font-size:18px">${b.reader_now || s.summary || ''}</p></details>`)}
    <details><summary>The brief</summary><dl class="facts">
      <dt>Need</dt><dd>${b.need}</dd><dt>Pace</dt><dd>${b.appeal_targets?.pace}</dd><dt>Tone</dt><dd>${(b.appeal_targets?.tone || []).join(', ')}</dd>
      <dt>Style</dt><dd>${(b.appeal_targets?.style || []).join(', ')}</dd><dt>Moods</dt><dd>${(b.appeal_targets?.moods || []).join(', ')}</dd><dt>Doorway</dt><dd>${b.appeal_targets?.doorway}</dd>
      <dt>Must have</dt><dd>${musts.length ? musts.map((m) => raw(h`${m}<br>`)) : 'nothing set'}</dd>${b.must_examples?.length ? raw(h`<dt>Your examples</dt><dd>${b.must_examples.join(', ')}</dd>`) : ''}
      <dt>Hard excludes</dt><dd>${(b.hard_excludes || []).join(', ') || 'none'}</dd><dt>Soft avoid</dt><dd>${(b.soft_avoid || []).join(', ') || 'none'}</dd></dl>
    </details>
  </section>
  ${mustFail ? raw(h`<section class="section"><div class="mustfail">
    <h2>${picks.length ? 'Only one book has everything you asked for' : 'I could not find a book that has all of this'}</h2>
    <ul class="plain" style="margin-top:10px">${musts.map((m) => raw(h`<li>${m}</li>`))}</ul>
    ${mr ? raw(h`<p style="margin-top:12px;max-width:66ch">I judged <b>${mr.judged}</b> books against their real reviews${b.pool?.length ? `, out of ${b.pool.length} researched` : ''}, and searched a second time when the first list failed. <b>${mr.passed_all}</b> had every must-have${mr.passed_all > picks.length ? ', and the rest of those were not good enough for you on other grounds' : ''}.${mr.failed.some((x) => x.count) ? raw(h` What ruled out the most: ${mr.failed.filter((x) => x.count).slice(0, 3).map((x) => raw(h`<b>${x.must}</b> (${x.count} of ${mr.judged})`)).reduce((a, x, k) => (k ? [...a, ', ', x] : [x]), [])}.`) : ''}</p>`) : ''}
    <p style="margin-top:10px;max-width:66ch">A must-have is a rule, so I am telling you instead of bending it. Maybe the combination is rare, or maybe I read one of these differently from you. One example settles that better than any description.</p>
    <label class="lbl" for="mustEx">A book that, for you, has all of this (one you have read is fine)</label>
    <input type="text" id="mustEx" placeholder="Title and author" autocomplete="off">
    <div class="lbl">Or turn a rule into a strong wish for this search</div>
    <div class="row" style="gap:6px 16px">${musts.map((m) => raw(h`<label class="cap"><input type="checkbox" data-relax="${m}"> ${m.split(':')[0]}</label>`))}</div>
    <div class="row" style="margin-top:16px"><button class="btn primary" id="mustGo">Search again with this</button><span class="cap sec">A new search, about ten minutes. The closest calls are below meanwhile.</span></div>
  </div></section>`) : ''}
  <section class="section">
    <div class="row between" style="margin-bottom:12px"><div class="eyebrow">${isPath ? `Your path: ${picks.length} books` : isGift ? `${picks.length} gifts to choose from` : main.length ? `${main.length} ${main.length === 1 ? 'book' : 'books'}, best fit first` : 'Nothing passed'}</div><div class="row noprint"><button class="btn sm" id="slateChatBtn">Ask about these</button><button class="btn sm" id="copyMd">Copy as text</button><a class="btn sm" href="/api/sessions/${id}/export?download=1">Download .md</a><button class="btn sm ghost" id="printBtn">Print</button></div></div>
    ${isPath || isGift || !(main.length + maybes.length + keptLow.length) ? '' : raw(h`<p class="cap sec noprint" style="margin:-4px 0 14px;max-width:70ch">Under each book you can give two answers: <b>Keep</b> says where the book goes, <b>Your take</b> says what you think of the suggestion. Press one in each, or just one. Press a lit answer again to take it back.</p>`)}
    <div id="slateChat" hidden style="margin-bottom:24px">${chatPanel({ sessionId: id, starters: ['Which one should I start tonight?', 'Compare the top two for me', 'Why nothing lighter / funnier?', 'Which is best as an audiobook?', 'What would a Polish reader get here?'] })}</div>
    ${!picks.length ? raw(h`<p class="sec" style="max-width:62ch">No book passed both the must-haves and the second look this time. The closest calls are below.</p>`) : isPath ? raw(h`<div class="pathline">${picks.map((r, i) => pathStage(r, i, b, shelves, id))}</div>`) : raw(h`<div class="rowpicks">${main.map((r, i) => pickRow(r, i, shelves, id, isGift ? who : null))}</div>`)}
    ${maybes.length ? raw(h`<div class="eyebrow listdiv">Borderline · a "maybe" each, with the reason for the doubt</div><div class="rowpicks">${maybes.map((r, i) => maybeRow(r, main.length + i))}</div>`) : ''}
    ${keptLow.length ? raw(h`<div class="eyebrow listdiv">Kept at your word · my honest verdict beside it</div><div class="rowpicks">${keptLow.map((r, i) => pickRow(r, main.length + maybes.length + i, shelves, id, null))}</div>`) : ''}
  </section>
  ${isPath || !picks.length ? '' : raw(h`<section class="section noprint" id="nudgeSec"><div class="eyebrow">Close, but not quite?</div>
    <p class="cap sec" style="margin-top:6px;max-width:66ch">Say what to change and I rank the books already researched for this report again${b.pool?.length ? ` (${b.pool.length} of them)` : ''}. About a minute, nothing is fetched again.</p>
    <div class="sliders">${SLIDERS.map(([lo, hi], k) => raw(h`<label class="sl"><span>${lo}</span><input type="range" min="-2" max="2" step="1" value="0" data-sl="${k}" aria-label="${lo} to ${hi}"><span>${hi}</span></label>`))}</div>
    <div class="row" style="gap:8px;margin-top:14px" id="nudgeChips">${NUDGES.map((n) => raw(h`<button class="chip" data-n="${n}" aria-pressed="false">${n}</button>`))}</div>
    <div id="nudgeTokens" class="row" style="gap:8px;margin-top:10px"></div>
    <div class="row" style="margin-top:12px;flex-wrap:nowrap"><input type="text" id="nudgeText" placeholder="or in your words: like the second one but with more romance; no chosen-one plots" autocomplete="off" style="flex:1;min-width:0"><button class="btn primary" id="nudgeGo">Adjust the list</button></div>
    <div id="nudgeStatus" class="cap sec" style="margin-top:8px"></div></section>`)}
  ${exceptions.length ? raw(h`<section class="section"><details ${picks.length ? '' : 'open'}><summary>Near misses: good books that break one must-have (${exceptions.length})</summary><p class="cap sec" style="max-width:62ch">These miss one thing you said the book must have, so they are not on the list. Save one only if the reason wins you over; "Not for me" teaches the tool your rule was right.</p>${exceptions.map((r) => runnerRow(r, raw(h`<p style="margin-top:6px;font-size:17px"><b>Missing:</b> ${r.fit.missing}</p><p style="margin-top:4px;font-size:17px"><b>Worth it anyway?</b> ${r.fit.worth_it_because}</p>`)))}</details></section>`) : ''}
  ${others.length ? raw(h`<section class="section"><div class="eyebrow">${picks.length ? 'Also considered' : 'The closest calls'}</div>${others.map((r) => runnerRow(r, raw(h`<p style="margin-top:6px;font-size:17px">${r.fit.one_line}</p>`)))}</section>`) : ''}
  ${dropped.length ? raw(h`<section class="section"><details><summary>Set aside after reading the reviews (${dropped.length})</summary><p class="cap sec" style="max-width:62ch">Books I researched and left out, each with the reason. Disagree with one? Add it and it joins your list with an honest verdict.</p>${dropped.map((d) => raw(h`<div class="aside"><div><b>${d.title}</b><div class="cap sec">${d.reason}</div></div>${d.book_id ? raw(h`<div class="row noprint" style="flex-wrap:nowrap"><a class="btn sm ghost" href="#book/${d.book_id}">Look</a><button class="btn sm" data-addbook="${d.book_id}">Add it anyway</button></div>`) : ''}</div>`))}</details></section>`) : ''}
  <section class="section row"><a class="btn" href="#home">New search</a><button class="btn" id="again">Same answers, a fresh search</button><span class="cap sec">Researches a new long list, excluding everything shown here. About ten minutes.</span></section>`;
  wireShelfButtons(s.recommendations);
  wireChats();
  app.querySelectorAll('[data-happened]').forEach((x) => x.onclick = () => goDebrief(x.dataset.book, x.dataset.happened, 'ask'));
  // Rows open and close; links and buttons inside a row keep their own behaviour.
  const toggle = (recId) => { const full = document.getElementById(`full-${recId}`); if (!full) return; full.hidden = !full.hidden; app.querySelectorAll(`[data-toggle="${recId}"]`).forEach((x) => { x.setAttribute('aria-expanded', String(!full.hidden)); if (x.hasAttribute('data-label')) x.textContent = full.hidden ? 'Read the full case' : 'Close the full case'; }); };
  app.querySelectorAll('[data-toggle]').forEach((x) => { x.onclick = (e) => { if (e.target.closest('a')) return; toggle(x.dataset.toggle); }; x.onkeydown = (e) => { if (e.key === 'Enter' && e.target === x) { e.preventDefault(); toggle(x.dataset.toggle); } }; });
  document.getElementById('slateChatBtn').onclick = () => { const el = document.getElementById('slateChat'); el.hidden = !el.hidden; if (!el.hidden) el.querySelector('textarea')?.focus(); };
  document.getElementById('copyMd').onclick = async () => { const t = await (await fetch(`/api/sessions/${id}/export`)).text(); try { await navigator.clipboard.writeText(t); toast('Copied the list as text'); } catch { toast('Could not copy; use Download instead'); } };
  document.getElementById('printBtn').onclick = () => window.print();
  // Adjusting the list: chips, "more/less like this" on a row, and her own words all go into one request.
  const nudgeGo = document.getElementById('nudgeGo');
  if (nudgeGo) {
    const tokens = new Set(); const tokEl = document.getElementById('nudgeTokens'); const status = document.getElementById('nudgeStatus');
    const paintTokens = () => { tokEl.innerHTML = [...tokens].map((t) => h`<button class="chip lamp" data-tok="${t}" title="Remove">${t} ✕</button>`).join(''); tokEl.querySelectorAll('[data-tok]').forEach((x) => x.onclick = () => { tokens.delete(x.dataset.tok); paintTokens(); }); };
    app.querySelectorAll('[data-n]').forEach((c) => c.onclick = () => c.setAttribute('aria-pressed', c.getAttribute('aria-pressed') === 'true' ? 'false' : 'true'));
    const addNudge = (t) => { tokens.add(t); paintTokens(); toast('Added. Press "Adjust the list" when you are ready.'); document.getElementById('nudgeSec').scrollIntoView({ behavior: 'smooth', block: 'center' }); };
    app.querySelectorAll('[data-nudge]').forEach((x) => x.onclick = () => addNudge(x.dataset.nudge));
    app.onBfNudge = addNudge;
    const run = act(nudgeGo, async () => {
      const slid = [...app.querySelectorAll('[data-sl]')].map((x) => { const v = Number(x.value); if (!v) return ''; const [lo, hi] = SLIDERS[Number(x.dataset.sl)]; return `${Math.abs(v) === 2 ? 'much ' : ''}${(v < 0 ? lo : hi).toLowerCase()}`; });
      const parts = [...slid, ...[...app.querySelectorAll('[data-n][aria-pressed="true"]')].map((c) => c.dataset.n.toLowerCase()), ...tokens, document.getElementById('nudgeText').value.trim()].filter(Boolean);
      if (!parts.length) return toast('Pick a change, or say it in your words.');
      status.innerHTML = '<span class="spinner"></span> Ranking the researched books again… about a minute.';
      try { await post(`/api/sessions/${id}/nudge`, { text: parts.join('; ') }); } catch (e) { status.textContent = ''; throw e; }
      toast('Adjusted.'); results(id); window.scrollTo({ top: 0 });
    });
    nudgeGo.onclick = run;
    document.getElementById('nudgeText').onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); run(); } };
  }
  const mustGo = document.getElementById('mustGo');
  if (mustGo) mustGo.onclick = act(mustGo, async () => {
    const example = document.getElementById('mustEx').value.trim();
    const relax = [...app.querySelectorAll('[data-relax]:checked')].map((x) => x.dataset.relax);
    if (!example && !relax.length) return toast('Name a book that has it, or tick a rule to relax.');
    await post(`/api/sessions/${id}/retry-musts`, { example, relax }); renderProgress(id); window.scrollTo({ top: 0 });
  });
  app.querySelectorAll('[data-addbook]').forEach((x) => x.onclick = act(x, async () => { x.textContent = 'Judging it… about half a minute'; try { await post(`/api/sessions/${id}/add-book`, { bookId: Number(x.dataset.addbook) }); } catch (e) { x.textContent = 'Add it anyway'; throw e; } toast('Added to your list.'); results(id); }));
  const againBtn = document.getElementById('again');
  againBtn.onclick = act(againBtn, async () => {
    for (const r of s.recommendations) if (!r.feedback) await post(`/api/recommendations/${r.id}/feedback`, { feedback: 'not_now' });
    await post(`/api/sessions/${id}/recommend`); renderProgress(id);
  });
}

function pathStage(r, i, b, shelves, sessionId) {
  const stage = (b.stages || [])[i] || {};
  const f = r.fit;
  return raw(h`<div class="stage">
    <div class="stagemark"><span class="num tabular">${i + 1}</span><span class="line"></span></div>
    <div class="stagebody">
      <div class="stagehead"><span class="eyebrow">Stage ${i + 1}${stage.weeks ? ` · about ${stage.weeks} ${stage.weeks === 1 ? 'week' : 'weeks'}` : ''}</span>${stage.from_state ? raw(h`<span class="cap sec">${stage.from_state} → ${stage.to_state}</span>`) : ''}</div>
      ${pickCard(r, shelves, sessionId, null, true)}
      ${f.checkpoint ? raw(h`<div class="checkpoint"><b>Checkpoint.</b> ${f.checkpoint}${f.alternate ? raw(h` <span class="alt">Swap: <a href="#book/${f.alternate.book_id}">${f.alternate.title}</a> (${f.alternate.author})${f.alternate.when ? `, ${f.alternate.when}` : ''}.</span>`) : ''}</div>`) : ''}
      ${f.transition ? raw(h`<p class="transition">${f.transition}</p>`) : ''}
    </div></div>`);
}
const GET_LINKS = (r) => {
  const q = encodeURIComponent(`${r.title} ${r.author || ''}`);
  const pl = r.extra?.lubimyczytac;
  return [
    r.url ? ['Goodreads', r.url] : null,
    ['Google Books', `https://www.google.com/books/feeds/volumes?q=${q}`.replace('/books/feeds/volumes?q=', '/search?tbm=bks&q=')],
    ['Open Library', `https://openlibrary.org/search?q=${q}`],
    ['StoryGraph', `https://app.thestorygraph.com/browse?search_term=${q}`],
    ['Libby / OverDrive', `https://www.overdrive.com/search?q=${q}`],
    ['Audible', `https://www.audible.com/search?keywords=${q}`],
    pl ? ['lubimyczytac.pl', pl.url] : ['lubimyczytac.pl', `https://lubimyczytac.pl/szukaj/ksiazki?phrase=${q}`],
    ['Legimi', `https://www.legimi.pl/szukaj/?q=${encodeURIComponent(pl?.polishTitle || r.title)}`],
    ['Empik', `https://www.empik.com/szukaj/produkt?q=${encodeURIComponent(pl?.polishTitle || r.title)}`],
  ].filter(Boolean);
};
function getLinks(r) {
  const pl = r.extra?.lubimyczytac;
  return raw(h`<details class="noprint"><summary>Where to get it</summary>
    ${pl ? raw(h`<p class="cap">Polish edition: <b>${pl.polishTitle}</b>${pl.translator ? `, translated by ${pl.translator}` : ''}${pl.rating10 ? `, ${pl.rating10}/10 on lubimyczytac.pl` : ''}${pl.audiobook ? ', audiobook exists' : ''}.</p>`) : r.extra?.polishChecked ? raw('<p class="cap sec">No Polish edition found on lubimyczytac.pl.</p>') : ''}
    <div class="links">${GET_LINKS(r).map(([n, u]) => raw(h`<a class="chip" href="${u}" target="_blank" rel="noopener">${n} ↗</a>`))}</div></details>`);
}
function pickCard(r, shelves, sessionId, giftFor = null, inPath = false) {
  const f = r.fit; const d = r.review_digest;
  const chips = [d?.appeal?.pace, ...(d?.appeal?.moods || [])].filter(Boolean).slice(0, 3);
  return raw(h`<article class="card pick" data-rec="${r.id}">
    <a href="#book/${r.book_id}">${coverImg(r.cover, r.title)}</a>
    <div>
      <div class="head">${inPath ? '' : raw(h`<span class="chip amber">${(f.slot || '').replace(/_/g, ' ')}</span>`)}${f.reread ? raw('<span class="chip lamp">a reread</span>') : ''}${rating(r.rating, r.ratings_count)}</div>
      <div class="ttl"><a href="#book/${r.book_id}">${r.title}</a></div>
      <div class="by">${r.author} · ${r.year || ''}${r.pages ? ` · ${r.pages} pages` : ''}${d?.polarising ? ' · polarising' : ''}</div>
      <div class="row" style="gap:6px">${chips.map((c) => raw(h`<span class="chip">${c}</span>`))}</div>
      ${strip(f.check?.glance, d)}
      <div class="hl">${f.headline}</div>
      <p class="why">${f.why_now}</p>
      ${checkLine(f.check)}
      <dl class="facts">
        ${glance(d, r)}
        <dt>Readers love</dt><dd>${f.what_readers_love}</dd>
        <dt>Readers complain</dt><dd>${f.what_readers_complain}</dd>
        <dt>Risk for you</dt><dd>${f.risk_for_you}</dd>
        <dt>The opening</dt><dd>${f.first_pages}</dd>
        <dt>Read if</dt><dd>${f.read_if}</dd>
        <dt>Skip if</dt><dd>${f.skip_if}</dd>
        ${f.audio_note ? raw(h`<dt>As audio</dt><dd>${f.audio_note}</dd>`) : ''}
      </dl>
      ${d?.quotes?.length ? raw(h`<details><summary>What readers actually wrote</summary>${d.quotes.map((q) => raw(h`<div class="quote">“${q}”</div>`))}${d.content_notes?.length ? raw(h`<div class="cap sec">Content notes: ${d.content_notes.join(', ')}</div>`) : ''}</details>`) : ''}
      <details><summary>Description</summary><p class="prose" style="font-size:17px">${(r.description || '').slice(0, 1200)}</p><p class="cap"><a href="${r.url}" target="_blank" rel="noopener">Open on Goodreads ↗</a></p></details>
      ${getLinks(r)}
      <div class="actions">${giftFor ? raw(h`<button class="btn sm primary" data-shelf="Gifts" data-rec="${r.id}" data-ask="Who is it for, and any note?" data-prefill="For ${giftFor}">Choose as the gift</button><button class="btn sm ghost" data-shelf="Not for me" data-rec="${r.id}" data-ask="Why not for them? One line.">Not for them</button>`) : shelfMenu(r, shelves)}<span class="saved" data-saved="${r.id}">${r.feedback ? labelFeedback(r.feedback) : ''}</span></div>
      <div class="actions noprint" style="border:0;padding-top:8px;margin-top:4px"><button class="btn sm" data-chattoggle="chat-${r.book_id}">Ask about this book</button>${giftFor ? '' : raw(h`<button class="btn sm ${r.feedback ? 'ghost' : ''}" data-happened="${r.id}" data-book="${r.book_id}">${r.feedback ? 'Change what happened' : 'Read it? What happened'}</button>`)}${r.feedback ? outcomeChip(r) : ''}</div>
      <div id="chat-${r.book_id}" hidden>${chatPanel({ bookId: r.book_id, sessionId, starters: ['How slow is the opening, honestly?', 'How dark does it get?', 'Anything in it that would bother me?', 'What is it actually about, no spoilers?', 'Why this over the runners-up?', 'Is there a Polish edition or a good audiobook?'] })}</div>
    </div></article>`);
}

// ---------- chat panel ----------
function chatPanel({ bookId = null, sessionId = null, starters = [] }) {
  return raw(h`<div class="chat" data-chat data-book="${bookId || ''}" data-session="${sessionId || ''}">
    <div class="msgs"></div>
    <div class="starters">${starters.map((s) => raw(h`<button class="chip" data-starter>${s}</button>`))}</div>
    <form class="askrow"><textarea rows="1" placeholder="Ask anything about ${bookId ? 'this book' : 'these picks'}: pace, darkness, spoilers on request, editions, comparisons…"></textarea><button class="btn primary" type="submit">Ask</button></form>
    <div class="cap sec chatfoot">Answers use the real reviews and your profile. <button class="linkbtn" data-clear>Clear conversation</button></div>
  </div>`);
}
function wireChats() {
  app.querySelectorAll('[data-chattoggle]').forEach((b) => b.onclick = () => { const el = document.getElementById(b.dataset.chattoggle); el.hidden = !el.hidden; if (!el.hidden) el.querySelector('textarea').focus(); });
  app.querySelectorAll('[data-chat]').forEach(async (el) => {
    const bookId = Number(el.dataset.book) || null, sessionId = Number(el.dataset.session) || null;
    const msgs = el.querySelector('.msgs'), form = el.querySelector('form'), ta = el.querySelector('textarea'), starters = el.querySelector('.starters');
    let chatId = null; let busy = false;
    const bubble = (role, html) => { const d = document.createElement('div'); d.className = `msg ${role}`; d.innerHTML = html; msgs.appendChild(d); return d; };
    const paint = (c) => { chatId = c?.id || null; msgs.innerHTML = ''; for (const m of c?.messages || []) bubble(m.role, m.role === 'user' ? esc(m.text) : md(m.text)); starters.hidden = !!(c?.messages?.length); };
    try { paint(await get(`/api/chat?bookId=${bookId || ''}&sessionId=${sessionId || ''}`)); } catch {}
    const send = async (text) => {
      if (!text.trim() || busy) return; busy = true; ta.value = ''; ta.style.height = '';
      starters.hidden = true;
      bubble('user', esc(text));
      const a = bubble('assistant', '<span class="spinner"></span>'); let acc = ''; let tools = 0;
      a.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      try {
        const page = Number(document.getElementById('pageIn')?.value) || null;
        await streamPost('/api/chat', { bookId, sessionId, message: text, page }, (ev) => {
          if (ev.type === 'delta') { acc += ev.text; a.innerHTML = md(acc) + '<span class="cursor"></span>'; }
          else if (ev.type === 'tool') { tools++; a.innerHTML = (acc ? md(acc) : '') + `<p class="cap sec"><span class="spinner"></span> Looking it up (${ev.name === 'WebSearch' ? 'search' : 'web'})…</p>`; }
          else if (ev.type === 'done') { paint(ev.chat); }
          else if (ev.type === 'error') { a.innerHTML = `<p style="color:var(--danger)">${esc(ev.message)}</p>`; }
        });
      } catch (e) { a.innerHTML = `<p style="color:var(--danger)">${esc(e.message)}</p>`; }
      busy = false; ta.focus();
    };
    form.onsubmit = (e) => { e.preventDefault(); send(ta.value); };
    ta.onkeydown = (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(ta.value); } };
    ta.oninput = () => { ta.style.height = 'auto'; ta.style.height = Math.min(160, ta.scrollHeight) + 'px'; };
    el.querySelectorAll('[data-starter]').forEach((b) => b.onclick = () => send(b.textContent));
    el.querySelector('[data-clear]').onclick = async () => { if (chatId) await del(`/api/chat/${chatId}`); paint(null); };
  });
}

// ---------- add a book she found herself ----------
// #add/<search words>/<status>/<shelf>: one door for every book that did not come from a report (the library, a
// friend, a shop). Find it, say where you are with it, answer a few questions chosen for that case.
const ADD_STATUS = [
  ['finished', 'I finished it', 'A rating, then a few questions on what worked'],
  ['dropped', 'I started it and stopped', 'Where, and what made you stop'],
  ['reading', 'I am reading it now', 'It goes to Reading now, on your home page'],
  ['want', 'I want to read it', 'Found it, not started yet'],
  ['not_for_me', 'I looked at it: not for me', 'One answer on why teaches the tool'],
];
const ADD_SHELF_STATUS = { 'Finished': 'finished', 'Did not finish': 'dropped', 'Reading now': 'reading', 'Up next': 'want', 'Someday': 'want', 'Maybe': 'want', 'Not for me': 'not_for_me' };
const ADD_WHEN = [['recent', 'In the last few weeks'], ['this_year', 'Earlier this year'], ['older', 'Years ago']];
const WANT_SHELF_Q = { id: 'shelf', type: 'single', text: 'Where should it wait?', help: 'You can move it any time from My books.', options: [{ id: 'Up next', label: 'Up next', hint: 'I mean to read it soon' }, { id: 'Someday', label: 'Someday', hint: 'A good idea, not for this moment' }, { id: 'Maybe', label: 'Maybe', hint: 'Curious, not sure yet' }] };
const byLine = (...parts) => parts.filter((x) => x != null && x !== '').join(' · ');

async function addPage(q = '', status = '', shelf = '') {
  const dec = (s) => { try { return decodeURIComponent(s || ''); } catch { return s || ''; } };
  q = dec(q); shelf = dec(shelf);
  if (!ADD_STATUS.some((s) => s[0] === status)) status = '';
  const gen = routeGen;
  const here = () => gen === routeGen;
  const bank = (await get('/api/questions')).outside || [];
  const shelvesList = await get('/api/shelves');
  let book = null, known = null;

  // ----- 1. find the book -----
  const searchScreen = (prefill = q) => {
    setBar(null); window.onkeydown = null;
    app.innerHTML = h`<section class="section" style="padding-top:8px"><div class="row between" style="align-items:flex-start"><div><div class="eyebrow">Add a book${shelf ? raw(h` · to ${shelf}`) : ''}</div><h1 style="margin-top:8px">A book you found yourself</h1></div><div class="spotwrap">${raw(STACK)}</div></div>
      <p class="sec" style="margin-top:12px;max-width:62ch">From the library, a friend, a shop. Read it, dropped it, in the middle of it, or only brought it home: say which, answer a few questions, and it counts in every pick from then on.</p>
      <form class="row" id="f" style="margin-top:16px"><input type="text" id="q" value="${prefill}" placeholder="Title and author" style="flex:1;min-width:220px" autocomplete="off"><button class="btn primary">Search</button></form>
      <div id="res" style="margin-top:16px"></div>
      <details id="byHand" style="margin-top:20px"><summary>It is not in the list: add it by hand</summary>
        <p class="cap sec" style="margin-top:8px">For a book no catalogue knows. Without reader reviews the tool has less to go on, but your answers about it count all the same.</p>
        <div class="row" style="margin-top:10px"><input type="text" id="mt" placeholder="Title" style="flex:2;min-width:200px"><input type="text" id="ma" placeholder="Author" style="flex:1;min-width:160px"><button class="btn" id="mgo">Add this book</button></div></details></section>`;
    const res = document.getElementById('res'), input = document.getElementById('q');
    const choose = async (payload, btn) => {
      res.querySelectorAll('button').forEach((x) => (x.disabled = true));
      const old = btn.textContent; btn.textContent = 'One moment…';
      try {
        const r = await post('/api/outside/book', payload);
        if (!here()) return;
        book = r.book; known = r.known;
        if (status) detail(status); else statusScreen();
      } catch (e) {
        if (!here()) return;
        btn.textContent = old; res.querySelectorAll('button').forEach((x) => (x.disabled = false));
        toast(/goodreads/i.test(e.message) ? 'Goodreads is not answering for this one. Try again in a minute, or add the book by hand below.' : e.message);
        if (/goodreads/i.test(e.message)) { const d = document.getElementById('byHand'); d.open = true; document.getElementById('mt').value ||= payload._title || ''; document.getElementById('ma').value ||= payload._author || ''; }
      }
    };
    let searching = 0;
    const search = async () => {
      const v = input.value.trim(); if (v.length < 2) return;
      const mine = ++searching;
      res.innerHTML = '<p class="cap sec"><span class="spinner"></span> Searching…</p>';
      let out; try { out = await get(`/api/outside/search?q=${encodeURIComponent(v)}`); } catch (e) { if (here() && mine === searching) res.innerHTML = h`<p style="color:var(--danger)">${e.message}</p>`; return; }
      if (!here() || mine !== searching) return;
      const hits = out.results || [];
      const trouble = ['blocked', 'paused', 'failed'].includes(out.goodreads);
      const note = trouble ? (hits.length ? 'Goodreads is not answering right now, so these come from your own books and from Open Library. A book taken from Open Library has no reader reviews; you can still tell me about it.' : 'Goodreads is not answering right now and nothing else matched. Try again in a minute, or add it by hand below.') : hits.length ? '' : 'Nothing found. Try the title alone or the original title, or add it by hand below.';
      res.innerHTML = h`${note ? raw(h`<p class="cap sec" style="margin-bottom:8px">${note}</p>`) : ''}${hits.map((r, i) => raw(h`<div class="runner">${coverImg(r.cover, r.title)}<div><div class="ttl">${r.title}</div><div class="by">${byLine(r.author, r.year)} ${rating(r.rating, r.ratingsCount)}</div>
        ${r.source === 'app' ? raw(h`<p class="cap sec" style="margin-top:4px">Already in your books${r.shelves?.length ? `, on ${r.shelves.join(', ')}` : ''}.</p>`) : r.source === 'openlibrary' ? raw('<p class="cap sec" style="margin-top:4px">From Open Library: no reader reviews.</p>') : ''}
        <p style="margin-top:8px"><button class="btn sm ${i === 0 ? 'primary' : ''}" data-i="${i}">This one</button></p></div></div>`))}`;
      if (!hits.length || trouble) document.getElementById('byHand').open = true;
      if (!document.getElementById('mt').value) document.getElementById('mt').value = hits.length ? '' : v;
      res.querySelectorAll('[data-i]').forEach((b) => b.onclick = () => {
        const r = hits[Number(b.dataset.i)];
        choose(r.source === 'app' ? { bookId: r.bookId } : r.source === 'goodreads' ? { goodreadsId: r.goodreadsId, _title: r.title, _author: r.author } : { manual: { title: r.title, author: r.author, year: r.year, pages: r.pages, cover: r.cover, olKey: r.olKey } }, b);
      });
    };
    document.getElementById('f').onsubmit = (e) => { e.preventDefault(); search(); };
    const mgo = document.getElementById('mgo');
    mgo.onclick = () => { const title = document.getElementById('mt').value.trim(); if (!title) return toast('A title is needed.'); choose({ manual: { title, author: document.getElementById('ma').value.trim() } }, mgo); };
    if (prefill) search(); else input.focus();
  };

  // What the tool already holds on this book, said once, so she is not asked what she has already told it.
  const knownLines = () => {
    const out = [];
    if (known.debrief) out.push(h`You told me about this one on ${when(known.debrief.created_at)} (${known.debrief.outcome === 'dropped' ? 'dropped' : 'finished'}${known.debrief.rating ? `, ${known.debrief.rating}/5` : ''}). Answering again replaces what I read.`);
    else if (known.shelves.length) out.push(h`It is on your shelf: <b>${known.shelves.map((s) => s.name).join(', ')}</b>.`);
    const tr = known.history.find((x) => x.source !== 'interview');
    if (!known.debrief && tr) out.push(h`${tr.source === 'trainer' ? 'From the taste trainer' : 'From your imported history'}: ${tr.my_rating ? `${tr.my_rating}/5` : tr.status === 'dnf' ? 'not finished' : 'read'}${tr.my_review ? raw(h` · <i>${tr.my_review.replace(/\s*\(Answered in the taste trainer\.\)/, '').replace(/[.\s]+$/, '').slice(0, 120)}</i>`) : ''}.`);
    if (known.rec) out.push(h`I suggested it in <a href="#results/${known.rec.session_id}" target="_blank" rel="noopener">a report</a> on ${when(known.rec.created_at)}; what you say here is recorded there too.`);
    if (known.verdict) out.push(h`When you asked whether to read it, I said: <b>${verdictLabel(known.verdict.verdict)}</b>${known.verdict.fit != null ? `, ${known.verdict.fit}% fit` : ''}.`);
    return out.length ? raw(h`<div class="prev" style="margin-top:16px;margin-bottom:0">${out.map((l, i) => raw(`${i ? '<br>' : ''}${l}`))}</div>`) : '';
  };
  const head = () => bookHead({ ...book, book_id: book.id });

  // ----- 2. where is she with it -----
  const statusScreen = () => {
    setBar(null);
    app.innerHTML = h`<div class="interview"><div class="q"><div class="meta"><span class="eyebrow">Add a book</span></div>
      ${head()}${knownLines()}
      <div class="text" style="margin-top:24px">Where are you with it?</div>
      <div class="opts">${ADD_STATUS.map(([id, label, hint], k) => raw(h`<button class="opt" data-id="${id}"><span class="kbd">${k + 1}</span><span><span class="l">${label}</span><span class="h">${hint}</span></span><span class="ck">✓</span></button>`))}</div>
      <div class="qactions"><button class="btn ghost" id="other">A different book</button><span class="hint">Press a number.</span></div></div></div>`;
    wireRemind();
    app.querySelectorAll('.opt').forEach((b) => b.onclick = () => detail(b.dataset.id));
    document.getElementById('other').onclick = () => searchScreen(q);
    window.onkeydown = (e) => { if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return; if (/^[1-5]$/.test(e.key)) { e.preventDefault(); detail(ADD_STATUS[Number(e.key) - 1][0]); } };
  };

  // Save where she is with it. A rating or notes already on Finished / Did not finish are only deleted on purpose.
  const save = async (st, body) => {
    const target = st === 'want' ? body.shelf || 'Up next' : { finished: 'Finished', dropped: 'Did not finish', reading: 'Reading now', not_for_me: 'Not for me' }[st];
    const held = known.held && known.held !== target ? { name: known.held } : null;
    if (held && !(await confirmBox(`Move it off ${held.name}?`, { body: 'Your rating and what you wrote about it on that shelf will be deleted.' }))) return null;
    const r = await post('/api/outside', { bookId: book.id, status: st, ...body, confirm: !!held });
    known = r.known;
    return r;
  };
  const back = () => (status ? searchScreen(q) : statusScreen());

  // ----- 3. the detail each answer needs -----
  const detail = (st) => {
    window.onkeydown = null;
    if (st === 'want') return wantFlow();
    if (st === 'not_for_me') return notForMeFlow();
    const read = st === 'finished' || st === 'dropped';
    // Told before as read years ago: that stays picked, so telling it again does not date it today.
    const mine = known.history.find((x) => x.source === 'interview');
    const yr = String(new Date().getFullYear()), dr = mine?.date_read || '';
    const preWhen = !mine ? 'recent' : !dr || dr.slice(0, 4) < yr ? 'older' : dr.length === 4 || Date.now() - Date.parse(dr) > 60 * 864e5 ? 'this_year' : 'recent';
    app.innerHTML = h`<div class="interview"><div class="q"><div class="meta"><span class="eyebrow">Add a book · ${{ finished: 'finished', dropped: 'stopped', reading: 'reading now' }[st]}</span></div>
      ${head()}${status ? knownLines() : ''}
      <div style="margin-top:24px">
      ${st === 'finished' ? raw(h`<label class="lbl">Your rating</label><div class="rating-input" role="radiogroup" aria-label="Your rating" data-r="${known.rating || 0}">${[1, 2, 3, 4, 5].map((n) => raw(h`<span class="${n <= (known.rating || 0) ? 'on' : ''}" data-n="${n}" role="radio" tabindex="0" aria-label="${n} of 5 stars">★</span>`))}</div>${known.rating ? raw(h`<p class="cap sec" style="margin-top:6px">${known.rating}/5 is what I had. Change it if it is no longer true.</p>`) : ''}`) : raw(h`<label class="lbl" for="page">${st === 'dropped' ? 'Around which page did you stop? Optional.' : 'Which page are you on? Optional.'}</label><input type="number" id="page" min="1" style="width:130px" placeholder="${book.pages ? 'of ' + book.pages : ''}">`)}
      ${read ? raw(h`<label class="lbl" style="margin-top:20px">When did you read it?</label><div class="row" id="when" style="gap:8px">${ADD_WHEN.map(([id, label]) => raw(h`<button class="chip" type="button" data-when="${id}" aria-pressed="${String(id === preWhen)}">${label}</button>`))}</div>`) : ''}
      </div>
      <div class="qactions"><button class="btn primary" id="go">${read ? 'Continue' : 'Add it'} <span class="kbd" style="background:transparent;color:inherit;border-color:currentColor;opacity:.7">↵</span></button><button class="btn ghost" id="back">Back</button><span class="hint">${st === 'finished' ? 'A few quick questions follow. Fewer for a book read long ago.' : st === 'dropped' ? 'Four quick questions follow.' : 'Tell me how it goes from the home page.'}</span></div></div></div>`;
    wireRemind();
    let whenV = preWhen;
    const goBtn = document.getElementById('go');
    app.querySelectorAll('[data-when]').forEach((c) => c.onclick = () => { whenV = c.dataset.when; app.querySelectorAll('[data-when]').forEach((x) => x.setAttribute('aria-pressed', String(x === c))); goBtn.focus({ preventScroll: true }); });
    // Once a star is chosen the focus moves to Continue, so Enter carries on instead of choosing the same star again.
    const ri = app.querySelector('.rating-input'); if (ri) ri.querySelectorAll('span').forEach((sp) => sp.onclick = () => { ri.dataset.r = sp.dataset.n; ri.querySelectorAll('span').forEach((x) => x.classList.toggle('on', Number(x.dataset.n) <= Number(sp.dataset.n))); goBtn.focus({ preventScroll: true }); });
    const run = act(goBtn, async () => {
      const rating = Number(ri?.dataset.r) || null, page = Number(document.getElementById('page')?.value) || null;
      if (st === 'finished' && !rating && !(await confirmBox('Continue without a rating?', { body: 'The stars decide which questions come next. Without them you get the neutral set.', ok: 'Continue', cancel: 'Add a rating' }))) return;
      const r = await save(st, { rating, page, when: whenV });
      if (!r || !here()) return;
      window.onkeydown = null;
      if (!read) return doneScreen(st, r.shelf, null);
      runDebrief({ bookId: book.id, recId: known.rec?.id || null, outcome: st, rating, page, reason: null, outside: true, when: whenV }, (saved) => here() && doneScreen(st, r.shelf, saved?.id || null), () => here() && doneScreen(st, r.shelf, null));
    });
    goBtn.onclick = run;
    document.getElementById('back').onclick = back;
    window.onkeydown = (e) => { if (e.key === 'Enter' && e.target.tagName !== 'BUTTON' && !document.querySelector('dialog[open]')) { e.preventDefault(); run(); } };
    const pg = document.getElementById('page'); if (pg) pg.focus();
  };

  const smallHead = () => ({ cover: book.cover, title: book.title, author: book.author });
  const wantFlow = () => {
    const drewQ = bank.find((x) => x.id === 'drew');
    askClosed(drewQ, { index: 0, total: shelf ? 1 : 2, eyebrow: 'Add a book · want to read', head: smallHead() }, (a) => {
      const place = async (where) => {
        try { const r = await save('want', { shelf: where, drew: a.skipped ? [] : a.answer || [], words: a.text }); if (!r) return back(); if (here()) doneScreen('want', r.shelf, null); }
        catch (e) { toast(e.message); back(); }
      };
      if (shelf && WANT_SHELF_Q.options.some((o) => o.id === shelf)) return place(shelf);
      askClosed(WANT_SHELF_Q, { index: 1, total: 2, eyebrow: 'Add a book · want to read', head: smallHead(), noOther: true }, (s) => place(s.skipped || !s.answer ? 'Up next' : s.answer));
    });
  };
  const notForMeFlow = () => {
    askClosed(bank.find((x) => x.id === 'put_off'), { index: 0, total: 1, eyebrow: 'Add a book · not for me', head: smallHead() }, async (a) => {
      try { const r = await save('not_for_me', { putOff: a.skipped ? [] : a.answer || [], words: a.text }); if (!r) return back(); if (here()) doneScreen('not_for_me', r.shelf, null); }
      catch (e) { toast(e.message); back(); }
    });
  };

  // ----- 4. where it went, and what the tool takes from it -----
  const doneScreen = (st, shelfName, debriefId) => {
    setBar(null); window.onkeydown = null;
    const shelfRow = shelvesList.find((s) => s.name === shelfName);
    const said = {
      finished: 'It will not be suggested to you again, and what you said about it weighs in every pick from now on.',
      dropped: 'It will not be suggested again, and what made you stop is held against books that share it.',
      reading: 'It is on your home page now, with a place to say how it is going and a debrief when you finish or stop.',
      want: 'What drew you to it is kept with it. When you cannot decide what to read, "Which of these fits me right now?" on that shelf weighs it against the others.',
      not_for_me: 'I will not suggest it, and what put you off counts against books like it.',
    }[st];
    app.innerHTML = h`<div class="interview"><div class="q"><div class="meta"><span class="eyebrow">Added</span></div>
      ${head()}
      <div class="text" style="margin-top:24px">${book.title} is on ${shelfName}.</div>
      <p class="help">${said}${(st === 'finished' || st === 'dropped') && !debriefId ? ' You skipped the questions; "Tell me about it" on its page asks them whenever you like.' : ''}</p>
      ${debriefId ? raw(h`<div class="remind" id="ins" style="margin-top:0"><p class="cap sec" style="margin:0"><span class="spinner"></span> &nbsp;Working out what this book changes in my picture of you. About twenty seconds; you do not have to wait.</p></div>`) : ''}
      ${st === 'want' ? raw(h`<div id="vd" class="cap sec"></div>`) : ''}
      <div class="qactions">${st === 'want' ? raw(h`<button class="btn primary" id="judge">Should I read it?</button>`) : ''}<button class="btn ${st === 'want' ? '' : 'primary'}" id="another">Add another book</button><a class="btn" href="#book/${book.id}">Open its page</a>${shelfRow ? raw(h`<a class="btn ghost" href="#shelves/${shelfRow.id}">See ${shelfName}</a>`) : ''}</div></div></div>`;
    wireRemind();
    document.getElementById('another').onclick = () => { if (location.hash === '#add') { q = ''; status = ''; shelf = ''; book = null; known = null; searchScreen(''); } else location.hash = 'add'; };
    const jb = document.getElementById('judge');
    if (jb) jb.onclick = act(jb, async () => {
      const vd = document.getElementById('vd');
      try {
        if (book.has_reviews && !book.review_digest) { vd.innerHTML = '<span class="spinner"></span> Reading what readers wrote…'; await post(`/api/books/${book.id}/digest`); }
        if (!here()) return;
        vd.innerHTML = '<span class="spinner"></span> Judging it against your profile (the best model, about a minute)…';
        await post(`/api/books/${book.id}/verdict`);
        if (here()) location.hash = `book/${book.id}`;
      } catch (e) { if (here()) vd.textContent = e.message; }
    });
    if (debriefId) showInsight(document.getElementById('ins'), debriefId, here);
  };

  if (shelf && !status) status = ADD_SHELF_STATUS[shelf] || '';
  searchScreen(q);
}

// What the tool took from a book she told it about, with her answer to it. Used on the closing screen and the book page.
function insightBody(ins, debriefId) {
  return h`<div class="eyebrow">What I take from this${ins.weight === 'slight' ? ' · lightly' : ''}</div><p class="hl" style="margin-top:8px">${ins.takeaway}</p>
    <dl class="facts" style="margin-top:10px">${ins.fits ? raw(h`<dt>Fits what I knew</dt><dd>${ins.fits}</dd>`) : ''}${ins.surprise ? raw(h`<dt>New to me</dt><dd>${ins.surprise}</dd>`) : ''}${ins.next_time ? raw(h`<dt>From now on</dt><dd>${ins.next_time}</dd>`) : ''}</dl>
    <div class="row" style="margin-top:12px;gap:8px" data-insrow="${debriefId}">${ins.confirmed === true ? raw('<span class="cap sec">You said this is right. It now counts as evidence.</span>') : raw(h`<button class="btn sm" data-ins="1">That is right</button><button class="btn sm ghost" data-ins="0">Not quite</button><span class="cap sec">Until you say it is right, it is only my guess and changes nothing.</span>`)}</div>`;
}
function wireInsight(box, debriefId, onGone) {
  box.querySelectorAll('[data-ins]').forEach((b) => b.onclick = act(b, async () => {
    const ok = b.dataset.ins === '1';
    await post(`/api/debriefs/${debriefId}/insight/confirm`, { ok });
    if (!document.contains(box)) return;
    if (ok) { const row = box.querySelector('[data-insrow]'); if (row) row.innerHTML = '<span class="cap sec">Thank you. It now counts as evidence.</span>'; }
    else if (onGone) onGone(); else box.innerHTML = '<p class="cap sec" style="margin:0">Dropped. Your own answers stay; my reading of them is gone.</p>';
  }));
}
async function showInsight(box, debriefId, here = () => true) {
  let r = null;
  try { r = await post(`/api/debriefs/${debriefId}/insight`); } catch { r = null; }
  if (!here() || !document.contains(box)) return;
  if (!r?.insight?.takeaway) { box.innerHTML = '<p class="cap sec" style="margin:0">I could not put it into words just now. Your answers are saved and count all the same.</p>'; return; }
  box.innerHTML = insightBody(r.insight, debriefId);
  wireInsight(box, debriefId);
}

// ---------- "Should I read this?" ----------
const VERDICT_LABEL = { yes: 'Yes', probably: 'Probably', maybe: 'Maybe', probably_not: 'Probably not', no: 'No' };
const verdictLabel = (v) => VERDICT_LABEL[v] || '';
async function check(q = '') {
  q = decodeURIComponent(q);
  app.innerHTML = h`<section class="section" style="padding-top:8px"><div class="row between" style="align-items:flex-start"><div><div class="eyebrow">Should I read this?</div><h1 style="margin-top:8px">Check one book against your taste</h1></div><div class="spotwrap">${raw(COMPASS)}</div></div>
    <p class="sec" style="margin-top:12px;max-width:62ch">Type a title. The tool fetches its real reviews, reads them, and judges the book against everything it knows about you, including your latest mood check-in. About a minute.</p>
    <form class="row" id="f" style="margin-top:16px"><input type="text" id="q" value="${q}" placeholder="Title and author" style="flex:1;min-width:220px" autocomplete="off"><button class="btn primary">Search</button></form>
    <div id="res" style="margin-top:16px"></div></section>`;
  const res = document.getElementById('res'); const input = document.getElementById('q');
  const search = async () => {
    const v = input.value.trim(); if (!v) return;
    res.innerHTML = '<p class="cap sec"><span class="spinner"></span> Searching Goodreads…</p>';
    let hits = []; try { hits = await get(`/api/books/search?q=${encodeURIComponent(v)}`); } catch (e) { res.innerHTML = h`<p style="color:var(--danger)">${e.message}</p>`; return; }
    res.innerHTML = hits.length ? hits.map((r) => h`<div class="runner">${coverImg(r.cover, r.title)}<div><div class="ttl">${r.title}</div><div class="by">${r.author} · ${r.year || ''} ${rating(r.rating, r.ratingsCount)}</div><p style="margin-top:8px"><button class="btn sm primary" data-gid="${r.goodreadsId}">Should I read this?</button></p></div></div>`).join('') + h`<p class="cap sec" style="margin-top:12px">Already read it, or reading it? <a href="#add/${encodeURIComponent(v)}">Add it to your books instead →</a></p>` : h`<p class="cap sec">Nothing found. Try the title alone, or the original title.</p>`;
    res.querySelectorAll('[data-gid]').forEach((b) => b.onclick = async () => {
      res.querySelectorAll('button').forEach((x) => (x.disabled = true));
      const status = document.createElement('div'); status.className = 'checking'; status.innerHTML = '<span class="spinner"></span> Fetching the real reviews…'; b.closest('.runner').appendChild(status);
      try {
        const bk = await post('/api/books/import', { goodreadsId: b.dataset.gid });
        if (!bk.review_digest && bk.reviews?.length) { status.innerHTML = '<span class="spinner"></span> Reading what readers wrote…'; await post(`/api/books/${bk.id}/digest`); }
        status.innerHTML = '<span class="spinner"></span> Judging it against your profile (the best model, about a minute)…';
        await post(`/api/books/${bk.id}/verdict`);
        location.hash = `book/${bk.id}`;
      } catch (e) { status.innerHTML = `<span style="color:var(--danger)">${esc(e.message)}</span>`; res.querySelectorAll('button').forEach((x) => (x.disabled = false)); }
    });
  };
  document.getElementById('f').onsubmit = (e) => { e.preventDefault(); search(); };
  if (q) search(); else input.focus();
}
function authorList(a) {
  return raw(h`<p class="prose" style="margin-top:8px">${a.note}</p><div class="authorlist">${(a.books || []).map((x) => raw(h`<div class="arow"><div><b>${x.title}</b> <span class="cap sec">${x.year || ''} · ${x.kind}</span><div style="font-size:16px;margin-top:2px">${x.why_for_you}</div>${x.caution ? raw(h`<div class="cap sec">Caution: ${x.caution}</div>`) : ''}</div><div class="fitnum"><span class="tabular">${x.fit}</span>%<a class="btn sm" href="#check/${encodeURIComponent(x.title)}">Check</a></div></div>`))}</div><p class="cap sec" style="margin-top:6px">Ranked ${when(a.at)}.</p>`);
}
// Romance, series and the rating at a glance: the questions readers ask first (from the review digest).
const HEAT = { 'closed door': 'closed door', mild: 'mildly spicy', steamy: 'steamy', explicit: 'explicit' };
function glance(d, b = {}) {
  if (!d?.romance) return '';
  const ro = d.romance;
  const romance = ro.role === 'none' ? 'None to speak of' : [
    { hint: 'A hint', subplot: 'A subplot', central: 'At the centre' }[ro.role] || ro.role,
    ro.pairing, ro.tropes?.length ? ro.tropes.join(', ') : '', HEAT[ro.heat] || '',
  ].filter(Boolean).join(' · ');
  return raw(h`<dt>Romance</dt><dd>${romance}${ro.verdict ? raw(h`<div class="cap sec" style="margin-top:2px">${ro.verdict}</div>`) : ''}</dd>
    ${d.series ? raw(h`<dt>Series</dt><dd>${d.series}</dd>`) : ''}
    ${d.rating_explained ? raw(h`<dt>The rating</dt><dd>${b.rating ? `${Number(b.rating).toFixed(2)}: ` : ''}${d.rating_explained}</dd>`) : ''}`);
}
// The slate's second opinion: the same verdict the book page shows under "Should you read it?".
function checkLine(c) {
  if (!c) return '';
  return raw(h`<p class="cap sec" style="margin-top:8px">Second look, "Should I read this?": <b style="color:var(--ink)">${verdictLabel(c.verdict)}</b>, ${c.fit}% fit for today${c.fit_general != null ? `, ${c.fit_general}% in general` : ''}.</p>`);
}
function verdictBlock(v, when_) {
  const tone = ['yes', 'probably'].includes(v.verdict) ? 'good' : v.verdict === 'maybe' ? 'mid' : 'bad';
  return raw(h`<div class="verdict ${tone}">
    <div class="vhead"><span class="vword">${verdictLabel(v.verdict)}</span><span class="vfit"><span class="tabular">${v.fit}</span>% fit${v.fit_general != null ? raw(h` for today · <span class="tabular">${v.fit_general}</span>% in general`) : ''}</span>${when_ ? raw(h`<span class="cap sec">judged ${when(when_)}</span>`) : ''}</div>
    <div class="hl" style="margin-top:6px">${v.headline}</div>
    ${strip(v.glance, null)}
    <p class="prose" style="margin-top:10px">${v.why}</p>
    <dl class="facts">
      ${v.must_haves_missing?.length ? raw(h`<dt>Misses your must-have</dt><dd>${v.must_haves_missing.join('; ')}</dd>`) : ''}
      <dt>You will love</dt><dd>${v.you_will_love}</dd>
      <dt>Will bother you</dt><dd>${v.will_bother_you}</dd>
      <dt>Biggest risk</dt><dd>${v.biggest_risk}</dd>
      <dt>Best moment</dt><dd>${v.best_moment}</dd>
      <dt>Not now if</dt><dd>${v.not_now_if}</dd>
      <dt>The opening</dt><dd>${v.first_pages}</dd>
      ${v.audio_note ? raw(h`<dt>As audio</dt><dd>${v.audio_note}</dd>`) : ''}
      ${v.alternatives?.length ? raw(h`<dt>Instead, maybe</dt><dd>${v.alternatives.map((a) => raw(h`<div><b>${a.title}</b> (${a.author}): ${a.why}</div>`))}<div class="cap sec" style="margin-top:4px">Unverified suggestions; check them with the search above.</div></dd>`) : ''}
    </dl>
  </div>`);
}
const labelFeedback = (f) => ({ saved: 'Saved', maybe: 'On my radar', not_now: 'Not now', not_for_me: 'Not for me', already_read: 'Already read', started: 'Reading now', finished: 'Finished', dropped: 'Dropped', later: 'Up next' }[f] || f);
const DEBRIEF_WORDS = {
  worked: { characters: 'the people', voice: 'the voice and sentences', pull: 'the pull', atmosphere: 'the atmosphere', ideas: 'the ideas', feeling: 'the feeling', structure: 'the shape', nothing: 'nothing much' },
  bothered: { slow_start: 'slow start', too_long: 'dragged or too long', prose: 'the prose', characters: 'the people', too_dark: 'too dark or heavy', too_light: 'too light or silly', predictable: 'predictable', confusing: 'confusing', ending: 'the ending', content: 'content I did not want', wrong_moment: 'wrong moment', nothing: 'nothing really' },
  fit_mood: { exactly: 'exactly', partly: 'partly', other_job: 'it did something else', wrong_moment: 'wrong moment', wrong_book: 'wrong book' },
  warning: { exactly: 'yes, exactly that', partly: 'partly', elsewhere: 'no, the problem was elsewhere', no_problem: 'no problem at all' },
  more_like: { author: 'more by this author', feeling: 'more of this feeling', different: 'something different now', never: 'never again' },
  read_as: { treat: 'a treat', comfort: 'comfort', serious: 'a serious read', thrill: 'a thrill', learning: 'to learn something', duty: 'out of duty' },
  blame: { this_book: 'this book', this_kind: 'this kind of book', this_author: 'this author', moment: 'the moment' },
  read_when: { recent: 'recently', this_year: 'earlier this year', older: 'years ago' },
};
const debriefWords = (k, v) => (Array.isArray(v) ? v : v ? [v] : []).map((x) => DEBRIEF_WORDS[k]?.[x] || String(x).replace(/_/g, ' ')).join(', ');
function debriefSummary(d) {
  const a = d.answers || {};
  return raw(h`<p class="cap sec" style="margin-top:4px">${d.outcome === 'dropped' ? `Dropped${d.page ? ' around page ' + d.page : ''}` : 'Finished'}${d.rating ? raw(h` · <span style="color:var(--amber)">${'★'.repeat(d.rating)}</span>`) : ''} · ${a.origin === 'outside' ? `your own find, read ${debriefWords('read_when', a.read_when || 'recent')} · told ` : ''}${when(d.created_at)}</p>
    <dl class="facts">
      ${a.worked?.length ? raw(h`<dt>What did the work</dt><dd>${debriefWords('worked', a.worked)}${a.worked_text ? raw(h` · <i>${a.worked_text}</i>`) : ''}</dd>`) : ''}
      ${a.bothered?.length ? raw(h`<dt>What bothered</dt><dd>${debriefWords('bothered', a.bothered)}${a.bothered_text ? raw(h` · <i>${a.bothered_text}</i>`) : ''}</dd>`) : ''}
      ${a.fit_mood ? raw(h`<dt>Did the job</dt><dd>${debriefWords('fit_mood', a.fit_mood)}</dd>`) : ''}
      ${a.warning ? raw(h`<dt>The warning was</dt><dd>${debriefWords('warning', a.warning)}</dd>`) : ''}
      ${a.more_like ? raw(h`<dt>Next</dt><dd>${debriefWords('more_like', a.more_like)}</dd>`) : ''}
      ${a.read_as?.length ? raw(h`<dt>Read as</dt><dd>${debriefWords('read_as', a.read_as)}</dd>`) : ''}
      ${a.blame ? raw(h`<dt>The fault lay with</dt><dd>${debriefWords('blame', a.blame)}</dd>`) : ''}
      ${a.followup?.question ? raw(h`<dt>${a.followup.question}</dt><dd>${(a.followup.labels || []).join(', ')}${a.followup.text ? raw(h` · <i>${a.followup.text}</i>`) : ''}</dd>`) : ''}
      ${d.text ? raw(h`<dt>In your words</dt><dd><i>${d.text}</i></dd>`) : ''}
    </dl>`);
}
function shelfMenu(r, shelves) {
  return raw(h`${['Up next', 'Someday', 'Maybe'].map((n) => raw(h`<button class="btn sm" data-shelf="${n}" data-rec="${r.id}">${n}</button>`))}
    <button class="btn sm" data-shelf="Reading now" data-rec="${r.id}">Reading now</button>
    <button class="btn sm ghost" data-shelf="Not for me" data-rec="${r.id}" data-ask="Why not? One line teaches the tool.">Not for me</button>
    <button class="btn sm ghost" data-shelf="Finished" data-rec="${r.id}" data-ask="Already read it. What did you think?">Already read</button>
    <select class="btn sm" data-custom="${r.id}" style="width:auto"><option value="">More shelves…</option>${shelves.filter((s) => s.kind === 'custom').map((s) => raw(h`<option value="${s.name}">${s.name}</option>`))}<option value="__new">+ New shelf</option></select>`);
}
function wireShelfButtons(recs = []) {
  app.onBfNudge = null;
  app.querySelectorAll('[data-shelf]').forEach((b) => b.onclick = async () => {
    const shelf = b.dataset.shelf; let note = null;
    if (b.dataset.ask) { note = await askLine(b.dataset.ask, b.dataset.prefill || ''); if (note === null) return; }
    const fb = shelf === 'Not for me' ? 'not_for_me' : shelf === 'Finished' ? 'already_read' : shelf === 'Reading now' ? 'started' : shelf === 'Maybe' ? 'maybe' : 'saved';
    await post(`/api/recommendations/${b.dataset.rec}/feedback`, { feedback: fb, note, shelf });
    const rowEl = app.querySelector(`[data-row="${b.dataset.rec}"]`);
    const mine = recs.find((x) => x.id === Number(b.dataset.rec)); if (mine) Object.assign(mine, { feedback: fb, feedback_note: note, shelf });
    if (rowEl && mine && RECORDED.includes(fb)) { const keepEl = rowEl.querySelector('[data-keep]'); if (keepEl) keepEl.outerHTML = h`<span class="actgrp"><span class="actlbl">Outcome</span><span class="outcome">${labelFeedback(fb)}</span><a class="cap" href="#past">change</a></span>`; }
    rowEl?.querySelectorAll('.tog[data-place]').forEach((x) => x.setAttribute('aria-pressed', String((shelf === 'Up next' && x.dataset.place === 'up_next') || (shelf === 'Maybe' && x.dataset.place === 'maybe'))));
    const el = app.querySelector(`[data-saved="${b.dataset.rec}"]`); if (el) el.textContent = rowEl?.querySelector('.tog') ? (mine ? rowNote(mine) : '') : `✓ ${shelf}`;
    toast(`Saved to ${shelf}`);
  });
  const mark = (rec, text) => { const el = app.querySelector(`[data-saved="${rec}"]`); if (el) el.textContent = text; };
  const renumber = () => [...app.querySelectorAll('.rowpick:not(.removed) .rn')].forEach((x, i) => { x.textContent = i + 1; });
  renumber();
  // Two separate answers per book. "Keep" says where the book goes; "Your take" says what you think of the suggestion.
  // Neither does the other's job, and pressing a lit answer again takes it back.
  const paint = (row) => {
    const el = app.querySelector(`[data-row="${row.id}"]`); if (!el) return;
    const place = placeOf(row);
    el.querySelectorAll('.tog[data-place]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.place === place)));
    el.querySelectorAll('.tog[data-react]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.react === row.reaction)));
    const gone = row.feedback_note === REMOVED;
    el.classList.toggle('removed', gone); el.classList.toggle('faded', row.reaction === 'hate');
    const g = el.querySelector('.rowgone'); if (g) g.hidden = !gone;
    mark(row.id, rowNote(row)); renumber();
  };
  // The page's own copy of each row is kept in step, because "Same answers, a fresh search" reads it later.
  const sync = (row) => { const r = recs.find((x) => x.id === row.id); if (r) Object.assign(r, { feedback: row.feedback, feedback_note: row.feedback_note, reaction: row.reaction, shelf: row.shelf }); };
  const before = new Map(); // where a book was kept before it was removed, so "Put it back" restores that
  app.querySelectorAll('[data-back]').forEach((b) => b.onclick = async () => {
    const row = await post(`/api/recommendations/${b.dataset.back}/place`, { place: before.get(b.dataset.back) || null }); sync(row); paint(row); toast('Back on the list');
  });
  app.querySelectorAll('.tog[data-place]').forEach((b) => b.onclick = async () => {
    const want = b.getAttribute('aria-pressed') === 'true' ? null : b.dataset.place || null;
    if (want === 'removed') before.set(b.dataset.rec, b.closest('.rowpick')?.querySelector('.tog[data-place][aria-pressed="true"]')?.dataset.place || null);
    const row = await post(`/api/recommendations/${b.dataset.rec}/place`, { place: want }); sync(row); paint(row);
    const kept = app.querySelector(`[data-row="${row.id}"] .tog[data-react="hate"][aria-pressed="true"]`);
    toast(want === 'up_next' ? 'On your Up next shelf' : want === 'maybe' ? 'On your Maybe shelf' : want === 'removed' ? 'Off this list' : b.dataset.place === 'up_next' ? 'Taken off Up next' : b.dataset.place === 'maybe' ? 'Taken off Maybe' : 'Back on the list');
    if (want && want !== 'removed' && kept) toast('Saved, though you marked it a bad suggestion. Both are kept as you set them.');
  });
  app.querySelectorAll('.tog[data-react]').forEach((b) => b.onclick = async () => {
    const on = b.getAttribute('aria-pressed') === 'true'; const kind = b.dataset.react; let note = null;
    if (!on && kind === 'hate') { note = await askLine('What is wrong with this suggestion? One line helps me steer away. You can leave it empty.'); if (note === null) return; }
    const row = await post(`/api/recommendations/${b.dataset.rec}/reaction`, { reaction: on ? null : kind, note }); sync(row); paint(row);
    const placed = !!placeOf(row) || RECORDED.includes(row.feedback);
    toast(on ? 'Taken back' : kind === 'love' ? (placed ? 'Noted: a great suggestion. More like this in future.' : 'Noted: a great suggestion. To keep the book, press Up next or Maybe.') : (row.feedback_note === REMOVED ? 'Noted: a bad suggestion. I will steer away from books like this.' : 'Noted: a bad suggestion. It stays on the list until you press Remove.'));
  });
  if (!document.getElementById('nudgeSec')) app.querySelectorAll('[data-more] option[value="more"], [data-more] option[value="less"]').forEach((o) => o.remove());
  app.querySelectorAll('[data-more]').forEach((sel) => sel.onchange = async () => {
    const v = sel.value; sel.value = ''; if (!v) return;
    if (v === 'more' || v === 'less') return app.onBfNudge?.(`${v} like ${sel.dataset.title}`);
    const note = await askLine('Already read it. What did you think?'); if (note === null) return;
    await post(`/api/recommendations/${sel.dataset.more}/feedback`, { feedback: 'already_read', note, shelf: 'Finished' });
    sync({ id: Number(sel.dataset.more), feedback: 'already_read', feedback_note: note, shelf: 'Finished', reaction: recs.find((x) => x.id === Number(sel.dataset.more))?.reaction });
    const keepEl = app.querySelector(`[data-row="${sel.dataset.more}"] [data-keep]`);
    if (keepEl) keepEl.outerHTML = h`<span class="actgrp"><span class="actlbl">Outcome</span><span class="outcome">Already read</span><a class="cap" href="#past">change</a></span>`;
    sel.querySelector('option[value="read"]')?.remove(); toast('Saved to Finished');
  });
  app.querySelectorAll('[data-custom]').forEach((sel) => sel.onchange = async () => {
    let name = sel.value; if (!name) return;
    if (name === '__new') { name = await askLine('New shelf name (for example "Beach", "For when sad", "Gifts")'); if (!name) return (sel.value = ''); await post('/api/shelves', { name }); }
    await post(`/api/recommendations/${sel.dataset.custom}/feedback`, { feedback: 'saved', shelf: name });
    const el = app.querySelector(`[data-saved="${sel.dataset.custom}"]`); if (el) el.textContent = `✓ ${name}`;
    toast(`Saved to ${name}`); sel.value = '';
  });
}

// ---------- book detail ----------
// ---------- one way to move a book between shelves, shared by the Shelves page and the book page ----------
const STATE_SHELVES = ['Reading now', 'Up next', 'Someday', 'Maybe', 'Finished', 'Did not finish', 'Not for me'];
// The same list in the same order everywhere: every shelf the book is not on.
function moveSelect(list, onIds) {
  return raw(h`<select class="btn sm move" style="width:auto" aria-label="${onIds.length ? 'Move to another shelf' : 'Add to a shelf'}"><option value="">${onIds.length ? 'Move to…' : 'Add to a shelf…'}</option>${list.filter((s) => !onIds.includes(s.id)).map((s) => raw(h`<option value="${s.id}">${s.name}</option>`))}</select>`);
}
// from: the shelf rows the book leaves ({ name, item_id, has_verdict }). Returns false when the reader backed out.
async function moveBook({ bookId, target, from = [], note = null }) {
  const losing = from.find((f) => f.has_verdict && ['Finished', 'Did not finish'].includes(f.name));
  if (losing && !(await confirmBox(`Move it off ${losing.name}?`, { body: 'Your rating and what you wrote about it on that shelf will be deleted.' }))) return false;
  if (['Not for me', 'Did not finish'].includes(target.name)) { const w = await askLine('Why? One line helps the tool learn.'); if (w === null) return false; if (w) note = w; }
  await post(`/api/shelves/${target.id}/items`, { bookId, note });
  // A book has one reading state, so the server swaps state shelves itself; any other origin is removed here.
  for (const f of from) if (!(STATE_SHELVES.includes(target.name) && STATE_SHELVES.includes(f.name))) await del(`/api/shelf-items/${f.item_id}`);
  toast(from.length ? `Moved to ${target.name}` : `Added to ${target.name}`);
  return true;
}
async function removeBook(from) {
  const losing = from.find((f) => f.has_verdict);
  if (losing && !(await confirmBox(`Remove it from ${losing.name}?`, { body: 'Your rating and what you wrote about it on that shelf will be deleted.' }))) return false;
  for (const f of from) await del(`/api/shelf-items/${f.item_id}`);
  toast(from.length > 1 ? 'Removed from your shelves' : `Removed from ${from[0].name}`);
  return true;
}

async function book(id) {
  const b = await get(`/api/books/${id}`);
  const shelves = await get('/api/shelves');
  const vd = await get(`/api/books/${id}/verdict`);
  const d = b.review_digest;
  const total = b.rating_dist ? b.rating_dist.reduce((a, c) => a + c, 0) : 0;
  app.innerHTML = h`<article class="pick section" style="padding-top:8px">
    <div>${coverImg(b.cover, b.title)}</div>
    <div>
      <h1 style="font-size:34px">${b.title}</h1>
      <div class="by" style="font-size:17px">${byLine(b.author, b.year, b.pages ? `${b.pages} pages` : '', b.language)}</div>
      <div class="row" style="margin-top:8px">${rating(b.rating, b.ratings_count)}${b.rating_dist ? raw(h`<span class="dist" title="Rating spread, 1 to 5 stars">${b.rating_dist.map((n) => raw(h`<span style="height:${Math.max(2, Math.round((n / Math.max(1, ...b.rating_dist)) * 28))}px" title="${Math.round((n / Math.max(1, total)) * 100)}%"></span>`))}</span>`) : ''}</div>
      <div class="row" style="gap:6px;margin-top:10px">${b.genres.slice(0, 6).map((g) => raw(h`<span class="chip">${g}</span>`))}</div>
      ${b.extra?.awards?.length ? raw(h`<p class="cap sec" style="margin-top:10px">${b.extra.awards.join(' · ')}</p>`) : ''}
      ${b.extra?.lubimyczytac ? raw(h`<p class="cap sec" style="margin-top:6px">Polish edition “${b.extra.lubimyczytac.polishTitle}”: ${b.extra.lubimyczytac.rating10}/10 from ${fmtN(b.extra.lubimyczytac.ratingsCount)} readers on lubimyczytac.pl</p>`) : ''}
      <p class="prose" style="margin-top:16px">${b.description}</p>
      ${b.goodreads_id ? raw(h`<p class="cap" style="margin-top:8px"><a href="${b.url}" target="_blank" rel="noopener">Open on Goodreads ↗</a></p>`) : raw(h`<p class="cap sec" style="margin-top:8px">You added this one by hand, so there are no reader reviews behind it. ${b.url ? raw(h`<a href="${b.url}" target="_blank" rel="noopener">Open Library ↗</a> · `) : ''}<button class="linkbtn" id="grLink">Find its Goodreads page</button></p><div id="grLinkOut"></div>`)}
      ${getLinks(b)}<p class="cap noprint" style="margin-top:6px"><button class="linkbtn" id="plCheck">${b.extra?.lubimyczytac ? 'Re-check the Polish edition' : 'Check for a Polish edition and audiobook'}</button></p>
      <div class="actions"><span class="onshelf cap">${b.shelves.length ? raw(h`On your shelf: <b>${b.shelves.map((x) => x.name).join(', ')}</b>`) : 'Not on a shelf yet'}</span>
        ${moveSelect(shelves, b.shelves.map((x) => x.id))}
        ${b.shelves.length ? raw(h`<button class="btn sm ghost" id="shelfRm">Remove</button>`) : ''}
        ${b.shelves.some((x) => ['Finished', 'Did not finish'].includes(x.name)) ? (b.debrief ? '' : raw(h`<button class="btn sm" id="debTell">Tell me about it</button>`)) : raw(h`<span class="actsep"></span><button class="btn sm" id="debFinished">Finished it</button><button class="btn sm ghost" id="debDropped">Dropped it</button>`)}</div>
      ${b.rec ? raw(h`<p class="cap sec" style="margin-top:8px">Suggested in <a href="#results/${b.rec.session_id}">a report</a>${RECORDED.includes(b.rec.feedback) ? `; outcome so far: ${labelFeedback(b.rec.feedback)}` : '; no outcome recorded yet'}.</p>`) : ''}
    </div></article>
  ${b.debrief ? raw(h`<section class="section"><div class="row between"><h2>What you said after reading</h2><button class="btn sm" id="debAgain">Debrief again</button></div>${debriefSummary(b.debrief)}${b.debrief.answers?.insight?.takeaway && b.debrief.answers.insight.confirmed !== false ? raw(h`<div class="remind" id="bookIns" data-debrief="${b.debrief.id}">${raw(insightBody(b.debrief.answers.insight, b.debrief.id))}</div>`) : ''}</section>`) : ''}
  <section class="section"><div class="row between"><h2>Reading it?</h2><div class="row"><label class="cap sec" for="pageIn">I am on page</label><input type="number" id="pageIn" min="0" value="${b.progress || ''}" style="width:110px" placeholder="${b.pages ? 'of ' + b.pages : ''}"><button class="btn sm" id="pageSave">Save</button></div></div>
    <p class="cap sec" style="margin-top:6px">With a page set, the conversation below keeps everything after it secret, and "is it worth continuing?" gets an honest answer from the later reviews and your own history of dropping books.</p>
    <div style="margin-top:16px"><label class="lbl">A line you underlined, or a note while reading</label><div class="row"><textarea id="noteText" rows="2" style="flex:1;min-width:240px" placeholder="Paste or type the sentence. What you underline says more about your taste than any rating."></textarea><input type="number" id="notePage" min="0" style="width:90px" placeholder="page"><button class="btn sm" id="noteSave">Keep it</button></div></div>
    ${b.notes?.length ? raw(h`<div class="notes">${b.notes.map((n) => raw(h`<div class="quote">“${n.text}”<span class="cap sec"> ${n.page ? `p. ${n.page} · ` : ''}${when(n.created_at)} · <a href="#" data-delnote="${n.id}">delete</a></span></div>`))}</div>`) : ''}
  </section>
  <section class="section"><div class="row between"><h2>Should you read it?</h2><button class="btn sm ${vd.verdict ? '' : 'primary'}" id="verdictBtn">${vd.verdict ? 'Judge again' : 'Should I read this?'}</button></div>
    ${vd.verdict ? verdictBlock(vd.verdict, vd.created_at) : raw(h`<p class="sec" style="margin-top:8px;max-width:62ch">The best-tier model reads the reviews and your whole profile, including your latest check-in, and gives an honest verdict with the biggest risk and the best moment to read it.</p>`)}
    <div id="verdictStatus" class="cap sec" style="margin-top:8px"></div></section>
  <section class="section"><h2>Ask about this book</h2><p class="cap sec" style="margin-top:4px">Pace, darkness, what happens in the first 50 pages, comparisons, editions, the audiobook. Spoilers only when you ask for them.</p>
    <div style="margin-top:12px">${chatPanel({ bookId: b.id, starters: b.progress ? ['Is it worth continuing from here?', 'What should I pay attention to next?', 'Does it change after this point?', 'Remind me who is who, no spoilers past my page', 'Permission to quit?'] : ['How slow is the opening, honestly?', 'How dark does it get?', 'Anything in it that would bother me?', 'What is it about, no spoilers?', 'Is there a Polish edition or a good audiobook?', 'What do I read after it?'] })}</div></section>
  <section class="section"><div class="row between"><h2>More by ${b.author || 'this author'}</h2><button class="btn sm ${b.extra?.author_next ? '' : 'primary'}" id="authorBtn">${b.extra?.author_next ? 'Rank again' : 'Which one next?'}</button></div>
    <div id="authorOut">${b.extra?.author_next ? authorList(b.extra.author_next) : raw(h`<p class="sec" style="margin-top:8px;max-width:62ch">Ranks the author's other books for you, from your profile and how this one went. Unverified titles; check any with the search page.</p>`)}</div></section>
  <section class="section"><h2>What real readers say</h2>
    ${d ? raw(h`<p style="margin-top:12px;font-size:20px" class="prose">${d.one_line}</p><dl class="facts">${glance(d, b)}<dt>Praise</dt><dd>${d.praise.map((p) => raw(h`${p}<br>`))}</dd><dt>Complaints</dt><dd>${d.complaints.map((p) => raw(h`${p}<br>`))}</dd><dt>Who loves it</dt><dd>${d.who_loves_it}</dd><dt>Who should skip</dt><dd>${d.who_should_skip}</dd><dt>First 100 pages</dt><dd>${d.first_100_pages}</dd><dt>Content notes</dt><dd>${d.content_notes.join(', ') || 'none noted'}</dd><dt>Appeal</dt><dd><span class="row" style="gap:6px">${[d.appeal.pace, ...d.appeal.tone, ...d.appeal.style, ...d.appeal.moods].filter(Boolean).slice(0, 10).map((t) => raw(h`<span class="chip">${t}</span>`))}</span></dd></dl>${d.quotes.map((q) => raw(h`<div class="quote">“${q}”</div>`))}`) : (b.reviews.length ? raw(h`<p class="sec" style="margin-top:8px">No digest yet.</p><p style="margin-top:12px"><button class="btn" id="digest">Read the reviews now</button></p>`) : raw(h`<p class="sec" style="margin-top:8px;max-width:62ch">No reader reviews on file for this book. A verdict or a conversation about it rests on what the model knows by itself, which for a little-known book may be nothing.</p>`))}
    <details ${b.reviews.length ? '' : 'hidden'}><summary>${b.reviews.length} real reviews, most liked first</summary>${b.reviews.slice(0, 15).map((r) => raw(h`<div class="review"><div class="m">${r.rating ? '★ ' + r.rating : ''} · ${r.likes} likes · ${r.createdAt || ''}${r.source === 'lubimyczytac' ? ' · lubimyczytac.pl' : ''}</div>${r.text.slice(0, 1200)}</div>`))}</details>
  </section>`;
  app.querySelector('.actions .move').onchange = async (e) => {
    const target = shelves.find((x) => String(x.id) === e.target.value); if (!target) return;
    // Leaving one shelf for another is a move. A book already on several shelves only swaps its reading state.
    const from = b.shelves.length === 1 ? b.shelves : b.shelves.filter((x) => STATE_SHELVES.includes(x.name) && STATE_SHELVES.includes(target.name));
    if (!(await moveBook({ bookId: b.id, target, from }).catch((err) => { toast(err.message); return false; }))) { e.target.value = ''; return; }
    book(id);
  };
  const srm = document.getElementById('shelfRm'); if (srm) srm.onclick = async () => { if (await removeBook(b.shelves)) book(id); };
  const onShelf = (n) => b.shelves.some((x) => x.name === n);
  const df = document.getElementById('debFinished'); if (df) df.onclick = () => goDebrief(b.id, b.rec?.id, 'finished');
  const dd = document.getElementById('debDropped'); if (dd) dd.onclick = () => goDebrief(b.id, b.rec?.id, 'dropped');
  const dt = document.getElementById('debTell'); if (dt) dt.onclick = () => goDebrief(b.id, b.rec?.id, onShelf('Finished') ? 'finished' : 'dropped');
  const da = document.getElementById('debAgain'); if (da) da.onclick = () => goDebrief(b.id, b.rec?.id, b.debrief.outcome);
  const bi = document.getElementById('bookIns'); if (bi) wireInsight(bi, bi.dataset.debrief, () => bi.remove());
  // A book added by hand can be joined to its Goodreads page later (for instance when Goodreads was not answering on the day).
  const gl = document.getElementById('grLink');
  if (gl) gl.onclick = act(gl, async () => {
    const out = document.getElementById('grLinkOut');
    out.innerHTML = '<p class="cap sec" style="margin-top:8px"><span class="spinner"></span> Searching Goodreads…</p>';
    let hits = []; try { hits = await get(`/api/books/search?q=${encodeURIComponent(`${b.title} ${b.author || ''}`.trim())}`); } catch (e) { out.innerHTML = h`<p class="cap" style="margin-top:8px;color:var(--danger)">${e.message}</p>`; return; }
    out.innerHTML = hits.length ? hits.map((r) => h`<div class="runner">${coverImg(r.cover, r.title)}<div><div class="ttl">${r.title}</div><div class="by">${byLine(r.author, r.year)} ${rating(r.rating, r.ratingsCount)}</div><p style="margin-top:8px"><button class="btn sm" data-gid="${r.goodreadsId}">This is it</button></p></div></div>`).join('') : '<p class="cap sec" style="margin-top:8px">Goodreads does not know it under this title.</p>';
    out.querySelectorAll('[data-gid]').forEach((x) => x.onclick = act(x, async () => {
      // Joining replaces this book's title and details with the Goodreads ones: a study guide or another author's book gets a second look.
      const hit = hits.find((r) => String(r.goodreadsId) === x.dataset.gid), last = (b.author || '').trim().split(/\s+/).pop().toLowerCase();
      if (hit && (last ? !(hit.author || '').toLowerCase().includes(last) : !hit.title.toLowerCase().startsWith(b.title.toLowerCase())) && !(await confirmBox('Join it to this page?', { body: `That page is "${hit.title}" by ${hit.author || 'an unknown author'}${b.author ? `, not by ${b.author}` : ''}. Joining replaces this book's title and details with it.`, ok: 'Join anyway' }))) return;
      x.textContent = 'Fetching…'; try { await post(`/api/books/${id}/goodreads`, { goodreadsId: x.dataset.gid }); } catch (e) { x.textContent = 'This is it'; throw e; } toast('Joined. The reviews are here now.'); book(id); }));
  });
  const dg = document.getElementById('digest'); if (dg) dg.onclick = act(dg, async () => { dg.textContent = 'Reading…'; try { await post(`/api/books/${id}/digest`); } catch (e) { dg.textContent = 'Read the reviews now'; throw e; } book(id); });
  document.getElementById('pageSave').onclick = async () => {
    const page = Number(document.getElementById('pageIn').value) || 0;
    let item = (await get(`/api/shelves`)).find((x) => x.name === 'Reading now');
    const items = await get(`/api/shelves/${item.id}/items`); let it = items.find((x) => x.book_id === b.id);
    if (!it) { await post(`/api/shelves/${item.id}/items`, { bookId: b.id }); it = (await get(`/api/shelves/${item.id}/items`)).find((x) => x.book_id === b.id); }
    await patch(`/api/shelf-items/${it.id}`, { page }); toast(page ? `Page ${page} saved` : 'Progress cleared'); book(id);
  };
  document.getElementById('noteSave').onclick = async () => { const text = document.getElementById('noteText').value.trim(); if (!text) return; await post('/api/notes', { bookId: b.id, text, page: Number(document.getElementById('notePage').value) || null }); toast('Kept'); book(id); };
  app.querySelectorAll('[data-delnote]').forEach((a) => a.onclick = async (e) => { e.preventDefault(); await del(`/api/notes/${a.dataset.delnote}`); book(id); });
  document.getElementById('plCheck').onclick = async (e) => { e.target.textContent = 'Checking lubimyczytac.pl…'; try { await post(`/api/books/${id}/polish`); } catch (err) { toast(err.message); } book(id); };
  document.getElementById('authorBtn').onclick = async (e) => { e.target.disabled = true; e.target.textContent = 'Thinking…'; try { const r = await post(`/api/books/${id}/author-next`, { force: !!b.extra?.author_next }); document.getElementById('authorOut').innerHTML = render(authorList(r)); } catch (err) { toast(err.message); } e.target.disabled = false; e.target.textContent = 'Rank again'; };
  const vb = document.getElementById('verdictBtn'); vb.onclick = async () => {
    vb.disabled = true; const st = document.getElementById('verdictStatus');
    try { if (!d && b.reviews?.length) { st.innerHTML = '<span class="spinner"></span> Reading the reviews first…'; await post(`/api/books/${id}/digest`); } st.innerHTML = '<span class="spinner"></span> Judging it against your profile, about a minute…'; await post(`/api/books/${id}/verdict`); book(id); }
    catch (e) { st.textContent = e.message; vb.disabled = false; }
  };
  wireChats();
}

// ---------- shelves ----------
const CHOOSABLE = ['Up next', 'Someday', 'Maybe'];
async function shelves(activeId) {
  const list = await get('/api/shelves');
  const active = list.find((s) => String(s.id) === String(activeId)) || list.find((s) => s.count > 0) || list[0];
  const items = active ? await get(`/api/shelves/${active.id}/items`) : [];
  const verdictShelf = ['Finished', 'Did not finish'].includes(active?.name);
  app.innerHTML = h`<section class="section" style="padding-top:8px">
    <div class="row between"><h1>Shelves</h1><div class="row"><button class="btn sm" id="newShelf">+ New shelf</button><button class="btn sm" id="addBook">+ Add a book</button></div></div>
    <div class="shelfnav">${list.map((s) => raw(h`<a class="btn sm ${s.id === active?.id ? 'on' : ''}" href="#shelves/${s.id}">${s.name} <span class="tabular sec">${s.count}</span></a>`))}</div>
    ${active ? raw(h`<p class="cap sec">${active.description || ''} ${active.kind === 'custom' ? raw(h`<button class="btn sm ghost" id="delShelf">Delete shelf</button>`) : ''}</p>`) : ''}
    ${CHOOSABLE.includes(active?.name) && items.length >= 2 ? raw(h`<p class="cap" style="margin-top:6px"><a href="#" id="chooseLink">Which of these fits me right now? →</a></p>
      <div id="choose" hidden class="choose"><label class="lbl" for="chooseNow">How are you right now? A few words, or leave it empty to use your latest check-in.</label>
        <div class="row" style="gap:8px;flex-wrap:nowrap"><input type="text" id="chooseNow" placeholder="tired, flat, want something that grips; long weekend ahead"><button class="btn primary" id="chooseGo">Choose</button></div>
        <div id="chooseOut"></div></div>`) : ''}
    <div id="search" hidden style="margin-top:16px"><input type="text" id="q" placeholder="Title and author, then Enter (searches Goodreads)"><div id="sres"></div></div>
    <div class="items" style="margin-top:16px">${items.length ? items.map((it) => raw(h`<div class="item" data-item="${it.id}">
        <a href="#book/${it.book_id}">${coverImg(it.cover, it.title)}</a>
        <div><div class="ttl"><a href="#book/${it.book_id}" style="color:inherit">${it.title}</a></div><div class="by">${byLine(it.author, it.year, it.pages ? `${it.pages} pages` : '', `added ${when(it.added_at)}`)}</div>
          <label class="lbl">Note: why it is here, or for which mood</label><input type="text" class="note" value="${it.note || ''}" placeholder="for a rainy weekend; recommended for the sit-with-it mood">
          ${verdictShelf ? raw(h`
            <label class="lbl">${active.name === 'Finished' ? 'Your rating' : 'How far did you get, and why did you stop?'}</label>
            ${active.name === 'Finished' ? raw(h`<div class="rating-input" role="radiogroup" aria-label="Your rating" data-r="${it.my_rating || 0}">${[1, 2, 3, 4, 5].map((n) => raw(h`<span class="${n <= (it.my_rating || 0) ? 'on' : ''}" data-n="${n}" role="radio" tabindex="0" aria-label="${n} of 5 stars">★</span>`))}</div>`) : ''}
            <textarea class="verdict" placeholder="${active.name === 'Finished' ? 'What worked, what did not, would you reread? This feeds your Reader DNA.' : 'For example: 80 pages; nothing happened and I disliked the narrator.'}">${it.my_verdict?.text || ''}</textarea>`) : ''}
          <div class="row" style="margin-top:12px"><button class="btn sm primary save">Save</button>
            ${verdictShelf ? raw(h`<button class="btn sm deb" data-book="${it.book_id}" data-outcome="${active.name === 'Finished' ? 'finished' : 'dropped'}">${it.my_verdict?.debrief_id ? 'Debrief again' : 'Tell me about it'}</button>`) : active.name === 'Reading now' ? raw(h`<button class="btn sm deb" data-book="${it.book_id}" data-outcome="finished">Finished it</button><button class="btn sm ghost deb" data-book="${it.book_id}" data-outcome="dropped">Dropped it</button>`) : ''}
            ${moveSelect(list, [active.id])}
            <button class="btn sm ghost rm">Remove</button></div>
        </div></div>`)) : raw(h`<div class="empty">${raw(STACK)}<div class="big">Nothing here yet</div><div>Save a recommendation from a results page, or use "+ Add a book" above for one you found yourself.</div><a class="btn primary" href="#home">Find a book</a></div>`)}</div>
  </section>`;
  document.getElementById('newShelf').onclick = async () => { const name = await askLine('Shelf name'); if (!name) return; const r = await post('/api/shelves', { name }); location.hash = `shelves/${r.id}`; };
  const ds = document.getElementById('delShelf'); if (ds) ds.onclick = async () => { if (await confirmBox(`Delete shelf "${active.name}"?`)) { await del(`/api/shelves/${active.id}`); go('shelves'); } };
  const cl = document.getElementById('chooseLink');
  if (cl) {
    const box = document.getElementById('choose'), out = document.getElementById('chooseOut'), goB = document.getElementById('chooseGo'), nowI = document.getElementById('chooseNow');
    cl.onclick = (e) => { e.preventDefault(); box.hidden = !box.hidden; if (!box.hidden) nowI.focus(); };
    const run = act(goB, async () => {
      out.innerHTML = h`<p class="cap sec" style="margin-top:12px"><span class="spinner"></span> Weighing your ${items.length} books against right now… about a minute.</p>`;
      let r; try { r = await post(`/api/shelves/${active.id}/choose`, { now: nowI.value }); } catch (e) { out.innerHTML = ''; throw e; }
      if (!document.contains(out)) return;
      out.innerHTML = h`${r.note ? raw(h`<p class="note" style="margin-top:14px">${r.note}</p>`) : ''}<ol class="chooselist">${r.order.map((o, i) => raw(h`<li><div class="row between" style="align-items:baseline"><a href="#book/${o.book_id}" class="ttl" style="color:inherit">${o.title}</a><span class="cap"><b>${verdictLabel(o.verdict)}</b> · <span class="tabular">${o.fit}</span>%</span></div>${o.earlier && o.earlier.verdict !== o.verdict ? raw(h`<p class="cap sec" style="margin-top:2px">Earlier verdict (${when(o.earlier.date)}): ${verdictLabel(o.earlier.verdict)}, ${o.earlier.fit}%. Today's answer explains the change.</p>`) : ''}<p style="margin-top:4px">${o.why}</p>${o.caution ? raw(h`<p class="cap sec" style="margin-top:2px">Careful: ${o.caution}</p>`) : ''}${i === 0 ? raw(h`<p style="margin-top:8px"><button class="btn sm primary" data-start="${o.book_id}">Start it: move to Reading now</button></p>`) : ''}</li>`))}</ol>`;
      const sb = out.querySelector('[data-start]');
      if (sb) sb.onclick = act(sb, async () => { const rn = list.find((s) => s.name === 'Reading now'); await post(`/api/shelves/${rn.id}/items`, { bookId: Number(sb.dataset.start) }); toast('Moved to Reading now. Enjoy it.'); shelves(active.id); });
    });
    goB.onclick = run;
    nowI.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); run(); } };
  }
  document.getElementById('addBook').onclick = () => {
    // A reading-state shelf says where she is with the book, so the questions that belong to it can follow.
    // A custom shelf or Gifts says nothing about her reading: there a book is simply placed.
    if (active && ADD_SHELF_STATUS[active.name]) { location.hash = `add//${ADD_SHELF_STATUS[active.name]}/${encodeURIComponent(active.name)}`; return; }
    const s = document.getElementById('search'); s.hidden = !s.hidden; document.getElementById('q').focus();
  };
  const q = document.getElementById('q');
  q.onkeydown = async (e) => {
    if (e.key !== 'Enter') return;
    if (!q.value.trim() || q.dataset.busy) return;
    const box = document.getElementById('sres'); box.innerHTML = '<p class="cap sec" style="margin-top:12px">Searching…</p>';
    let res; q.dataset.busy = '1';
    try { res = await get(`/api/books/search?q=${encodeURIComponent(q.value)}`); }
    catch (err) { box.innerHTML = h`<p class="cap" style="margin-top:12px;color:var(--danger)">Search failed: ${err.message}</p>`; return; }
    finally { delete q.dataset.busy; }
    box.innerHTML = res.map((r) => h`<div class="runner">${coverImg(r.cover, r.title)}<div><div class="ttl">${r.title}</div><div class="by">${r.author} · ${r.year || ''} ${rating(r.rating, r.ratingsCount)}</div><p style="margin-top:8px"><button class="btn sm" data-gid="${r.goodreadsId}">Add to ${active.name}</button></p></div></div>`).join('') || '<p class="cap sec" style="margin-top:12px">Nothing found.</p>';
    box.querySelectorAll('[data-gid]').forEach((b) => b.onclick = act(b, async () => { b.textContent = 'Fetching…'; try { const bk = await post('/api/books/import', { goodreadsId: b.dataset.gid }); await post(`/api/shelves/${active.id}/items`, { bookId: bk.id }); } catch (e) { b.textContent = `Add to ${active.name}`; throw e; } shelves(active.id); }));
  };
  app.querySelectorAll('.item').forEach((el) => {
    const id = el.dataset.item;
    const ri = el.querySelector('.rating-input');
    if (ri) ri.querySelectorAll('span').forEach((s) => s.onclick = () => { ri.dataset.r = s.dataset.n; ri.querySelectorAll('span').forEach((x) => x.classList.toggle('on', Number(x.dataset.n) <= Number(s.dataset.n))); });
    el.querySelector('.save').onclick = async () => {
      const v = el.querySelector('.verdict');
      await patch(`/api/shelf-items/${id}`, { note: el.querySelector('.note').value, my_rating: ri ? Number(ri.dataset.r) || null : null, my_verdict: v ? { text: v.value } : null });
      toast('Saved');
    };
    const it = items.find((x) => String(x.id) === id);
    const here = [{ name: active.name, item_id: it.id, has_verdict: it.my_rating != null || !!(it.my_verdict?.text || it.my_verdict?.debrief_id) }];
    el.querySelector('.rm').onclick = async () => { if (await removeBook(here)) shelves(active.id); };
    el.querySelectorAll('.deb').forEach((b) => b.onclick = () => goDebrief(b.dataset.book, 0, b.dataset.outcome));
    el.querySelector('.move').onchange = async (e) => {
      const target = list.find((s) => String(s.id) === e.target.value); if (!target) return;
      if (!(await moveBook({ bookId: it.book_id, target, from: here, note: it.note }).catch((err) => { toast(err.message); return false; }))) { e.target.value = ''; return; }
      shelves(active.id);
    };
  });
}

// ---------- profile ----------
async function profile() {
  const p = await get('/api/profile');
  const askable = (await get('/api/followups/count')).n;
  const dna = p.facts.find((f) => f.key === 'reader_dna');
  const answered = p.facts.filter((f) => f.source === 'answer' && f.key !== 'onboarding_completed');
  const inferred = p.facts.filter((f) => (f.source === 'inferred' || (f.source === 'manual' && f.note === 'Confirmed by the reader')) && !['reader_dna', 'questions_next_time'].includes(f.key));
  const rejected = p.facts.filter((f) => f.source === 'feedback' && !f.key.startsWith('after_'));
  const after = p.facts.filter((f) => f.key.startsWith('after_'));
  const qmap = Object.fromEntries(p.questions.map((q) => [q.id, q]));
  const [moods, st, ins, notes] = await Promise.all([get('/api/moods'), get('/api/state'), get('/api/insights'), get('/api/notes')]);
  const ar = st.autoReflect || {};
  const atGlance = [['doorway', 'Door in'], ['pace_baseline', 'Pace'], ['prose_baseline', 'Prose'], ['feel_vs_think', 'Reads'], ['length_series', 'Length']].map(([k, l]) => { const v = (answered.find((x) => x.key === k)?.value?.labels || []).join(', '); return v ? h`<span class="chip lamp">${l} <b>${v}</b></span>` : ''; }).join('');
  app.innerHTML = h`<section class="section" style="padding-top:8px">
    <div class="row between"><h1>Reader DNA</h1><div class="row"><a class="btn primary sm" href="#trainer">Taste trainer</a><button class="btn sm" id="reflect">Rebuild from all evidence</button><button class="btn sm" id="redo">Revisit taste questions</button></div></div>
    ${dna ? raw(h`<p class="dna" style="margin-top:20px">${dna.value}</p><p class="cap sec" style="margin-top:8px">Built ${when(dna.observed_at)}</p>`) : raw(h`<div class="empty" style="margin-top:20px">${raw(LAMP)}<div class="big">Not built yet</div><div>Answer the taste questions and import your history, then rebuild. The best-tier model reads everything: answers, history, shelves, verdicts, rejected recommendations.</div></div>`)}
    <p class="cap sec" style="margin-top:12px">${ar.on ? `Rebuilds itself once a week when there is new evidence${ar.next ? `; next check after ${when(ar.next)}` : ''}${ar.newEvidence ? ' · new evidence waiting' : ''}.` : 'Automatic weekly rebuild is off (Settings).'}</p>
    ${atGlance ? raw(`<div class="strip" style="margin-top:14px">${atGlance}</div>`) : ''}
    <p class="row" style="margin-top:16px"><a class="btn sm" href="#report">Reading report</a><a class="btn sm" href="#history">History and import</a></p>
  </section>
  <section class="section"><h2>Mood over time</h2><p class="cap sec" style="margin-top:4px">Every check-in, oldest to newest. Hover a point for the whole session.</p>${moodChart(moods)}</section>
  <section class="section"><h2>What you say versus what you do</h2><p class="cap sec" style="margin-top:4px">What you asked for in each mood, against what you actually finished. ${ins.sayVsDo.told} of ${ins.sayVsDo.n} picks have an outcome${askable ? raw(h`; <a href="#followups/all">tell me about ${askable === 1 ? 'one more' : `${askable} more`}</a>`) : ''}.</p>
    ${ins.sayVsDo.sentences.length ? raw(h`<div class="msum">${ins.sayVsDo.sentences.map((x) => raw(h`<p>${x}</p>`))}</div>`) : raw('<p class="sec" style="margin-top:12px">Patterns appear once a few picks have outcomes. The home page asks after each session.</p>')}
    ${Object.values(ins.sayVsDo.need).some((g) => g.finished || g.dropped) ? raw(h`<div class="tablewrap" style="margin-top:16px"><table><tr><th>You asked the book to</th><th class="num">Picks</th><th class="num">Finished</th><th class="num">Dropped</th><th>Finished books were</th><th>Dropped books were</th></tr>${Object.entries(ins.sayVsDo.need).map(([k, g]) => raw(h`<tr><td>${k}</td><td class="num">${g.picks}</td><td class="num">${g.finished}</td><td class="num">${g.dropped}</td><td class="sec">${g.finishedTags.join(', ')}</td><td class="sec">${g.droppedTags.join(', ')}</td></tr>`))}</table></div>`) : ''}
  </section>
  <section class="section"><h2>After reading</h2><p class="cap sec" style="margin-top:4px">What you said right after each book: the freshest evidence the tool has, read before anything else. ${ins.afterReading?.n ? `${ins.afterReading.n} ${ins.afterReading.n === 1 ? 'debrief' : 'debriefs'} so far.` : ''}</p>
    ${ins.afterReading?.sentences?.length ? raw(h`<div class="msum">${ins.afterReading.sentences.map((x) => raw(h`<p>${x}</p>`))}</div>`) : raw('<p class="sec" style="margin-top:12px">Patterns appear after two or three debriefs. Finish or drop a book, then say what happened: from the home page, a book page, the shelves or Past picks.</p>')}
    ${after.length ? raw(h`<div style="margin-top:12px">${after.slice(0, 12).map((f) => raw(h`<div class="fact">${afterLine(f.value?.line)}<div class="m">${when(f.observed_at)} · <a href="#" data-delfact="${f.id}">delete</a></div></div>`))}</div>`) : ''}
    <p class="cap" style="margin-top:12px"><a href="#past">All past picks, and what became of each book →</a></p></section>
  <section class="section"><h2>Appeal fingerprint</h2><p class="cap sec" style="margin-top:4px">From every book you have a verdict on and that has a review digest (${ins.fingerprint.books} books). Finish rate and your average rating per appeal factor. Enrich your history on the History page to feed it.</p>
    ${ins.fingerprint.rows.length ? raw(h`${ins.fingerprint.loved.length ? raw(h`<p style="margin-top:12px"><b>You rate highest:</b> ${ins.fingerprint.loved.slice(0, 5).map((r) => `${r.tag} (${r.avg_rating}/5, ${r.n})`).join(' · ')}</p>`) : ''}${ins.fingerprint.dropped.length ? raw(h`<p style="margin-top:6px"><b>You drop most:</b> ${ins.fingerprint.dropped.slice(0, 5).map((r) => `${r.tag} (${r.dnf} of ${r.n})`).join(' · ')}</p>`) : ''}
    <details><summary>All ${ins.fingerprint.rows.length} appeal factors</summary><div class="tablewrap" style="margin-top:12px"><table><tr><th>Appeal</th><th class="num">Books</th><th class="num">Finished</th><th class="num">Dropped</th><th class="num">Your avg</th><th>For example</th></tr>${ins.fingerprint.rows.slice(0, 25).map((r) => raw(h`<tr><td>${r.tag}</td><td class="num">${r.n}</td><td class="num">${r.finished}</td><td class="num">${r.dnf}</td><td class="num">${r.avg_rating ?? ''}</td><td class="sec">${r.titles.slice(0, 2).join(', ')}</td></tr>`))}</table></div></details>`) : raw('<p class="sec" style="margin-top:12px">Needs at least two books per factor. The <a href="#trainer">taste trainer</a> is the quickest way to feed it. Import and enrich your history, or rate what you finish.</p>')}
  </section>
  <section class="section"><h2>Lines you underlined</h2>${notes.length ? raw(h`<div class="notes" style="margin-top:8px">${notes.slice(0, 12).map((n) => raw(h`<div class="quote">“${n.text}”<span class="cap sec"> ${n.title ? `${n.title} · ` : ''}${n.page ? `p. ${n.page} · ` : ''}${when(n.created_at)}</span></div>`))}</div>`) : raw('<p class="sec" style="margin-top:8px">Nothing yet. Any book page takes a sentence you underlined. It feeds the Reader DNA.</p>')}</section>
  <section class="section"><details><summary style="font-size:19px">Your taste answers (${answered.length})</summary><p class="cap sec" style="margin-top:4px">Stable taste. Each keeps its date; earlier answers stay in history.</p><div style="margin-top:12px">${answered.map((f) => raw(h`<div class="fact"><div class="k">${qmap[f.key]?.text || f.key}</div><div>${(f.value?.labels || []).join(', ')}${f.value?.text ? raw(h`${f.value.labels?.length ? ' · ' : ''}<i>${f.value.text}</i>`) : ''}</div><div class="m">${when(f.observed_at)} · <a href="#" data-hist="${f.key}">history</a></div></div>`))}</div></details></section>
  <section class="section"><h2>What it looks like so far</h2><p class="cap sec" style="margin-top:4px">Patterns the tool inferred from what you read, finished, dropped and said. Each one can be wrong: confirm it or throw it out.</p><div style="margin-top:12px">${inferred.length ? inferred.map((f) => raw(h`<div class="fact"><div class="k">${f.key.replace(/^inferred_/, '').replace(/^flag_/, '').replace(/_/g, ' ')} <span class="chip">${Math.round(f.confidence * 100)}% sure</span></div><div>${typeof f.value === 'string' ? f.value.replace(/^(FLAG|REVISED):\s*/, '') : JSON.stringify(f.value)}</div><div class="m">${f.source === 'manual' ? 'Confirmed by you' : raw(h`${f.note || ''} · <a href="#" data-okfact="${f.id}">that is right</a>`)} · <a href="#" data-delfact="${f.id}">that is wrong, delete it</a></div></div>`)) : raw('<p class="sec">Nothing yet.</p>')}
    ${rejected.length ? raw(h`<h3 style="margin-top:24px">Rejections and drops you explained</h3>${rejected.map((f) => raw(h`<div class="fact"><div>${f.value?.note || f.value?.line || (typeof f.value === 'string' ? f.value : '')}</div><div class="m">${f.note || ''} · ${when(f.observed_at)} · <a href="#" data-delfact="${f.id}">delete</a></div></div>`))}`) : ''}</div></section>
  `;
  wireMoodChart();
  document.getElementById('reflect').onclick = async (e) => { e.target.disabled = true; e.target.textContent = 'Thinking (one or two minutes)…'; try { await post('/api/profile/reflect'); profile(); } catch (err) { toast(err.message); e.target.disabled = false; } };
  document.getElementById('redo').onclick = async () => { const s = await post('/api/sessions', { mode: 'onboarding' }); location.hash = `interview/${s.id}`; };
  app.querySelectorAll('[data-delfact]').forEach((a) => a.onclick = async (e) => { e.preventDefault(); await del(`/api/profile/fact/${a.dataset.delfact}`); profile(); });
  app.querySelectorAll('[data-okfact]').forEach((a) => a.onclick = async (e) => { e.preventDefault(); const f = p.facts.find((x) => String(x.id) === a.dataset.okfact); if (!f) return; await post('/api/profile/fact', { key: f.key, value: f.value, kind: 'trait', confidence: 0.97, note: 'Confirmed by the reader' }); toast('Kept, and marked as confirmed.'); profile(); });
  app.querySelectorAll('[data-hist]').forEach((a) => a.onclick = async (e) => {
    e.preventDefault(); const hs = await get(`/api/profile/history/${a.dataset.hist}`);
    await infoBox('Earlier answers', hs.map((x) => `${when(x.observed_at)}: ${(x.value?.labels || []).join(', ')}${x.value?.text ? ' · ' + x.value.text : ''}`).join('\n'));
  });
}

// Since picks carry free labels ("sharpest lead", "funniest, devour"), most kinds occur once. Those are counted together.
function slotRows(bySlot) {
  const all = Object.entries(bySlot), big = all.filter(([, g]) => g.picks >= 2), small = all.filter(([, g]) => g.picks < 2);
  if (small.length < 2) return all;
  const sum = small.reduce((a, [, g]) => ({ picks: a.picks + g.picks, finished: a.finished + g.finished, dropped: a.dropped + g.dropped }), { picks: 0, finished: 0, dropped: 0 });
  return [...big.sort((a, b) => b[1].picks - a[1].picks), [`one-off labels (${small.length})`, sum]];
}

// ---------- mood chart: three single-series strip charts over sessions, plus the words ----------
const SCALES = [['demand', 'Effort', 'easy', 'demanding'], ['tone', 'Light / dark', 'light', 'dark'], ['safe', 'Safe / disturbing', 'safe', 'disturbing']];
const SHORT_MOOD = { good_energetic: 'Good, energetic', good_calm: 'Good, calm', flat: 'Flat', stressed: 'Stressed', low: 'Low', raw: 'Raw', restless: 'Restless' };
const HARD_MOODS = ['stressed', 'anxious', 'irritable', 'low', 'lonely', 'raw', 'flat', 'numb', 'tired', 'restless'];
const moodWords = (m) => String(SHORT_MOOD[m.mood_id] || m.mood || '').split(' + ').filter(Boolean);
// A debrief is stored as one line for the model ("Title - Author: finished, 3/5 (date) | worked: … | bothered: …").
// For the reader it is a title and a short list.
function afterLine(line) {
  const [head, ...rest] = String(line || '').split(' | ');
  const cut = head.lastIndexOf(': ');
  return raw(h`<div><b>${cut > 0 ? head.slice(0, cut) : head}</b>${cut > 0 ? ` · ${head.slice(cut + 2)}` : ''}</div>${rest.length ? raw(h`<dl class="afterdl">${rest.map((x) => { const i = x.indexOf(': '); const asked = /^asked "/.test(x); return raw(h`<dt>${asked ? 'one more' : i > 0 ? x.slice(0, i).replace(/^tool's warning was$/, 'my warning') : ''}</dt><dd>${asked ? x.replace(/^asked /, '') : i > 0 ? x.slice(i + 2) : x}</dd>`); })}</dl>`) : ''}`);
}
function moodChart(all) {
  if (!all.length) return raw(`<div class="empty" style="margin-top:12px">${LAMP}<div class="big">No check-ins yet</div><div>Your mood, need, effort and light-dark answers land here after each interview.</div></div>`);
  const n = Math.min(all.length, window.innerWidth < 640 ? 8 : 16);
  const rows = all.slice(-n);
  const tip = (m) => (`${when(m.at)} · ${SHORT_MOOD[m.mood_id] || m.mood || ''} · ${m.need || ''}${m.demand ? ` · effort ${m.demand}/5` : ''}${m.tone ? ` · dark ${m.tone}/5` : ''}${m.safe ? ` · disturbing ${m.safe}/5` : ''}${m.life?.length && m.life[0] !== 'Nothing special' ? ` · ${m.life.join(', ')}` : ''}`);
  const cols = `--n:${n}`;
  const thin = SCALES.filter(([key]) => rows.filter((m) => m[key]).length < 2).map((x) => x[1].toLowerCase());
  const scale = ([key, name, lo, hi]) => {
    const pts = rows.map((m, i) => (m[key] ? [i, m[key]] : null)).filter(Boolean);
    if (pts.length < 2) return ''; // one dot is not a line; the chart waits for a second answer
    return raw(h`<div class="mlabel"><b>${name}</b><span>${hi} 5</span><span>${lo} 1</span></div>
      <div class="plot" style="${cols}">
        <svg viewBox="0 0 ${n} 4" preserveAspectRatio="none" aria-hidden="true">${pts.length > 1 ? raw(`<polyline points="${pts.map(([i, v]) => `${i + 0.5},${5 - v}`).join(' ')}" />`) : ''}</svg>
        ${pts.map(([i, v]) => raw(h`<span class="dot" style="left:${((i + 0.5) / n) * 100}%;top:${((5 - v) / 4) * 100}%" data-tip="${tip(rows[i])}" role="img" aria-label="${v} of 5"></span>`))}
      </div>`);
  };
  const words = (label, f) => raw(h`<div class="mlabel"><b>${label}</b></div><div class="mwords" style="${cols}">${rows.map((m) => raw(h`<span data-tip="${tip(m)}">${f(m) || '·'}</span>`))}</div>`);
  const summary = moodSummary(all);
  return raw(h`<div class="mchart" style="margin-top:16px">
    ${SCALES.map(scale)}
    ${words('Date', (m) => new Date(m.at).toLocaleDateString(undefined, { day: 'numeric', month: 'short' }))}
  </div>
  <div class="mtip" id="mtip" hidden></div>
  <div class="tablewrap mlist"><table><tr><th>Check-in</th><th>How you were</th><th>What you asked the book to do</th></tr>${rows.slice(-6).reverse().map((m) => raw(h`<tr><td class="sec" style="white-space:nowrap">${new Date(m.at).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}</td><td>${moodWords(m).join(', ') || '·'}</td><td>${String(m.need || '').split(' + ').filter(Boolean).join(', ') || '·'}</td></tr>`))}</table></div>
  ${thin.length ? raw(h`<p class="cap sec" style="margin-top:8px">Not drawn yet, too few answers: ${thin.join(', ')}.</p>`) : ''}
  ${all.length > n ? raw(h`<p class="cap sec" style="margin-top:8px">Showing the last ${n} of ${all.length} check-ins.</p>`) : ''}
  ${summary.length ? raw(h`<div class="msum">${summary.map((s) => raw(h`<p>${s}</p>`))}</div>`) : raw('<p class="cap sec" style="margin-top:12px">Patterns appear after three or more check-ins.</p>')}`);
}
function moodSummary(all) {
  if (all.length < 3) return [];
  const count = (arr) => { const c = {}; for (const x of arr) if (x) c[x] = (c[x] || 0) + 1; return Object.entries(c).sort((a, b) => b[1] - a[1]); };
  const out = [];
  const [topMood] = count(all.flatMap(moodWords));
  const needs = (list) => list.flatMap((m) => String(m.need || '').split(' + ')).filter(Boolean);
  const [topNeed] = count(needs(all));
  if (topMood) out.push(`Most often you arrive ${topMood[0].toLowerCase()} (${topMood[1]} of ${all.length} check-ins)${topNeed ? ` and ask the book to ${topNeed[0].toLowerCase()}` : ''}.`);
  const hard = all.filter((m) => [].concat(m.mood_id || []).some((x) => HARD_MOODS.includes(x)));
  const hardNeeds = count(needs(hard));
  if (hard.length >= 2 && hardNeeds.length) out.push(`On harder days (${hard.length}) you have asked for: ${hardNeeds.slice(0, 3).map(([k, v]) => `${k.toLowerCase()} ×${v}`).join(', ')}.`);
  const avg = (k) => { const v = all.map((m) => m[k]).filter(Boolean); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null; };
  const d = avg('demand'), t = avg('tone'), s = avg('safe');
  if (d) out.push(`Average asks: effort ${d.toFixed(1)}/5, darkness ${t ? t.toFixed(1) : '?'}/5, disturbing ${s ? s.toFixed(1) : '?'}/5.`);
  const recent = all.slice(-3).map((m) => m.demand).filter(Boolean);
  if (recent.length === 3 && d && recent.every((v) => v < d - 0.5)) out.push('Your last three check-ins asked for less effort than usual. Worth noticing.');
  return out;
}
function wireMoodChart() {
  const tip = document.getElementById('mtip'); if (!tip) return;
  app.querySelectorAll('[data-tip]').forEach((el) => {
    el.onmouseenter = el.onfocus = () => { tip.textContent = el.dataset.tip; tip.hidden = false;
      // Offsets relative to the tooltip's own container: the same units whatever the page zoom (text size) is.
      const box = tip.offsetParent || document.body; let x = 0, y = 0; for (let n = el; n && n !== box; n = n.offsetParent) { x += n.offsetLeft; y += n.offsetTop; }
      tip.style.left = Math.min(box.clientWidth - tip.offsetWidth - 8, Math.max(8, x + el.offsetWidth / 2 - tip.offsetWidth / 2)) + 'px'; tip.style.top = (y - tip.offsetHeight - 12) + 'px'; };
    el.onmouseleave = el.onblur = () => (tip.hidden = true);
  });
}

// ---------- taste trainer ----------
async function trainer() {
  const info = await get('/api/trainer');
  const gen = routeGen;
  app.innerHTML = h`<section class="section" style="padding-top:8px"><div class="eyebrow">Taste trainer</div><h1 style="margin-top:8px">Have you read these?</h1>
    <p class="sec" style="margin-top:12px;max-width:66ch">One tap per book. What you loved and what you hated teaches the tool more than any description of your taste, and "loved as a guilty pleasure" is a different lesson from "loved as a serious read". This is the background only: what you feel like on the day still decides. <b id="trCount">${info.answered ? `${info.answered} answered so far.` : ''}</b></p>
    <div id="trGrid" style="margin-top:20px"></div>
    <div class="row" style="margin-top:28px"><button class="btn" id="trMore">Show me other books</button><button class="btn primary" id="trDone">Done</button><span class="cap sec">Answers are saved as you tap. Twenty or so make the picture useful.</span></div></section>`;
  const grid = document.getElementById('trGrid'); const count = document.getElementById('trCount');
  const refresh = async () => { try { const j = await (await fetch('/api/trainer')).json(); if (gen === routeGen) count.textContent = j.answered ? `${j.answered} answered so far.` : ''; } catch {} };
  const load = async () => {
    grid.innerHTML = '<p class="cap sec"><span class="spinner"></span> Choosing books you probably know… about twenty seconds.</p>';
    let r; try { r = await post('/api/trainer/list'); } catch (e) { if (gen === routeGen) grid.innerHTML = h`<p style="color:var(--danger)">${e.message}</p>`; return; }
    if (gen !== routeGen) return;
    grid.innerHTML = h`<div class="trgrid">${r.books.map((b, i) => raw(h`<div class="trcard" data-i="${i}">${coverImg(b.cover, b.title)}<div class="ttl">${b.title}</div><div class="by">${b.author}${b.kind ? ` · ${b.kind}` : ''}</div>
      <div class="trbtns">${[['loved', 'Loved'], ['fine', 'Fine'], ['hated', 'Hated'], ['unread', 'Not read']].map(([v, l]) => raw(h`<button class="chip" data-v="${v}" aria-pressed="false">${l}</button>`))}</div>
      <div class="tras" hidden><span class="cap sec">as</span>${[['treat', 'a treat'], ['comfort', 'comfort'], ['serious', 'a serious read'], ['thrill', 'a thrill']].map(([v, l]) => raw(h`<button class="chip" data-as="${v}" aria-pressed="false">${l}</button>`))}</div></div>`))}</div>`;
    grid.querySelectorAll('.trcard').forEach((cardEl) => {
      const b = r.books[Number(cardEl.dataset.i)]; let verdict = null, as = null;
      const save = async () => { try { await post('/api/trainer/answer', { title: b.title, author: b.author, verdict, as }); refresh(); } catch (e) { toast(e.message); } };
      cardEl.querySelectorAll('[data-v]').forEach((btn) => btn.onclick = () => {
        verdict = btn.dataset.v; as = null;
        cardEl.querySelectorAll('[data-v]').forEach((x) => x.setAttribute('aria-pressed', String(x === btn)));
        cardEl.querySelectorAll('[data-as]').forEach((x) => x.setAttribute('aria-pressed', 'false'));
        cardEl.querySelector('.tras').hidden = !['loved', 'fine'].includes(verdict);
        cardEl.classList.toggle('answered', true); save();
      });
      cardEl.querySelectorAll('[data-as]').forEach((btn) => btn.onclick = () => { as = btn.dataset.as; cardEl.querySelectorAll('[data-as]').forEach((x) => x.setAttribute('aria-pressed', String(x === btn))); save(); });
    });
  };
  document.getElementById('trMore').onclick = load;
  const done = document.getElementById('trDone');
  done.onclick = act(done, async () => {
    // The books she loved and hated get their real reviews read in the background, so they count in appeal terms too.
    try { await post('/api/history/enrich', { limit: 20 }); } catch {}
    toast('Saved. I am reading the reviews of the ones you loved and hated in the background.'); location.hash = 'profile';
  });
  load();
}

// ---------- history ----------
async function history() {
  const rows = await get('/api/history');
  app.innerHTML = h`<section class="section" style="padding-top:8px"><h1>Reading history</h1>
    <p class="sec" style="margin-top:12px;max-width:65ch">Import your Goodreads export (My Books → Import and export → Export library) or StoryGraph export (Manage account → Export), or any CSV with Title, Author and Rating columns. Imports feed your Reader DNA and are never recommended again.</p>
    <div class="row" style="margin-top:16px"><input type="file" id="csv" accept=".csv,text/csv" style="width:auto"><button class="btn primary" id="imp">Import</button><span id="impres" class="cap sec"></span></div>
  </section>
  <section class="section"><div class="row between"><h2>Give the history real data</h2><button class="btn sm primary" id="enrich">Enrich 20 books</button></div>
    <p class="sec" style="margin-top:8px;max-width:65ch">Fetches the Goodreads page and reads the reviews for your five-star, one- and two-star and abandoned books (${rows.filter((r) => !r.book_id).length} not yet linked). That is what turns ratings into an appeal fingerprint: what you finish, what you drop, in appeal terms. Twenty books take a few minutes; run it again for the next twenty.</p>
    <div id="enrichStatus" class="cap sec" style="margin-top:8px"></div></section>
  <section class="section"><h2>Add one book</h2><div class="row" style="margin-top:12px"><input type="text" id="mt" placeholder="Title" style="flex:2;min-width:200px"><input type="text" id="ma" placeholder="Author" style="flex:1;min-width:160px"><select id="mr" style="width:auto"><option value="">Rating</option>${[5, 4, 3, 2, 1].map((n) => raw(`<option>${n}</option>`))}</select><select id="ms" style="width:auto"><option value="read">Read</option><option value="dnf">Did not finish</option></select><button class="btn" id="madd">Add</button></div><input type="text" id="mrev" placeholder="A line on what you thought (optional, valuable)" style="margin-top:8px"><p class="cap sec" style="margin-top:10px">This is the quick way: a title and a rating. For a book you have more to say about, <a href="#add">add it with a few questions</a>: it gets its real reviews and teaches the tool much more.</p></section>
  <section class="section"><h2>${rows.length} ${rows.length === 1 ? 'book' : 'books'}</h2>${rows.length ? raw(h`<div class="tablewrap" style="margin-top:12px"><table><tr><th>Title</th><th>Author</th><th>Rating</th><th>Status</th><th>Read</th><th>Source</th><th></th></tr>${rows.slice(0, 400).map((r) => raw(h`<tr><td>${r.book_id ? raw(h`<a href="#book/${r.book_id}" style="color:inherit"><b>${r.title}</b></a>`) : raw(h`<b>${r.title}</b>`)}${r.my_review ? raw(h`<div class="cap sec">${r.my_review.slice(0, 160)}</div>`) : ''}</td><td>${r.author || ''}</td><td>${r.my_rating ? raw(h`<span style="color:var(--amber)">${'★'.repeat(r.my_rating)}</span>`) : ''}</td><td>${r.status}</td><td>${r.date_read ? String(r.date_read).slice(0, 10) : ''}</td><td class="sec">${r.source.replace('_csv', '')}</td><td><a href="#" data-delh="${r.id}" title="Delete">✕</a></td></tr>`))}</table></div>${rows.length > 400 ? raw('<p class="cap sec">Showing the first 400.</p>') : ''}`) : raw(h`<div class="empty" style="margin-top:12px">${raw(STACK)}<div class="big">No history yet</div><div>Import a Goodreads or StoryGraph export above, or add books one by one.</div></div>`)}</section>`;
  const es = document.getElementById('enrichStatus');
  // One poller per page render; a newer render or another page stops the older one.
  const my = ++enrichPoll, pollGen = routeGen;
  const pollEnrich = async () => {
    if (my !== enrichPoll || pollGen !== routeGen) return;
    const j = await get('/api/history/enrich'); if (!j.total && !j.running) return;
    es.innerHTML = h`${j.running ? raw('<span class="spinner"></span> ') : ''}${j.done} of ${j.total} · ${j.log.slice(-3).join(' · ')}`;
    if (j.running) setTimeout(pollEnrich, 2500); else if (my === enrichPoll) history();
  };
  document.getElementById('enrich').onclick = async (e) => { e.target.disabled = true; await post('/api/history/enrich', { limit: 20 }); pollEnrich(); };
  get('/api/history/enrich').then((j) => { if (j.running) { document.getElementById('enrich').disabled = true; pollEnrich(); } });
  document.getElementById('imp').onclick = async () => {
    const f = document.getElementById('csv').files[0]; if (!f) return toast('Choose a CSV file first');
    const csv = await f.text(); const r = await post('/api/history/import', { csv });
    document.getElementById('impres').textContent = `Imported ${r.imported} rows (${r.source}).`; history();
  };
  document.getElementById('madd').onclick = async () => {
    const title = document.getElementById('mt').value.trim(); if (!title) return;
    await post('/api/history', { title, author: document.getElementById('ma').value.trim(), rating: Number(document.getElementById('mr').value) || null, status: document.getElementById('ms').value, review: document.getElementById('mrev').value.trim() || null });
    history();
  };
  app.querySelectorAll('[data-delh]').forEach((a) => a.onclick = async (e) => { e.preventDefault(); await del(`/api/history/${a.dataset.delh}`); history(); });
}

// ---------- reading report ----------
async function report(period = 'quarter') {
  const st = await get(`/api/report?period=${period}`);
  const askable = (await get('/api/followups/count')).n;
  const rc = st.recommendations;
  const row = (k, v) => raw(h`<div class="stat"><span class="tabular big">${v}</span><span class="cap sec">${k}</span></div>`);
  app.innerHTML = h`<section class="section" style="padding-top:8px"><div class="row between"><h1>Reading report</h1><div class="row">${[['month', 'Month'], ['quarter', 'Quarter'], ['year', 'Year']].map(([k, l]) => raw(h`<a class="btn sm ${k === period ? 'on' : ''}" href="#report/${k}">${l}</a>`))}</div></div>
    <p class="cap sec" style="margin-top:8px">Since ${st.from}. Honest accounting for the tool as much as for you.</p>
    <div class="stats">${row('picks', rc.picks)}${row('finished', rc.finished)}${row('dropped', rc.dropped)}${row('kept for later', rc.later)}${row('rejected', rc.rejected)}${row('no outcome yet', rc.untold)}${row('check-ins', st.moods.checkins)}${row('verdicts asked', st.verdicts)}${row('lines underlined', st.notes)}</div>
    ${askable ? raw(h`<p class="cap" style="margin-top:8px"><a href="#followups/all">Tell me what happened with ${askable === 1 ? 'the one' : `the ${askable}`} I can still ask about</a></p>`) : ''}
  </section>
  <section class="section"><h2>What worked</h2>
    ${Object.keys(st.by_slot).length ? raw(h`<div class="tablewrap" style="margin-top:12px"><table><tr><th>Kind of pick</th><th class="num">Picks</th><th class="num">Finished</th><th class="num">Dropped</th></tr>${slotRows(st.by_slot).map(([k, g]) => raw(h`<tr><td>${k}</td><td class="num">${g.picks}</td><td class="num">${g.finished}</td><td class="num">${g.dropped}</td></tr>`))}</table></div>`) : raw('<p class="sec" style="margin-top:8px">No picks in this period.</p>')}
    ${st.calibration.confidence_when_finished != null || st.calibration.confidence_when_dropped != null ? raw(h`<p class="cap sec" style="margin-top:10px">The tool's own confidence: ${st.calibration.confidence_when_finished ?? '?'} on books you finished, ${st.calibration.confidence_when_dropped ?? '?'} on books you dropped. If those are close, its confidence means little yet.</p>`) : ''}
    ${st.finished_titles.length ? raw(h`<p style="margin-top:12px"><b>Finished:</b> ${st.finished_titles.join(' · ')}</p>`) : ''}
    ${st.drop_reasons.length ? raw(h`<p style="margin-top:8px"><b>Dropped, and why:</b></p><ul class="plain">${st.drop_reasons.map((x) => raw(h`<li>${x}</li>`))}</ul>`) : ''}
  </section>
  <section class="section"><h2>How your asks drifted</h2><div class="tablewrap" style="margin-top:12px"><table><tr><th></th><th>This period</th><th>Before</th></tr><tr><td>Mood</td><td>${st.moods.mood_now.join(', ') || '·'}</td><td class="sec">${st.moods.mood_before.join(', ') || '·'}</td></tr><tr><td>Need</td><td>${st.moods.need_now.join(', ') || '·'}</td><td class="sec">${st.moods.need_before.join(', ') || '·'}</td></tr></table></div>
    ${st.say_vs_do.length ? raw(h`<div class="msum">${st.say_vs_do.map((x) => raw(h`<p>${x}</p>`))}</div>`) : ''}</section>
  <section class="section"><div class="row between"><h2>In words</h2><button class="btn sm primary" id="write">Write the report</button></div><div id="narr"><p class="sec" style="margin-top:8px">The best-tier model reads these numbers and your profile and writes a page: what worked, where the tool was wrong, what to try next.</p></div></section>`;
  document.getElementById('write').onclick = async (e) => {
    e.target.disabled = true; e.target.textContent = 'Writing…';
    try { const r = await post('/api/report', { period }); const n = r.narrative; document.getElementById('narr').innerHTML = h`<h3 style="margin-top:12px">${n.headline}</h3><div class="prose" style="margin-top:10px">${raw(md(n.narrative))}</div>${n.patterns?.length ? raw(h`<p style="margin-top:12px"><b>Patterns</b></p><ul class="plain">${n.patterns.map((x) => raw(h`<li>${x}</li>`))}</ul>`) : ''}${n.suggestions?.length ? raw(h`<p style="margin-top:12px"><b>Try next</b></p><ul class="plain">${n.suggestions.map((x) => raw(h`<li>${x}</li>`))}</ul>`) : ''}`; }
    catch (err) { toast(err.message); }
    e.target.disabled = false; e.target.textContent = 'Write again';
  };
}

// ---------- settings ----------
async function settings() {
  const [s, ops] = await Promise.all([get('/api/settings'), get('/api/ops')]);
  const tiers = ['fast', 'smart', 'best', 'max'];
  const steps = [['brief', 'Brief (reads your answers)'], ['adaptive', 'Adaptive follow-up questions'], ['candidates', 'Long list of candidates (the hard step)'], ['digest', 'Review digests (one per book, cached)'], ['rank', 'Final slate'], ['reflect', 'Reader DNA rebuild'], ['verdict', '"Should I read this?" verdicts'], ['chat', 'Conversations about a book']];
  app.innerHTML = h`<section class="section" style="padding-top:8px"><h1>Settings</h1>
    <p class="sec" style="margin-top:12px;max-width:65ch">Runs on your Claude Max login through the Agent SDK. No API key. Higher tiers are slower and use more of your plan.</p></section>
    <section class="section"><h2>Model per step</h2><div class="tablewrap" style="margin-top:12px"><table>${steps.map(([k, label]) => raw(h`<tr><td>${label}</td><td><select data-tier="${k}" style="width:auto">${tiers.map((t) => raw(h`<option value="${t}" ${s.tiers[k] === t ? 'selected' : ''}>${t} · ${s.models[t]}</option>`))}</select></td></tr>`))}</table></div></section>
    <section class="section"><h2>Model ids per tier</h2><div class="tablewrap" style="margin-top:12px"><table>${tiers.map((t) => raw(h`<tr><td style="width:120px">${t}</td><td><input type="text" data-model="${t}" value="${s.models[t]}" placeholder="${s.defaults[t]}"></td></tr>`))}</table></div></section>
    <section class="section"><h2>Research</h2>
      <label class="lbl"><input type="checkbox" id="web" ${s.candidates_web ? 'checked' : ''}> Let the candidate step use web search (helps with very recent and Polish titles; slower)</label>
      <label class="lbl"><input type="checkbox" id="chatWeb" ${s.chat_web ? 'checked' : ''}> Let conversations about a book look things up on the web (editions, narrators, sequels; a little slower)</label>
      <label class="lbl"><input type="checkbox" id="autoReflect" ${s.auto_reflect ? 'checked' : ''}> Rebuild Reader DNA automatically once a week when there is new evidence</label>
      <label class="lbl"><input type="checkbox" id="verifyPicks" ${s.verify_picks ? 'checked' : ''}> Second look: ask "Should I read this?" about every pick before showing it (stricter, adds a few minutes)</label>
      <label class="lbl">Adaptive follow-up questions per session (0 to 4)</label><input type="number" id="adaptive" min="0" max="4" value="${s.adaptive_count}" style="width:90px">
      <label class="lbl">Hardcover.app API token (optional; adds crowd moods and content warnings from a sanctioned source). Currently: ${s.hardcover_token || 'not set'}</label><input type="text" id="hc" placeholder="paste token, or leave empty">
      <label class="lbl" for="pins">Questions answered on every book, whatever you are searching for (comma-separated, up to four). Romance and series are always shown; the rest of the labels follow each search.</label><input type="text" id="pins" value="${s.pinned_questions}" placeholder="e.g. Young-adult feel, Ending, Animal harm">
      <p class="cap sec" style="margin-top:12px">Polish: when a session asks for Polish-language books, lubimyczytac.pl ratings (1 to 10) and Polish reviews are pulled too.</p>
      <p style="margin-top:20px"><button class="btn primary" id="save">Save settings</button></p></section>
    <section class="section"><h2>Data</h2><p class="sec" style="margin-top:8px">Everything lives in <code>data/bookfinder.db</code> next to the app. A copy is made in <code>data/backups</code> every day the app starts; the last seven are kept.</p>
      <div class="row" style="margin-top:12px"><button class="btn sm" id="backup">Back up now</button><a class="btn sm" href="/api/ops/export">Export everything (JSON)</a><input type="file" id="impf" accept=".json,application/json" style="width:auto"><button class="btn sm" id="impb">Import</button><label class="cap sec"><input type="checkbox" id="impReplace"> replace everything (otherwise merge)</label></div>
      <p class="cap sec" style="margin-top:8px">Backups: ${ops.backups.length ? ops.backups.map((b) => b.file.replace('bookfinder-', '').replace('.db', '')).join(', ') : 'none yet'}.</p></section>
    <section class="section"><div class="row between"><h2>Data sources</h2><button class="btn sm" id="health">Check now</button></div>
      <p class="sec" style="margin-top:8px">${ops.health.checkedAt ? raw(h`Checked ${when(ops.health.checkedAt)}: Goodreads search ${ops.health.goodreadsSearch ? 'ok' : 'failing'}, Goodreads book page ${ops.health.goodreadsPage ? 'ok' : 'failing'}, lubimyczytac.pl ${ops.health.lubimyczytac ? 'ok' : 'failing'}.${ops.health.problems.length ? raw(h` <span style="color:var(--danger)">${ops.health.problems.join(' ')}</span>`) : ''}`) : 'Not checked yet; runs ten seconds after start.'}</p></section>
    <section class="section"><h2>Phone on your home network</h2>
      <p class="sec" style="margin-top:8px;max-width:65ch">Off by default. When on, the app also listens on your home network and any other device must open a one-time link carrying a secret token (it sets a cookie). Only turn this on at home, on a network you trust, and never forward the port to the internet.</p>
      <label class="lbl"><input type="checkbox" id="lan" ${ops.lan.enabled ? 'checked' : ''}> Allow other devices on this network (restart the app after changing)</label>
      <div id="lanUrl" class="cap" style="margin-top:8px"></div></section>`;
  document.getElementById('backup').onclick = async () => { const r = await post('/api/ops/backup'); toast(r ? 'Backup written' : 'No database file to back up'); };
  document.getElementById('impb').onclick = async () => {
    const f = document.getElementById('impf').files[0]; if (!f) return toast('Choose an export file first');
    const replace = document.getElementById('impReplace').checked;
    if (replace && !await confirmBox('Replace everything in the database with the file? Existing data will be deleted.')) return;
    try { const data = JSON.parse(await f.text()); const r = await post('/api/ops/import', { data, replace }); toast('Imported: ' + Object.entries(r.imported).map(([k, v]) => `${k} ${v}`).join(', ')); } catch (e) { toast(e.message); }
  };
  const hb = document.getElementById('health'); hb.onclick = act(hb, async () => { hb.textContent = 'Checking…'; try { await post('/api/ops/health'); } finally { hb.textContent = 'Check now'; } settings(); });
  const lanBox = document.getElementById('lan'); const lanUrl = document.getElementById('lanUrl');
  const showLan = (r) => { lanUrl.innerHTML = r.url ? h`On this device the link is: <code>${r.url}</code>. Open it once on your phone, then use the address without the token. Restart the app for the change to take effect.` : ''; };
  if (ops.lan.enabled) get('/api/ops/lan-url').then(showLan);
  lanBox.onchange = async () => { const r = await post('/api/ops/lan', { enabled: lanBox.checked }); showLan(r); toast(lanBox.checked ? 'Home-network mode on after restart' : 'Home-network mode off after restart'); };
  document.getElementById('save').onclick = async () => {
    const body = { candidates_web: document.getElementById('web').checked, adaptive_count: document.getElementById('adaptive').value, chat_web: document.getElementById('chatWeb').checked, auto_reflect: document.getElementById('autoReflect').checked, verify_picks: document.getElementById('verifyPicks').checked };
    const hc = document.getElementById('hc').value.trim(); if (hc) body.hardcover_token = hc;
    body.pinned_questions = document.getElementById('pins').value.trim();
    app.querySelectorAll('[data-tier]').forEach((el) => (body['tier_' + el.dataset.tier] = el.value));
    app.querySelectorAll('[data-model]').forEach((el) => (body['model_' + el.dataset.model] = el.value.trim()));
    await post('/api/settings', body); toast('Settings saved');
  };
}

router();
