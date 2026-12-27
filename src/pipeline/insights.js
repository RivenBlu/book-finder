// Learning from outcomes: the loop closer, "say versus do", the appeal fingerprint, periodic reports,
// enriching imported history with real data, and "which book by this author next".
import * as DB from '../db.js';
import { ask } from '../llm.js';
import { REPORT_SCHEMA, REPORT_SYSTEM, AUTHOR_NEXT_SCHEMA, AUTHOR_NEXT_SYSTEM, DEBRIEF_FOLLOWUP_SCHEMA, DEBRIEF_FOLLOWUP_SYSTEM, TRAINER_SCHEMA, TRAINER_SYSTEM, OUTSIDE_FOLLOWUP_SYSTEM, OUTSIDE_INSIGHT_SCHEMA, OUTSIDE_INSIGHT_SYSTEM } from '../prompts.js';
import { searchOpenLibrary, fetchOpenLibraryWork } from '../sources/openlibrary.js';
import { searchGoodreads, fetchGoodreadsBook } from '../sources/goodreads.js';
import { enrichCandidate, digestBook, importGoodreadsBook } from './recommend.js';
import { readerDna, traitProfile, historyDigest, debriefLine, earlierFollowups } from './context.js';
import { sayVsDo, fingerprint, fingerprintCompact, counter, debriefPatterns } from './evidence.js';
import { debriefQuestions, outsideQuestions, DEBRIEF, OUTSIDE, OUTSIDE_STATUSES, READ_WHEN } from '../questions.js';
export { sayVsDo, fingerprint, fingerprintCompact, debriefPatterns };

// ---------- loop closer ----------
export function followups(excludeSessionId = null, all = false) { return DB.pendingFollowups(excludeSessionId, all ? 60 : 6, { all }); }

/** outcome: finished | dropped | later | maybe | forgot | not_interested. page/reason/rating optional. */
export function recordOutcome(recId, { outcome, page = null, reason = null, rating = null }) {
  const rec = DB.db.prepare('SELECT * FROM recommendations WHERE id = ?').get(recId);
  if (!rec) throw new Error('no such recommendation');
  const shelves = DB.listShelves();
  const shelf = (name) => shelves.find((s) => s.name === name);
  const note = [page ? `stopped around page ${page}` : null, reason].filter(Boolean).join(': ') || null;
  const at = DB.now();
  if (outcome === 'finished') {
    DB.setRecommendationFeedback(recId, 'finished', reason, { outcome, rating, reason, at });
    DB.addToShelf({ shelfId: shelf('Finished').id, bookId: rec.book_id, note: null, exclusiveStatus: true });
    const item = DB.shelfItemFor(rec.book_id, 'Finished');
    if (item) DB.updateShelfItem(item.id, { my_rating: rating || null, my_verdict: reason ? { text: reason } : null });
  } else if (outcome === 'dropped') {
    DB.setRecommendationFeedback(recId, 'dropped', note, { outcome, page, reason, at });
    DB.addToShelf({ shelfId: shelf('Did not finish').id, bookId: rec.book_id, note, exclusiveStatus: true });
    if (reason) DB.setFact({ key: 'dnf_' + rec.book_id, value: { note, page }, kind: 'trait', confidence: 0.7, source: 'feedback', note: 'Dropped a recommendation' });
  } else if (outcome === 'not_interested') {
    DB.setRecommendationFeedback(recId, 'not_for_me', reason, { outcome, reason, at });
    DB.addToShelf({ shelfId: shelf('Not for me').id, bookId: rec.book_id, note: reason, exclusiveStatus: true });
    if (reason) DB.setFact({ key: 'rejected_' + rec.book_id, value: { note: reason }, kind: 'trait', confidence: 0.6, source: 'feedback', note: 'Rejected recommendation' });
  } else if (outcome === 'maybe') {
    // Curious but unsure: it stays on her radar (the Maybe shelf), is not suggested again, and is not asked about again.
    DB.setRecommendationFeedback(recId, 'maybe', reason, { outcome, reason, at });
    DB.addToShelf({ shelfId: shelf('Maybe').id, bookId: rec.book_id, note: reason, exclusiveStatus: true });
  } else if (outcome === 'forgot') {
    // Never started and no longer remembered: let go without a judgement. No shelf, no lesson about her taste, never asked again.
    DB.setRecommendationFeedback(recId, 'not_now', reason, { outcome, reason, at });
  } else {
    DB.setRecommendationFeedback(recId, 'later', reason, { outcome, reason, at });
    DB.addToShelf({ shelfId: shelf('Up next').id, bookId: rec.book_id, note: reason, exclusiveStatus: true });
  }
  return { ok: true };
}

// ---------- after-reading debrief ----------
/** The questions for one book: closed, branching on finished/dropped, plus the tool's own named risk when the book was a pick. */
export function debriefPlan({ bookId, recId = null, outcome = 'finished', outside = null }) {
  const book = DB.getBook(bookId);
  if (!book) throw new Error('no such book');
  const rec = recId ? DB.db.prepare('SELECT r.*, s.mode FROM recommendations r JOIN sessions s ON s.id = r.session_id WHERE r.id = ?').get(recId) : null;
  const fit = rec ? JSON.parse(rec.fit || '{}') : {};
  const previous = DB.latestDebrief(bookId);
  return {
    book: { id: book.id, title: book.title, author: book.author, cover: book.cover, pages: book.pages, year: book.year, description: (book.description || '').slice(0, 600), one_line: book.review_digest?.one_line || null },
    rec: rec ? { id: rec.id, session_id: rec.session_id, feedback: rec.feedback, outcome: rec.outcome ? JSON.parse(rec.outcome) : null, headline: fit.headline || null, risk_for_you: fit.risk_for_you || null, created_at: rec.created_at } : null,
    previous: previous ? { id: previous.id, outcome: previous.outcome, rating: previous.rating, created_at: previous.created_at, text: previous.text, answers: previous.answers } : null,
    // A book she found herself has its own questions: nothing about a job it was picked for or a risk the tool named.
    questions: outside ? outsideQuestions({ outcome, rating: outside.rating || null, when: outside.when || 'recent' }) : debriefQuestions({ outcome, risk: fit.risk_for_you || null }),
  };
}

/** Save a debrief. Also records the outcome on the recommendation (when there is one) or shelves the book directly,
 *  so a debrief from the book page, the shelves or the home page lands in the same places as one from the loop closer. */
export function recordDebrief({ bookId, recId = null, outcome, rating = null, page = null, reason = null, answers = {}, text = null, origin = null, readWhen = null }) {
  if (!['finished', 'dropped'].includes(outcome)) throw new Error('outcome must be finished or dropped');
  const book = DB.getBook(bookId);
  if (!book) throw new Error('no such book');
  const outside = origin === 'outside';
  if (outside) {
    // Set here, never taken from the page: where the book came from, when she read it, and what the tool had said about it before.
    const v = DB.latestVerdict(bookId);
    answers = { ...answers, origin: 'outside', read_when: READ_WHEN.includes(readWhen) ? readWhen : 'recent', ...(v?.verdict?.verdict ? { tool_verdict: { verdict: v.verdict.verdict, fit: v.verdict.fit ?? null, at: v.created_at } } : {}) };
  }
  const words = text?.trim() || reason?.trim() || null;
  const rec = recId ? DB.db.prepare('SELECT * FROM recommendations WHERE id = ? AND book_id = ?').get(recId, bookId) : null;
  if (rec) {
    // The same outcome told again without new words keeps the reason she gave the first time.
    let prev = {}; try { prev = JSON.parse(rec.outcome || '{}') || {}; } catch {}
    const keep = rec.feedback === outcome && !words;
    recordOutcome(rec.id, { outcome, page: page ?? (keep ? prev.page ?? null : null), reason: keep ? prev.reason || null : words, rating });
  } else {
    const shelves = DB.listShelves();
    const name = outcome === 'finished' ? 'Finished' : 'Did not finish';
    const note = outcome === 'dropped' ? [page ? `stopped around page ${page}` : null, words].filter(Boolean).join(': ') || null : null;
    DB.addToShelf({ shelfId: shelves.find((s) => s.name === name).id, bookId, note, exclusiveStatus: true });
    if (outcome === 'dropped' && words) DB.setFact({ key: 'dnf_' + bookId, value: { note, page }, kind: 'trait', confidence: 0.7, source: 'feedback', note: 'Dropped a book' });
  }
  const id = DB.addDebrief({ bookId, recId: rec?.id || null, outcome, rating, page, answers, text: words });
  // The shelf item carries the structured verdict too, so the shelves page and the Reader DNA rebuild see it.
  const item = DB.shelfItemFor(bookId, outcome === 'finished' ? 'Finished' : 'Did not finish');
  if (item) DB.updateShelfItem(item.id, { my_rating: rating || null, my_verdict: { text: words, ...compactAnswers(answers), debrief_id: id } });
  linkHistory(book);
  // One fact per book, superseding older ones: the compact line the prompts read, visible and deletable on the profile page.
  const d = DB.listDebriefs({ bookId, limit: 1 })[0];
  DB.setFact({ key: 'after_' + bookId, value: { line: debriefLine(d), outcome, rating }, kind: 'trait', confidence: 0.9, source: 'feedback', note: `After reading: ${book.title}` });
  // Mirror into reading history so imports and debriefs count the same way in statistics.
  DB.addHistory({ bookId, title: book.title, author: book.author, myRating: rating, myReview: words, dateRead: outside ? dateFor(answers.read_when) : DB.now().slice(0, 10), status: outcome === 'finished' ? 'read' : 'dnf', tags: outside && Array.isArray(answers.read_as) ? answers.read_as : [], source: 'interview' });
  if (outside) DB.markHistoryWhen(book.title, book.author, answers.read_when);
  return { id, debrief: d };
}
function compactAnswers(a) {
  const lab = (qid, ids) => { const q = [...DEBRIEF, ...OUTSIDE].find((x) => x.id === qid); return (Array.isArray(ids) ? ids : ids ? [ids] : []).map((id) => q?.options?.find((o) => o.id === id)?.label || id); };
  const out = { worked: lab('worked', a.worked), bothered: lab('bothered', a.bothered), fit_mood: a.fit_mood || null, warning: a.warning || null, more_like: a.more_like || null };
  if (a.read_as?.length) out.read_as = lab('read_as', a.read_as);
  if (a.blame) out.blame = lab('blame', a.blame)[0];
  return out;
}

/** One more question written for this book from the closed answers, or ask=false when nothing is left to resolve. */
export async function debriefFollowup({ bookId, recId = null, outcome, answers = {}, text = null, rating = null, page = null }) {
  const book = DB.getBook(bookId);
  if (!book) throw new Error('no such book');
  const plan = debriefPlan({ bookId, recId, outcome });
  const given = plan.questions.filter((q) => q.type !== 'text').map((q) => {
    const ids = Array.isArray(answers[q.id]) ? answers[q.id] : answers[q.id] ? [answers[q.id]] : [];
    return `${q.text} -> ${ids.map((id) => q.options.find((o) => o.id === id)?.label || id).join(', ') || '(skipped)'}`;
  });
  const d = book.review_digest;
  const prompt = `BOOK: ${book.title} by ${book.author} (${book.year || '?'}, ${book.pages || '?'} pages). Genres: ${book.genres.slice(0, 6).join(', ')}.\nDESCRIPTION: ${(book.description || '').slice(0, 900)}\nREVIEW DIGEST: ${d ? JSON.stringify({ one_line: d.one_line, praise: d.praise, complaints: d.complaints, first_100_pages: d.first_100_pages, appeal: d.appeal }) : '(none)'}\n${plan.rec?.risk_for_you ? `THE TOOL'S NAMED RISK WHEN IT RECOMMENDED IT: ${plan.rec.risk_for_you}\n` : ''}\nOUTCOME: ${outcome}${rating ? `, rated ${rating}/5` : ''}${page ? `, stopped around page ${page}` : ''}\nCLOSED ANSWERS:\n${given.join('\n')}\nOWN WORDS: ${text?.trim() || '(none)'}\n\nWrite the one follow-up question, or set ask=false.`;
  const { data } = await ask({ system: DEBRIEF_FOLLOWUP_SYSTEM, prompt, schema: DEBRIEF_FOLLOWUP_SCHEMA, tier: DB.getSetting('tier_adaptive', 'smart'), effort: 'low' });
  if (!data.ask) return { ask: false, note: data.note_for_profile || null };
  return { ask: true, question: { id: 'followup', layer: 'debrief', type: 'multi', text: data.text, help: data.help || '', options: data.options.map((o, j) => ({ id: o.id || `o${j + 1}`, label: o.label, hint: '', appeal: o.hint || '' })) }, note: data.note_for_profile || null };
}

// ---------- a book she found herself (the library, a friend, a shop) ----------
// One door for every book that did not come from a report: find it, say where she is with it, answer a few questions
// chosen for that case. Everything lands where the rest of the tool already reads evidence (shelves, reading history,
// debriefs, profile facts), so such a book is never suggested again and counts in every later recommendation.
const fail = (status, message) => Object.assign(new Error(message), { status });
const lastName = (a = '') => (String(a).trim().split(/\s+/).pop() || '').toLowerCase();
// true / false when both authors are known, null when one is missing.
function sameAuthor(a, b) {
  if (!a || !b) return null;
  const x = String(a).toLowerCase(), y = String(b).toLowerCase();
  return x.includes(lastName(y)) || y.includes(lastName(x));
}
// Letters and digits only, accents folded, a "(Series, #1)" and a bare ": A Novel" dropped. The whole title counts: a sequel or
// another volume of the same series ("Foundation" / "Foundation and Empire") is a different book.
const fold = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ł/g, 'l').replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
const bare = (t) => fold(String(t || '').replace(/\(.*?\)/g, '').replace(/\s*[:\u2013\u2014-]\s*an?\s+(novel|novella|memoir|thriller|romance|mystery)\s*$/i, ''));
const sameTitle = (a, b) => { const x = bare(a), y = bare(b); return !!x && x === y; };
// Reading-history rows that are about this book: linked ones, and unlinked ones (an import, a trainer answer) with
// the same full title and no conflicting author.
function historyFor(book) {
  return DB.listHistory({ limit: 5000 }).filter((h) => (h.book_id ? h.book_id === book.id : sameTitle(h.title, book.title) && sameAuthor(h.author, book.author) !== false));
}
function linkHistory(book) { for (const h of historyFor(book)) if (!h.book_id) DB.linkHistoryBook(h.id, book.id); }
// When she read it, as a date the history can sort on: today, this year, or unknown (years ago).
function dateFor(when) { return when === 'older' ? null : when === 'this_year' ? String(new Date().getFullYear()) : DB.now().slice(0, 10); }
const WANT_SHELVES = ['Up next', 'Someday', 'Maybe'];
const OUTSIDE_SHELF = { finished: 'Finished', dropped: 'Did not finish', reading: 'Reading now', not_for_me: 'Not for me' };

/** What the tool already holds on a book, so the page can say "you already told me about this one" and not ask twice. */
export function knownAbout(bookId) {
  const book = DB.getBook(bookId);
  if (!book) throw fail(404, 'no such book');
  const shelves = DB.shelvesForBook(bookId);
  const debrief = DB.latestDebrief(bookId);
  const rec = DB.db.prepare(`SELECT r.id, r.session_id, r.feedback, r.created_at, r.fit FROM recommendations r JOIN sessions s ON s.id = r.session_id
                             WHERE r.book_id = ? AND r.slot NOT IN ('runner_up', 'exception') AND r.superseded_at IS NULL AND s.mode != 'gift' ORDER BY r.id DESC LIMIT 1`).get(bookId) || null;
  const history = historyFor(book).map((h) => ({ id: h.id, source: h.source, status: h.status, my_rating: h.my_rating, my_review: h.my_review, date_read: h.date_read }));
  const v = DB.latestVerdict(bookId);
  const finished = DB.shelfItemFor(bookId, 'Finished');
  const rated = history.find((h) => h.my_rating);
  // Where a rating, notes or a recorded reason would be lost if the book moved to another shelf.
  const held = shelves.find((s) => ['Finished', 'Did not finish'].includes(s.name) && (s.has_verdict || s.note || (rec && s.name === { finished: 'Finished', dropped: 'Did not finish' }[rec.feedback])))?.name || null;
  return {
    shelves, held,
    rating: finished?.my_rating || debrief?.rating || rated?.my_rating || null,
    debrief: debrief ? { id: debrief.id, outcome: debrief.outcome, rating: debrief.rating, created_at: debrief.created_at } : null,
    rec: rec ? { id: rec.id, session_id: rec.session_id, feedback: rec.feedback, created_at: rec.created_at, headline: (() => { try { return JSON.parse(rec.fit || '{}').headline || null; } catch { return null; } })() } : null,
    history,
    verdict: v?.verdict?.verdict ? { verdict: v.verdict.verdict, fit: v.verdict.fit ?? null, headline: v.verdict.headline || null, created_at: v.created_at } : null,
  };
}

// Review digests started in the background, so the question written for the book can use one without making her wait for it.
const digesting = new Map();
function ensureDigest(book) {
  if (!book?.reviews?.length || !DB.digestStale(book)) return null;
  if (!digesting.has(book.id)) digesting.set(book.id, digestBook(book).catch((e) => { console.error('[digest]', book.title, e.message); return null; }).finally(() => digesting.delete(book.id)));
  return digesting.get(book.id);
}

const slimBook = (b) => ({ id: b.id, title: b.title, author: b.author, year: b.year, pages: b.pages, cover: b.cover, description: (b.description || '').slice(0, 600), goodreads_id: b.goodreads_id, has_reviews: !!b.reviews?.length, review_digest: b.review_digest ? { one_line: b.review_digest.one_line } : null });

/** Search for a book to add: what is already in the app first, then Goodreads, then Open Library when Goodreads gives nothing. */
export async function outsideSearch(q) {
  q = String(q || '').trim().slice(0, 200);
  if (q.length < 2) return { results: [], goodreads: 'empty' };
  const words = fold(q).split(' ').filter((w) => w.length >= 2);
  const local = !words.length ? [] : DB.db.prepare('SELECT id, goodreads_id, ol_key, title, author, year, cover, rating, ratings_count FROM books').all()
    .filter((b) => { const hay = ` ${fold(`${b.title} ${b.author || ''}`)} `; return words.every((w) => hay.includes(` ${w}`)); })
    .sort((a, b) => (b.ratings_count || 0) - (a.ratings_count || 0)).slice(0, 4)
    .map((b) => ({ source: 'app', bookId: b.id, goodreadsId: b.goodreads_id, title: b.title, author: b.author, year: b.year, cover: b.cover, rating: b.rating, ratingsCount: b.ratings_count, shelves: DB.shelvesForBook(b.id).map((s) => s.name) }));
  // Open Library is asked at the same moment, so that the fallback costs no extra wait when Goodreads refuses.
  let goodreads = 'ok';
  const [gr, ol] = await Promise.all([
    // Two tries, not four: she is waiting, and Open Library is already on its way as the fallback.
    searchGoodreads(q, { limit: 6, patient: false, tries: 1 }).catch((e) => { goodreads = e.blocked ? 'blocked' : e.paused ? 'paused' : 'failed'; return []; }),
    searchOpenLibrary(q, { limit: 5 }).catch(() => []),
  ]);
  if (goodreads === 'ok' && !gr.length) goodreads = 'empty';
  const have = new Set(local.map((b) => String(b.goodreadsId || '')));
  const twin = (x, r) => sameTitle(x.title, r.title) && sameAuthor(x.author, r.author) !== false;
  // A book she added by hand has no Goodreads id yet: its Goodreads twin is the same book, shown once (as hers).
  const byHand = local.filter((b) => !b.goodreadsId);
  const results = [...local, ...gr.filter((r) => !have.has(String(r.goodreadsId)) && !byHand.some((b) => sameTitle(b.title, r.title) && sameAuthor(b.author, r.author) === true)).map((r) => ({ source: 'goodreads', ...r }))];
  if (!gr.length) {
    for (const r of ol) {
      if (!r.title || results.some((x) => twin(x, r))) continue;
      // Open Library searches full text; keep only books whose title and author carry the words she typed.
      const hay = ` ${fold(`${r.title} ${r.author || ''}`)} `;
      if (!words.every((w) => hay.includes(` ${w}`))) continue;
      results.push({ source: 'openlibrary', olKey: r.olKey, title: r.title, author: r.author, year: r.year, pages: r.pages, cover: r.cover ? r.cover.replace('-L.jpg', '-M.jpg') : null, rating: null, ratingsCount: null });
    }
  }
  return { results, goodreads };
}

// Open Library descriptions are Markdown with a source footer; the page shows plain text.
function plainText(s) {
  return String(s || '').split(/\n\s*-{3,}|\(\[source\]|\[source\]|\n\s*Contains:/i)[0]
    .replace(/\[([^\]]+)\]\((?:https?:\/\/[^)]*)\)/g, '$1').replace(/\[\d+\]:\s*https?:\/\/\S+/g, '').replace(/\*\*|__/g, '').replace(/(^|[\s(])\*(\S(?:[^*]*\S)?)\*(?=[\s.,;:!?)]|$)/g, '$1$2')
    .replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim().slice(0, 4000);
}

/** Bring the chosen book into the app (or find it there) and say what is already known about it. */
export async function outsideBook({ bookId = null, goodreadsId = null, manual = null }) {
  let book = null;
  if (bookId) book = DB.getBook(Number(bookId));
  else if (goodreadsId) {
    if (!/^\d{1,12}$/.test(String(goodreadsId))) throw fail(400, 'bad Goodreads id');
    book = await importGoodreadsBook(String(goodreadsId));
  } else if (manual) {
    const title = String(manual.title || '').trim().slice(0, 300), author = String(manual.author || '').trim().slice(0, 200) || null;
    if (!title) throw fail(400, 'A title is needed.');
    const olKey = /^\/works\/OL\d+W$/.test(manual.olKey || '') ? manual.olKey : null;
    const byKey = olKey ? DB.db.prepare('SELECT id FROM books WHERE ol_key = ?').get(olKey) : null;
    // The same book typed twice, or already in the app under this title, is one book.
    const same = byKey ? DB.getBook(byKey.id) : DB.db.prepare('SELECT id, title, author FROM books').all().find((b) => sameTitle(b.title, title) && sameAuthor(b.author, author) !== false && (author || !b.author));
    if (same) book = DB.getBook(same.id);
    else {
      const year = Number(manual.year) || null, pages = Number(manual.pages) || null;
      const cover = /^https:\/\/covers\.openlibrary\.org\//.test(manual.cover || '') ? manual.cover : null;
      let description = null, subjects = [];
      if (olKey) { try { const w = await fetchOpenLibraryWork(olKey); description = plainText(w.description) || null; subjects = (w.subjects || []).slice(0, 25); } catch {} }
      book = DB.getBook(DB.upsertBook({ title, author, year: year && year > 0 && year < 2200 ? year : null, pages: pages && pages > 0 && pages < 20000 ? pages : null, cover, olKey, description, subjects, url: olKey ? `https://openlibrary.org${olKey}` : null }));
    }
  }
  if (!book) throw fail(404, 'no such book');
  ensureDigest(book);
  return { book: slimBook(book), known: knownAbout(book.id) };
}

/** A book added by hand gets its Goodreads page later: the same book row takes the real data and reviews, and
 *  everything already said about it (shelves, debriefs, history) stays attached. */
export async function joinGoodreads(bookId, goodreadsId) {
  const book = DB.getBook(Number(bookId));
  if (!book) throw fail(404, 'no such book');
  if (book.goodreads_id) throw fail(400, 'This book already has its Goodreads page.');
  if (!/^\d{1,12}$/.test(String(goodreadsId || ''))) throw fail(400, 'bad Goodreads id');
  const other = DB.getBookByGoodreadsId(String(goodreadsId));
  if (other) throw fail(409, `That Goodreads page is already in your books as "${other.title}". Open that one from My books or the search.`);
  const full = await fetchGoodreadsBook(String(goodreadsId), { patient: false });
  // Goodreads may answer under another id than the one asked for (a merged edition): the page's own id is the one kept.
  const gid = String(full.goodreadsId || goodreadsId);
  const taken = DB.getBookByGoodreadsId(gid);
  if (taken) throw fail(409, `That Goodreads page is already in your books as "${taken.title}". Open that one from My books or the search.`);
  DB.db.prepare('UPDATE books SET goodreads_id = ? WHERE id = ?').run(gid, book.id);
  // Polish reviews fetched earlier stay beside the Goodreads ones, and the digest is rewritten from all of them.
  const polish = (book.reviews || []).filter((r) => r.source === 'lubimyczytac');
  DB.upsertBook({ ...full, reviews: [...(full.reviews || []), ...polish], goodreadsId: gid, olKey: book.ol_key || full.olKey });
  DB.db.prepare('UPDATE books SET digested_at = NULL WHERE id = ?').run(book.id);
  // What the tool worked out for this book before (the author ranking, a Polish page) stays with it.
  const kept = Object.fromEntries(['author_next', 'lubimyczytac'].filter((k) => book.extra?.[k]).map((k) => [k, book.extra[k]]));
  if (Object.keys(kept).length) DB.db.prepare('UPDATE books SET extra = ? WHERE id = ?').run(JSON.stringify({ ...(DB.getBook(book.id).extra || {}), ...kept }), book.id);
  const joined = DB.getBook(book.id);
  // Her own account in the history is keyed by title and author: keep it on the same row under the catalogue's spelling.
  DB.db.prepare("UPDATE OR IGNORE reading_history SET title = ?, author = ? WHERE book_id = ? AND source = 'interview'").run(joined.title, joined.author || '', book.id);
  ensureDigest(joined);
  return { ok: true, book: slimBook(joined) };
}

/** Where she is with a book she found herself. finished and dropped are followed by the questions (recordDebrief);
 *  the other three end here. A rating and words already given are kept unless she gives new ones. */
export function recordOutside({ bookId, status, rating = null, page = null, when = 'recent', drew = [], putOff = [], words = null, shelf = null, confirm = false }) {
  if (!OUTSIDE_STATUSES.includes(status)) throw fail(400, 'unknown status');
  const book = DB.getBook(Number(bookId));
  if (!book) throw fail(404, 'no such book');
  bookId = book.id;
  rating = [1, 2, 3, 4, 5].includes(Number(rating)) ? Number(rating) : null;
  page = Number(page) > 0 ? Math.round(Number(page)) : null;
  when = READ_WHEN.includes(when) ? when : 'recent';
  words = String(words || '').trim().slice(0, 1000) || null;
  const labels = (qid, ids) => { const q = OUTSIDE.find((x) => x.id === qid); return (Array.isArray(ids) ? ids : []).map((id) => q.options.find((o) => o.id === id)?.label).filter(Boolean); };
  const target = status === 'want' ? (WANT_SHELVES.includes(shelf) ? shelf : 'Up next') : OUTSIDE_SHELF[status];
  const known = knownAbout(bookId);
  // A rating and a debrief on Finished or Did not finish are deleted when the book leaves that shelf: only on purpose.
  if (known.held && known.held !== target && !confirm) throw fail(409, `This book is on ${known.held} with your rating or notes. Moving it deletes them.`);
  const shelfId = (name) => DB.listShelves().find((s) => s.name === name).id;
  // A note already on that shelf is hers and is kept. New words of her own are added to it; an automatic note
  // ("Found it myself…") is only written when there is none, and gives way to a newer one.
  const AUTO = /^(Found it myself|Looked at it myself|stopped around page \d+$)/;
  const put = (name, note = null, own = false) => {
    const old = DB.shelfItemFor(bookId, name)?.note || null;
    const next = !note ? null : !old || AUTO.test(old) ? (old && !own && !/^stopped/.test(note) ? null : note) : own && !old.includes(note) ? `${old} · ${note}`.slice(0, 1500) : null;
    DB.addToShelf({ shelfId: shelfId(name), bookId, note: next, exclusiveStatus: true });
    return DB.shelfItemFor(bookId, name);
  };
  // A pick from one of her own reports gets its outcome recorded as well, so the loop closer stops asking about it.
  const rec = known.rec;
  const recOpen = rec && !DB.RECORDED_OUTCOMES.includes(rec.feedback);
  linkHistory(book);
  if (status === 'finished' || status === 'dropped') {
    // The same outcome told again keeps what she said the first time; only a new rating is taken.
    if (rec && rec.feedback === status) { const item = DB.shelfItemFor(bookId, target) || put(target); if (item && rating) DB.updateShelfItem(item.id, { my_rating: rating }); }
    else if (rec) recordOutcome(rec.id, { outcome: status, page, rating, reason: null });
    else {
      const item = put(target, status === 'dropped' && page ? `stopped around page ${page}` : null, true);
      if (item && rating) DB.updateShelfItem(item.id, { my_rating: rating });
    }
    const prev = DB.interviewHistory(book.title, book.author);
    let tags = []; try { tags = JSON.parse(prev?.tags || '[]') || []; } catch {}
    DB.addHistory({ bookId, title: book.title, author: book.author, myRating: rating ?? prev?.my_rating ?? null, myReview: prev?.my_review || null, dateRead: dateFor(when), status: status === 'finished' ? 'read' : 'dnf', tags, source: 'interview' });
    DB.markHistoryWhen(book.title, book.author, when);
  } else if (status === 'reading') {
    const item = put(target);
    if (item && page) DB.updateShelfItem(item.id, { page });
    if (recOpen) DB.setRecommendationFeedback(rec.id, 'started', null);
  } else if (status === 'want') {
    const d = labels('drew', drew);
    const note = [`Found it myself${d.length ? ', drawn by ' + d.join(', ').toLowerCase() : ''}`, words].filter(Boolean).join(': ');
    if (recOpen && target === 'Up next') DB.placeRecommendation(rec.id, 'up_next');
    else if (recOpen && target === 'Maybe') DB.placeRecommendation(rec.id, 'maybe');
    else if (recOpen) DB.setRecommendationFeedback(rec.id, 'later', words);
    put(target, note, !!words);
  } else {
    const p = labels('put_off', putOff);
    const reason = [p.length ? 'Put off by ' + p.join(', ').toLowerCase() : null, words].filter(Boolean).join(': ') || null;
    if (recOpen) recordOutcome(rec.id, { outcome: 'not_interested', reason });
    else {
      put(target, reason ? `Looked at it myself. ${reason}` : 'Looked at it myself: not for me', !!reason);
      if (reason) DB.setFact({ key: 'rejected_' + bookId, value: { note: reason }, kind: 'trait', confidence: 0.6, source: 'feedback', note: `Put it back: ${book.title}` });
    }
  }
  return { ok: true, shelf: target, next: ['finished', 'dropped'].includes(status) ? 'questions' : 'done', known: knownAbout(bookId) };
}

// What the tool knows about her, compactly, for the two calls below. The book in question is left out of "other books".
function readerCompact(exceptBookId) {
  const facts = {};
  for (const [k, v] of Object.entries(traitProfile())) {
    if (/^(after_|rejected_|dnf_|anchors_completed|questions_next_time|reader_dna)/.test(k)) continue;
    facts[k] = v.value?.labels || v.value?.text || v.value;
  }
  const seen = new Set();
  const others = DB.listDebriefs({ limit: 80 }).filter((d) => d.book_id !== exceptBookId && !seen.has(d.book_id) && seen.add(d.book_id)).slice(0, 15).map(debriefLine);
  const hist = historyDigest(60);
  const fu = earlierFollowups(null, 15);
  return {
    reader_dna: readerDna(), stated_taste_and_inferred_patterns: facts,
    what_she_said_after_other_books: others.length ? others : undefined, patterns_across_those: debriefPatterns().sentences,
    appeal_fingerprint: fingerprintCompact() || undefined,
    books_she_loved: hist.loved, books_she_disliked: hist.disliked, books_she_dropped: hist.dnf,
    say_versus_do: sayVsDo().sentences.slice(0, 6), earlier_follow_ups: fu.length ? fu : undefined,
  };
}
const bookBlock = (book) => {
  const d = book.review_digest;
  return `BOOK: ${book.title} by ${book.author || 'unknown author'} (${book.year || '?'}, ${book.pages || '?'} pages). Genres: ${(book.genres || []).slice(0, 6).join(', ') || '(not known)'}.\nDESCRIPTION: ${(book.description || '(none)').slice(0, 900)}\nREVIEW DIGEST: ${d ? JSON.stringify({ one_line: d.one_line, praise: d.praise, complaints: d.complaints, first_100_pages: d.first_100_pages, who_loves_it: d.who_loves_it, who_should_skip: d.who_should_skip, appeal: d.appeal }) : '(no reader reviews on file: use only what you reliably know about this book, and ask nothing that depends on details you are unsure of)'}`;
};
const WHEN_WORDS = { recent: 'recently', this_year: 'earlier this year', older: 'years ago (she answers from memory)' };

/** One question written for this book from her whole profile, or ask=false. Waits a little for a digest still being written. */
export async function outsideFollowup({ bookId, outcome, answers = {}, text = null, rating = null, page = null, when = 'recent' }) {
  let book = DB.getBook(Number(bookId));
  if (!book) throw fail(404, 'no such book');
  const pending = ensureDigest(book);
  if (pending) { await Promise.race([pending, new Promise((r) => setTimeout(r, 25_000))]); book = DB.getBook(book.id); }
  const plan = debriefPlan({ bookId: book.id, outcome, outside: { rating, when } });
  const given = plan.questions.filter((q) => q.type !== 'text').map((q) => {
    const ids = Array.isArray(answers[q.id]) ? answers[q.id] : answers[q.id] ? [answers[q.id]] : [];
    return `${q.text} -> ${ids.map((id) => q.options.find((o) => o.id === id)?.label || id).join(', ') || '(skipped)'}${answers[q.id + '_text'] ? ` | own words: ${String(answers[q.id + '_text']).slice(0, 300)}` : ''}`;
  });
  const prompt = `WHAT YOU KNOW ABOUT HER (JSON):\n${JSON.stringify(readerCompact(book.id), null, 1)}\n\n${bookBlock(book)}\n\nHOW IT WENT: ${outcome}${rating ? `, rated ${rating}/5` : ''}${page ? `, stopped around page ${page}` : ''}. She read it ${WHEN_WORDS[when] || WHEN_WORDS.recent}.\nCLOSED ANSWERS:\n${given.join('\n')}\nOWN WORDS: ${String(text || '').trim().slice(0, 600) || '(none)'}\n\nWrite the one question, or set ask=false.`;
  const { data } = await ask({ system: OUTSIDE_FOLLOWUP_SYSTEM, prompt, schema: DEBRIEF_FOLLOWUP_SCHEMA, tier: DB.getSetting('tier_adaptive', 'smart'), effort: 'low', timeoutMs: 90_000 });
  if (!data.ask || !(data.options || []).length) return { ask: false };
  return { ask: true, question: { id: 'followup', layer: 'debrief', type: 'multi', text: data.text, help: data.help || '', options: data.options.slice(0, 5).map((o, j) => ({ id: `o${j + 1}`, label: o.label, hint: '', appeal: o.hint || '' })) } };
}

/** What this one book changes in the picture of her, written after she has answered. Kept on the debrief; it is read
 *  as evidence by later prompts only once she has said it is right. */
const insightJobs = new Map();
export async function outsideInsight(debriefId, { force = false } = {}) {
  const d = DB.getDebrief(Number(debriefId));
  if (!d) throw fail(404, 'no such debrief');
  if (d.answers.insight?.takeaway && !force) return d.answers.insight;
  if (insightJobs.has(d.id)) return insightJobs.get(d.id);
  const job = (async () => {
    const book = DB.getBook(d.book_id);
    const prompt = `WHAT YOU KNOW ABOUT HER (JSON):\n${JSON.stringify(readerCompact(book.id), null, 1)}\n\n${bookBlock(book)}\n\nWHAT SHE TOLD YOU ABOUT IT:\n${debriefLine({ ...d, answers: { ...d.answers, insight: undefined } })}\n\nWrite what this book changes in your picture of her.`;
    const { data } = await ask({ system: OUTSIDE_INSIGHT_SYSTEM, prompt, schema: OUTSIDE_INSIGHT_SCHEMA, tier: DB.getSetting('tier_adaptive', 'smart'), effort: 'low', timeoutMs: 120_000 });
    const insight = { takeaway: data.takeaway, fits: data.fits || '', surprise: data.surprise || '', next_time: data.next_time || '', weight: data.weight, at: DB.now(), confirmed: null };
    // Read the row again: she may have answered something else while the model was writing.
    const fresh = DB.getDebrief(d.id);
    if (!fresh) throw fail(404, 'no such debrief');
    DB.updateDebriefAnswers(d.id, { ...fresh.answers, insight });
    return insight;
  })().finally(() => insightJobs.delete(d.id));
  insightJobs.set(d.id, job);
  return job;
}
/** "That is right" makes the reading part of the evidence; "not quite" keeps it out for good. */
export function confirmInsight(debriefId, ok) {
  const d = DB.getDebrief(Number(debriefId));
  if (!d?.answers?.insight?.takeaway) throw fail(404, 'nothing to confirm');
  const answers = { ...d.answers, insight: { ...d.answers.insight, confirmed: !!ok } };
  DB.updateDebriefAnswers(d.id, answers);
  // The profile fact carries the same line the prompts read; refresh it when this is the book's current debrief.
  const latest = DB.latestDebrief(d.book_id);
  if (latest?.id === d.id && DB.getFacts({ kind: 'trait' }).some((f) => f.key === 'after_' + d.book_id)) DB.setFact({ key: 'after_' + d.book_id, value: { line: debriefLine(latest), outcome: d.outcome, rating: d.rating }, kind: 'trait', confidence: 0.9, source: 'feedback', note: `After reading: ${d.title}` });
  return { ok: true, insight: answers.insight };
}

// ---------- periodic report ----------
export function reportStats(period = 'quarter') {
  const days = period === 'year' ? 365 : period === 'month' ? 30 : 90;
  const from = new Date(Date.now() - days * 864e5).toISOString();
  const rows = DB.outcomeRows().filter((r) => r.mode !== 'gift');
  const inP = rows.filter((r) => r.created_at >= from);
  const count = (arr, f) => arr.filter(f).length;
  const bySlot = {};
  for (const r of inP) { const g = (bySlot[(r.slot || '').replace(/_/g, ' ')] ||= { picks: 0, finished: 0, dropped: 0 }); g.picks++; if (r.feedback === 'finished') g.finished++; if (r.feedback === 'dropped') g.dropped++; }
  const conf = (arr) => arr.length ? +(arr.reduce((a, r) => a + (r.fit?.confidence || 0), 0) / arr.length).toFixed(2) : null;
  const moods = DB.moodLog(500);
  const dist = (arr, k) => counter(arr.flatMap((m) => String(m[k] || '').split(' + ')).filter(Boolean)).slice(0, 4).map(([v, n]) => `${v} ×${n}`);
  const recentMoods = moods.filter((m) => m.at >= from), earlier = moods.filter((m) => m.at < from);
  const history = DB.listHistory({ limit: 5000 }).filter((h) => (h.date_read || (/"read_when":"older"/.test(h.raw || '') ? '' : h.imported_at)) >= from);
  const verdicts = DB.recentVerdicts(200).filter((v) => v.created_at >= from);
  const notes = DB.listNotes({ limit: 500 }).filter((n) => n.created_at >= from);
  return {
    period, from: from.slice(0, 10), days,
    recommendations: { picks: inP.length, finished: count(inP, (r) => r.feedback === 'finished'), dropped: count(inP, (r) => r.feedback === 'dropped'), later: count(inP, (r) => ['later', 'saved', 'maybe'].includes(r.feedback)), rejected: count(inP, (r) => r.feedback === 'not_for_me'), untold: count(inP, (r) => !r.feedback) },
    by_slot: bySlot,
    drop_reasons: inP.filter((r) => r.feedback === 'dropped').map((r) => `${r.title}: ${r.feedback_note || r.outcome?.reason || 'no reason given'}`),
    finished_titles: inP.filter((r) => r.feedback === 'finished').map((r) => `${r.title}${r.outcome?.rating ? ' (' + r.outcome.rating + '/5)' : ''}`),
    calibration: { confidence_when_finished: conf(inP.filter((r) => r.feedback === 'finished')), confidence_when_dropped: conf(inP.filter((r) => r.feedback === 'dropped')) },
    moods: { checkins: recentMoods.length, mood_now: dist(recentMoods, 'mood'), need_now: dist(recentMoods, 'need'), mood_before: dist(earlier, 'mood'), need_before: dist(earlier, 'need') },
    history_added: history.length, verdicts: verdicts.length, notes: notes.length,
    say_vs_do: sayVsDo().sentences.slice(0, 6),
  };
}
export async function writeReport(period = 'quarter') {
  const stats = reportStats(period);
  const key = `report_${period}_${new Date().toISOString().slice(0, 10)}`;
  const cached = DB.getSetting(key);
  if (cached) return { stats, narrative: JSON.parse(cached), cached: true };
  const prompt = `STATISTICS (JSON):\n${JSON.stringify(stats, null, 1)}\n\nREADER DNA:\n${readerDna() || '(none)'}\n\nFINGERPRINT:\n${JSON.stringify(fingerprintCompact() || '(not enough evidence)')}\n\nWrite the ${period} report.`;
  const { data } = await ask({ system: REPORT_SYSTEM, prompt, schema: REPORT_SCHEMA, tier: DB.getSetting('tier_reflect', 'best'), effort: 'medium' });
  DB.setSetting(key, JSON.stringify(data));
  return { stats, narrative: data, cached: false };
}

// ---------- enrich imported history with real data ----------
export const historyJob = { running: false, done: 0, total: 0, log: [], startedAt: null };
export async function enrichHistory({ limit = 20 } = {}) {
  if (historyJob.running) return historyJob;
  const rows = DB.listHistory({ limit: 5000 }).filter((h) => !h.book_id);
  const prio = (h) => (h.my_rating === 5 ? 0 : h.my_rating && h.my_rating <= 2 ? 1 : h.status === 'dnf' ? 2 : h.my_rating === 4 ? 3 : h.my_rating === 1 ? 1 : 9);
  const todo = rows.filter((h) => prio(h) < 9).sort((a, b) => prio(a) - prio(b)).slice(0, limit);
  Object.assign(historyJob, { running: true, done: 0, total: todo.length, log: [], startedAt: DB.now() });
  (async () => {
    for (const h of todo) {
      try {
        const book = await enrichCandidate({ title: h.title, author: h.author || '', search_query: `${h.title} ${h.author || ''}` });
        if (book) {
          DB.linkHistoryBook(h.id, book.id);
          if (DB.digestStale(book)) await digestBook(book);
          historyJob.log.push(`Linked: ${h.title}`);
        } else historyJob.log.push(`Not found: ${h.title}`);
      } catch (e) { historyJob.log.push(`Failed: ${h.title}: ${e.message}`); }
      historyJob.done++;
      await new Promise((r) => setTimeout(r, 1500 + Math.random() * 1500)); // polite to Goodreads
    }
    historyJob.running = false;
  })();
  return historyJob;
}

// ---------- which book by this author next ----------
export async function authorNext(bookId, { force = false } = {}) {
  const book = DB.getBook(bookId);
  if (!book) throw new Error('no such book');
  if (!force && book.extra?.author_next) return book.extra.author_next;
  const relation = [];
  const h = DB.db.prepare('SELECT my_rating, status FROM reading_history WHERE book_id = ?').get(bookId);
  if (h) relation.push(`history: ${h.status}${h.my_rating ? ', rated ' + h.my_rating + '/5' : ''}`);
  for (const s of DB.shelvesForBook(bookId)) relation.push(`shelf: ${s.name}`);
  const o = DB.db.prepare('SELECT feedback, feedback_note FROM recommendations WHERE book_id = ? AND feedback IS NOT NULL ORDER BY id DESC LIMIT 1').get(bookId);
  if (o) relation.push(`recommendation outcome: ${o.feedback}${o.feedback_note ? ' (' + o.feedback_note + ')' : ''}`);
  const byAuthor = DB.db.prepare('SELECT title FROM reading_history WHERE lower(author) = lower(?)').all(book.author || '').map((r) => r.title);
  const prompt = `BOOK: ${book.title} by ${book.author || 'unknown author'} (${book.year || '?'}). ${book.genres.slice(0, 6).join(', ')}.\nDigest: ${JSON.stringify(book.review_digest?.one_line || '')}\nREADER'S RELATION TO IT: ${relation.join('; ') || 'none recorded'}\nALREADY READ BY THIS AUTHOR: ${byAuthor.join('; ') || '(nothing recorded)'}\n\nREADER DNA:\n${readerDna() || '(none)'}\nTRAITS (compact): ${JSON.stringify(Object.fromEntries(Object.entries(traitProfile()).filter(([k]) => ['loved_books', 'abandoned_books', 'dealbreakers', 'turnoffs', 'prose_baseline', 'pace_baseline', 'doorway'].includes(k)).map(([k, v]) => [k, v.value?.labels || v.value?.text || v.value])))}\n\nRank the author's other books for this reader.`;
  const { data } = await ask({ system: AUTHOR_NEXT_SYSTEM, prompt, schema: AUTHOR_NEXT_SCHEMA, tier: DB.getSetting('tier_verdict', 'best'), effort: 'medium' });
  const result = { at: DB.now(), ...data };
  DB.db.prepare('UPDATE books SET extra = ? WHERE id = ?').run(JSON.stringify({ ...(book.extra || {}), author_next: result }), bookId);
  return result;
}

export { historyDigest };

// ---------- taste trainer: learn from reactions to books she already knows ----------
const TRAINER_AS = { treat: 'a treat, a guilty pleasure', comfort: 'a comfort read', serious: 'a serious read', thrill: 'a thrill' };
function trainerSeen() { try { return JSON.parse(DB.getSetting('trainer_seen', '[]')) || []; } catch { return []; } }
/** A fresh set of well-known books to react to, with covers from Open Library where it has them. */
export async function trainerList(n = 18) {
  const seen = trainerSeen();
  const known = DB.knownBooks().keys.map((k) => `${k.title}${k.author ? ' - ' + k.author : ''}`);
  const t = traitProfile(); const pick = (k) => t[k]?.value?.text || (t[k]?.value?.labels || []).join(', ') || undefined;
  const reader = {
    reader_dna: readerDna(), loved: pick('loved_books'), abandoned: pick('abandoned_books'), genres_reached_for: pick('genres_love'), genres_avoided: pick('genres_avoid'),
    languages: pick('languages'), film_and_series_taste: pick('proxies'), recent_wishes: DB.recentAnswers('wish_now', 8).map((a) => a.free_text).filter(Boolean),
    already_answered_in_the_trainer: listTrainer().slice(0, 60).map((h) => `${h.title}: ${h.my_review || ''}`),
  };
  const { data } = await ask({ system: TRAINER_SYSTEM, schema: TRAINER_SCHEMA, tier: DB.getSetting('tier_adaptive', 'smart'), effort: 'low',
    prompt: `READER (JSON):\n${JSON.stringify(reader, null, 1)}\n\nLEAVE OUT (she has read, saved or been shown these, or was already asked about them):\n${[...new Set([...known, ...seen])].slice(0, 500).join('\n') || '(nothing)'}\n\nChoose ${n} books for her to react to.` });
  const books = (data.books || []).slice(0, n);
  await Promise.all(books.map(async (b) => {
    try { const ol = (await searchOpenLibrary(`${b.title} ${b.author}`, { limit: 1 }))[0]; if (ol?.cover) b.cover = ol.cover.replace('-L.jpg', '-M.jpg'); } catch {}
  }));
  DB.setSetting('trainer_seen', JSON.stringify([...new Set([...seen, ...books.map((b) => `${b.title} - ${b.author}`)])].slice(-600)));
  return books;
}
/** verdict: loved | fine | hated | unread. as (for loved/fine): treat | comfort | serious | thrill. */
export function trainerAnswer({ title, author = '', verdict, as = null }) {
  if (!title) throw new Error('no title');
  if (verdict === 'unread') { DB.db.prepare("DELETE FROM reading_history WHERE title = ? AND author = ? AND source = 'trainer'").run(title, author || ''); return { ok: true }; }
  const rating = { loved: 5, fine: 3, hated: 1 }[verdict];
  if (!rating) throw new Error('unknown answer');
  const how = TRAINER_AS[as] ? ` as ${TRAINER_AS[as]}` : '';
  const review = verdict === 'loved' ? `Loved it${how}. (Answered in the taste trainer.)` : verdict === 'fine' ? `It was fine${how}, nothing more. (Answered in the taste trainer.)` : 'Disliked it. (Answered in the taste trainer.)';
  DB.addHistory({ title, author, myRating: rating, myReview: review, status: 'read', tags: as ? [as] : [], source: 'trainer' });
  return { ok: true };
}
export function listTrainer() { return DB.listHistory({ limit: 5000 }).filter((h) => h.source === 'trainer'); }
