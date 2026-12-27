// Run with: npm test   (node --test; no LLM calls, no network; uses a throwaway database)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, mkdtempSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';

const DIR = dirname(fileURLToPath(import.meta.url));
process.env.BOOKFINDER_DB = join(mkdtempSync(join(tmpdir(), 'bookfinder-test-')), 'test.db');

const { parseGoodreadsBook, parseGoodreadsSearch } = await import('../src/sources/goodreads.js');
const { parseLubimyczytacBook, parseLubimyczytacSearch } = await import('../src/sources/lubimyczytac.js');
const { parseCsv, importHistoryCsv } = await import('../src/pipeline/reflect.js');
const DB = await import('../src/db.js');
const { recordOutcome } = await import('../src/pipeline/insights.js');
const { sayVsDo, fingerprint } = await import('../src/pipeline/evidence.js');
const { exportAll, importAll } = await import('../src/ops.js');
const { titleMatch, applySecondOpinion, isKnown, mustsAreWishes } = await import('../src/pipeline/recommend.js');

const fx = (f) => join(DIR, 'fixtures', f);

test('Goodreads book page parses title, stats, genres and reviews', { skip: !existsSync(fx('goodreads-book.html')) && 'no fixture' }, async () => {
  const b = await parseGoodreadsBook(readFileSync(fx('goodreads-book.html'), 'utf8'), '50202953');
  assert.equal(b.title, 'Piranesi');
  assert.match(b.author, /Clarke/);
  assert.ok(b.ratingsCount > 100000);
  assert.ok(Array.isArray(b.ratingDist) && b.ratingDist.length === 5);
  assert.ok(b.genres.length >= 3);
  assert.ok(b.reviews.length >= 3 && b.reviews[0].text.length > 50);
  assert.ok(b.reviews.every((r, i, a) => i === 0 || a[i - 1].likes >= r.likes), 'reviews sorted by likes');
});

test('Goodreads search rows parse', { skip: !existsSync(fx('goodreads-search.html')) && 'no fixture' }, () => {
  const rows = parseGoodreadsSearch(readFileSync(fx('goodreads-search.html'), 'utf8'));
  assert.ok(rows.length >= 1);
  assert.match(rows[0].title, /Piranesi/);
  assert.ok(/^\d+$/.test(rows[0].goodreadsId));
});

test('lubimyczytac search cards and book page parse', { skip: !existsSync(fx('lubimyczytac-book.html')) && 'no fixture' }, () => {
  const hits = parseLubimyczytacSearch(readFileSync(fx('lubimyczytac-search.html'), 'utf8'));
  assert.ok(hits.length >= 1 && hits[0].url.startsWith('https://lubimyczytac.pl/'));
  const b = parseLubimyczytacBook(readFileSync(fx('lubimyczytac-book.html'), 'utf8'), 'https://lubimyczytac.pl/ksiazka/5249583/okruchy-dnia');
  assert.equal(b.title, 'Okruchy dnia');
  assert.ok(b.rating10 > 5 && b.rating10 <= 10);
  assert.equal(b.translator, 'Jan Rybicki');
  assert.ok(b.reviews.length >= 1);
  assert.equal(b.audiobook, true);
});

test('CSV parser handles quotes, commas and CRLF', () => {
  const rows = parseCsv('Title,Author,Rating\r\n"Stoner, a novel","Williams, John",5\r\n"He said ""hi""",X,\r\n');
  assert.equal(rows.length, 2);
  assert.equal(rows[0].Title, 'Stoner, a novel');
  assert.equal(rows[0].Author, 'Williams, John');
  assert.equal(rows[1].Title, 'He said "hi"');
});

test('Goodreads export import detects source, status and strips series suffix', () => {
  const csv = 'Title,Author,My Rating,Exclusive Shelf,Bookshelves,Date Read,My Review\n"Piranesi (Arcana #1)",Susanna Clarke,5,read,favorites,2024/03/02,Strange and calm\nDune,Frank Herbert,0,to-read,"dnf, abandoned",,\n';
  const r = importHistoryCsv(csv);
  assert.equal(r.source, 'goodreads_csv');
  assert.equal(r.imported, 2);
  const rows = DB.listHistory();
  const p = rows.find((x) => x.title === 'Piranesi');
  assert.ok(p && p.my_rating === 5 && p.status === 'read' && p.date_read === '2024-03-02');
  assert.equal(rows.find((x) => x.title === 'Dune').status, 'to-read');
});

test('profile facts supersede rather than overwrite', () => {
  DB.setFact({ key: 'pace_baseline', value: { labels: ['Fast'] }, kind: 'trait' });
  DB.setFact({ key: 'pace_baseline', value: { labels: ['Leisurely'] }, kind: 'trait' });
  const active = DB.getFacts({ kind: 'trait' }).filter((f) => f.key === 'pace_baseline');
  assert.equal(active.length, 1);
  assert.deepEqual(active[0].value.labels, ['Leisurely']);
  assert.equal(DB.factHistory('pace_baseline').length, 2);
});

test('system shelves are exclusive; custom shelves are not', () => {
  const id = DB.upsertBook({ goodreadsId: '1', title: 'Book One', author: 'A. Author', reviews: [{ text: 'x', likes: 1 }] });
  const shelves = DB.listShelves(); const by = (n) => shelves.find((s) => s.name === n).id;
  DB.addToShelf({ shelfId: by('Up next'), bookId: id, exclusiveStatus: true });
  DB.addToShelf({ shelfId: by('Finished'), bookId: id, exclusiveStatus: true });
  const custom = DB.createShelf('Beach');
  DB.addToShelf({ shelfId: custom, bookId: id });
  const names = DB.shelvesForBook(id).map((s) => s.name).sort();
  assert.deepEqual(names, ['Beach', 'Finished']);
});

test('loop closer: outcomes shelve the book, write facts and feed say-versus-do and the fingerprint', () => {
  const sid = DB.createSession('full');
  const q = { text: 'How are you?', options: [{ id: 'stressed', label: 'Stressed' }] };
  DB.addAnswer({ sessionId: sid, qId: 'mood_now', layer: 'checkin', question: q.text, options: q.options, answer: 'stressed' });
  DB.addAnswer({ sessionId: sid, qId: 'need_now', layer: 'checkin', question: 'Need?', options: [{ id: 'comfort', label: 'Comfort me' }], answer: 'comfort' });
  const digest = { one_line: 'x', appeal: { pace: 'leisurely paced', tone: ['quiet'], style: ['spare'], moods: ['reflective'], demand: 2 } };
  const b1 = DB.upsertBook({ goodreadsId: '11', title: 'Quiet One', author: 'Q', pages: 200, reviews: [{ text: 'a', likes: 0 }] }); DB.setReviewDigest(b1, digest);
  const b2 = DB.upsertBook({ goodreadsId: '12', title: 'Quiet Two', author: 'Q', pages: 500, reviews: [{ text: 'a', likes: 0 }] }); DB.setReviewDigest(b2, { ...digest, appeal: { ...digest.appeal, pace: 'fast-paced' } });
  const r1 = DB.addRecommendation({ sessionId: sid, bookId: b1, rank: 1, slot: 'safe_bet', fit: { kind: 'pick', confidence: 0.8 } });
  const r2 = DB.addRecommendation({ sessionId: sid, bookId: b2, rank: 2, slot: 'stretch', fit: { kind: 'pick', confidence: 0.5 } });
  // Untouched picks are asked about for three weeks, then lapse quietly.
  DB.db.prepare("UPDATE recommendations SET created_at = '2020-01-01T00:00:00.000Z'").run();
  assert.equal(DB.pendingFollowups().length, 0, 'old untouched picks are no longer asked about');
  DB.db.prepare('UPDATE recommendations SET created_at = ?').run(new Date(Date.now() - 3 * 864e5).toISOString());
  assert.equal(DB.pendingFollowups().length, 2);
  recordOutcome(r1, { outcome: 'finished', rating: 5, reason: 'lovely' });
  recordOutcome(r2, { outcome: 'dropped', page: 60, reason: 'too fast' });
  assert.equal(DB.pendingFollowups().length, 0);
  assert.deepEqual(DB.shelvesForBook(b1).map((s) => s.name), ['Finished']);
  assert.deepEqual(DB.shelvesForBook(b2).map((s) => s.name), ['Did not finish']);
  assert.ok(DB.getFacts({ kind: 'trait' }).some((f) => f.key === 'dnf_' + b2));
  const svd = sayVsDo();
  assert.equal(svd.told, 2);
  assert.ok(svd.need['Comfort me'].finished === 1 && svd.need['Comfort me'].dropped === 1);
  const fp = fingerprint();
  const quiet = fp.rows.find((r) => r.tag === 'quiet');
  assert.ok(quiet && quiet.n === 2 && quiet.finished === 1 && quiet.dnf === 1);
});

test('after-reading debrief: plan branches on outcome and risk, save shelves and feeds context, fingerprint and past picks', async () => {
  const { debriefPlan, recordDebrief } = await import('../src/pipeline/insights.js');
  const { fullContext } = await import('../src/pipeline/context.js');
  const { debriefPatterns } = await import('../src/pipeline/evidence.js');
  const sid = DB.createSession('full');
  const digest = { one_line: 'z', appeal: { pace: 'intensifying', tone: ['haunting'], style: ['lyrical'], moods: ['dark'], demand: 3 } };
  const b3 = DB.upsertBook({ goodreadsId: '13', title: 'Haunted Three', author: 'H', pages: 300, description: 'A house remembers.', reviews: [{ text: 'a', likes: 0 }] }); DB.setReviewDigest(b3, digest);
  const b4 = DB.upsertBook({ goodreadsId: '14', title: 'Haunted Four', author: 'H', pages: 310, reviews: [{ text: 'a', likes: 0 }] }); DB.setReviewDigest(b4, digest);
  const r3 = DB.addRecommendation({ sessionId: sid, bookId: b3, rank: 1, slot: 'stretch', fit: { kind: 'pick', headline: 'A slow burn', risk_for_you: 'The first 80 pages are quiet', why_now: 'because' } });
  DB.updateSession(sid, { status: 'recommended', brief: { reader_now: 'Tired, wants company.' } });
  // Plan: a pick carries the tool's named risk; a book with no pick does not; dropped rewords the questions.
  const plan = debriefPlan({ bookId: b3, recId: r3, outcome: 'finished' });
  assert.ok(plan.questions.some((q) => q.id === 'warning' && q.help.includes('first 80 pages')));
  assert.equal(plan.rec.risk_for_you, 'The first 80 pages are quiet');
  const plan4 = debriefPlan({ bookId: b4, outcome: 'dropped' });
  assert.ok(!plan4.questions.some((q) => q.id === 'warning'));
  assert.match(plan4.questions.find((q) => q.id === 'bothered').text, /stop/);
  // The follow-up screen carries what the book was.
  DB.db.prepare('UPDATE recommendations SET created_at = ? WHERE id = ?').run(new Date(Date.now() - 3 * 864e5).toISOString(), r3);
  const fu = DB.pendingFollowups().find((x) => x.id === r3);
  assert.ok(fu && fu.description === 'A house remembers.' && fu.review_digest.one_line === 'z' && fu.fit.why_now === 'because');
  // Save a debrief for the pick: outcome recorded, shelved, verdict on the shelf item, fact, history, context.
  recordDebrief({ bookId: b3, recId: r3, outcome: 'finished', rating: 4, answers: { worked: ['atmosphere', 'voice'], bothered: ['slow_start'], fit_mood: 'exactly', warning: 'exactly', more_like: 'feeling' }, text: 'the house was the character' });
  assert.equal(DB.db.prepare('SELECT feedback FROM recommendations WHERE id = ?').get(r3).feedback, 'finished');
  assert.deepEqual(DB.shelvesForBook(b3).map((s) => s.name), ['Finished']);
  const item = DB.shelfItemFor(b3, 'Finished');
  assert.equal(item.my_rating, 4);
  assert.ok(JSON.parse(item.my_verdict).worked.includes('The atmosphere'));
  assert.ok(DB.getFacts({ kind: 'trait' }).some((f) => f.key === 'after_' + b3 && f.value.line.includes('bothered: Slow start')));
  assert.ok(DB.listHistory().some((h) => h.book_id === b3 && h.my_rating === 4 && h.source === 'interview'));
  // A debrief without a pick shelves the book directly and writes the dnf fact.
  recordDebrief({ bookId: b4, outcome: 'dropped', page: 90, answers: { bothered: ['slow_start', 'characters'], fit_mood: 'wrong_book' }, text: 'nobody to care about' });
  assert.deepEqual(DB.shelvesForBook(b4).map((s) => s.name), ['Did not finish']);
  assert.ok(DB.getFacts({ kind: 'trait' }).some((f) => f.key === 'dnf_' + b4));
  const ctx = fullContext(null);
  assert.equal(ctx.after_reading.books.length, 2);
  assert.match(ctx.after_reading.books[0], /Haunted Four.*dropped around page 90/);
  const pat = debriefPatterns();
  assert.equal(pat.n, 2);
  assert.ok(pat.sentences.some((s) => /slow start \(2 of 2\)/.test(s)), pat.sentences.join(' | '));
  const fp = fingerprint();
  const haunting = fp.rows.find((r) => r.tag === 'haunting');
  assert.ok(haunting && haunting.finished === 1 && haunting.dnf === 1);
  // A second debrief of the same book wins over the first in the fingerprint's signal set.
  recordDebrief({ bookId: b3, recId: r3, outcome: 'dropped', page: 20, answers: {}, text: 'changed my mind' });
  assert.ok(DB.signalBooks().find((s) => s.book_id === b3).dnf);
  // Past picks lists the session with its picks and the debrief flag.
  const pastList = DB.listSessionsWithPicks();
  const s = pastList.find((x) => x.id === sid);
  assert.ok(s && s.reader_now === 'Tired, wants company.' && s.picks[0].debrief_id && s.picks[0].feedback === 'dropped');
  assert.ok(DB.readingNow().every((x) => x.book_id !== b3));
});

test('abandoned sessions without answers are pruned; answered ones are kept', () => {
  const empty = DB.createSession('quick');
  const kept = DB.createSession('quick');
  DB.addAnswer({ sessionId: kept, qId: 'mood_now', layer: 'checkin', question: 'How are you?', options: [], answer: 'flat' });
  DB.db.prepare("UPDATE sessions SET started_at = '2026-01-01T00:00:00.000Z' WHERE id IN (?, ?)").run(empty, kept);
  const fresh = DB.createSession('quick');
  assert.ok(DB.pruneEmptySessions(10) >= 1);
  assert.equal(DB.getSession(empty), null);
  assert.ok(DB.getSession(kept) && DB.getSession(fresh), 'answered and just-created sessions survive');
});

test('export and import round-trip into an empty database', () => {
  const data = exportAll();
  assert.equal(data.format, 'book-finder-export');
  assert.ok(data.tables.books.length >= 3);
  process.env.BOOKFINDER_DB2 = '1';
  const counts = importAll(data, { replace: true });
  assert.ok(counts.books >= 3 && counts.profile_facts >= 1);
  assert.equal(DB.listShelves().find((s) => s.name === 'Beach')?.kind, 'custom');
});

test('title matching tolerates subtitles and punctuation', () => {
  assert.equal(titleMatch('Piranesi', 'Piranesi'), 1);
  assert.ok(titleMatch('The Remains of the Day: A Novel', 'The Remains of the Day') >= 0.85);
  assert.ok(titleMatch('Dune', 'Piranesi') < 0.3);
});

test('session anchors and adaptive questions round-trip as objects', () => {
  const sid = DB.createSession('full');
  DB.updateSession(sid, { anchors: [{ id: 'anchor_1_x', layer: 'anchors', type: 'multi', text: 'X?', options: [{ id: 'a', label: 'A' }] }] });
  const s = DB.getSession(sid);
  assert.ok(Array.isArray(s.anchors) && s.anchors.length === 1 && s.anchors[0].id === 'anchor_1_x');
});

test('second opinion: only yes/probably stay picks, must-have misses become exceptions, good runners-up are promoted', () => {
  const found = ['A', 'B', 'C', 'D', 'E', 'F'].map((t) => ({ book: { title: t } }));
  const pick = (i) => ({ candidate_index: i, slot: 's', headline: 'h', why_now: 'w' });
  const v = (verdict, fit, miss = []) => ({ verdict, fit, headline: `${verdict} ${fit}`, why: 'why', you_will_love: 'l', will_bother_you: 'b', biggest_risk: 'r', best_moment: 'm', not_now_if: 'n', first_pages: 'f', must_haves_missing: miss, confidence: 0.7 });
  const ranked = { picks: [pick(0), pick(1), pick(2), pick(3)], runners_up: [{ candidate_index: 4, one_line: 'x' }, { candidate_index: 5, one_line: 'y' }], exceptions: [], dropped: [], note_to_reader: '' };
  const verdicts = new Map([[0, v('yes', 80)], [1, v('probably_not', 40)], [2, v('maybe', 52)], [3, v('probably', 70, ['romance at the centre'])], [4, v('probably', 66)], [5, v('no', 20)]]);
  const out = applySecondOpinion(ranked, verdicts, found);
  assert.deepEqual(out.picks.map((p) => p.candidate_index), [0, 4]);
  assert.equal(out.picks[1].promoted, true);
  assert.equal(out.picks[0].check.verdict, 'yes');
  assert.deepEqual(out.exceptions.map((e) => [e.candidate_index, e.missing]), [[3, 'romance at the centre']]);
  assert.deepEqual(out.runners_up.map((r) => r.candidate_index), [2]);
  assert.deepEqual(out.dropped.map((d) => d.candidate_index).sort(), [1, 5]);
  // The note says where each first-round pick went: C is still on the page as a "maybe", B is set aside, D is a near miss,
  // and the promoted book is mentioned too.
  assert.match(out.note_to_reader, /C is only a "maybe".*under "Borderline"/);
  assert.match(out.note_to_reader, /took out B;.*"Set aside after reading the reviews"/);
  assert.match(out.note_to_reader, /D misses one of your must-haves.*"Near misses"/);
  assert.match(out.note_to_reader, /also added one book/);
});

test('known books are caught by id, Goodreads id or close title, so they are never recommended again', () => {
  const known = { ids: new Set([7]), gids: new Set(['123']), keys: [{ title: 'The City of Brass', author: 'S. A. Chakraborty' }] };
  assert.equal(isKnown({ id: 7, title: 'x' }, known), true);
  assert.equal(isKnown({ id: 9, goodreads_id: 123, title: 'x' }, known), true);
  assert.equal(isKnown({ id: 9, title: 'The City of Brass (The Daevabad Trilogy, #1)', author: 'S.A. Chakraborty' }, known), true);
  assert.equal(isKnown({ id: 9, title: 'The City of Brass', author: 'Someone Else' }, known), false);
  assert.equal(isKnown({ id: 9, title: 'Uprooted', author: 'Naomi Novik' }, known), false);
  const k2 = { ids: new Set(), gids: new Set(), keys: [{ title: 'Dune', author: 'Frank Herbert' }, { title: 'The Night', author: '' }] };
  assert.equal(isKnown({ id: 1, title: 'Dune Messiah', author: 'Frank Herbert' }, k2), false);
  assert.equal(isKnown({ id: 1, title: 'The Night Circus', author: 'Erin Morgenstern' }, k2), false);
  assert.equal(isKnown({ id: 1, title: 'Dune (Dune, #1)', author: 'Frank Herbert' }, k2), true);
});

test('gift slates stay out of the owner evidence; replaced slates stay as evidence but leave the page', () => {
  const g = DB.createSession('gift'); const q = DB.createSession('quick');
  const b1 = DB.upsertBook({ goodreadsId: '900001', title: 'Gift Book', author: 'A B', genres: [], reviews: [] });
  const b2 = DB.upsertBook({ goodreadsId: '900002', title: 'Own Book', author: 'C D', genres: [], reviews: [] });
  DB.addRecommendation({ sessionId: g, bookId: b1, rank: 1, slot: 'x', fit: { kind: 'pick' } });
  DB.addRecommendation({ sessionId: q, bookId: b2, rank: 1, slot: 'x', fit: { kind: 'pick' } });
  const past = DB.pastRecommendations(100).map((r) => r.book_id);
  assert.ok(past.includes(b2) && !past.includes(b1));
  DB.db.prepare('UPDATE recommendations SET superseded_at = ? WHERE session_id = ?').run(DB.now(), q);
  assert.equal(DB.getRecommendations(q).length, 0);
  assert.ok(DB.knownBooks().ids.has(b2));
});

test('second opinion never leaves an empty page: the two closest calls stay as runners-up', () => {
  const found = ['A', 'B', 'C'].map((t) => ({ book: { title: t } }));
  const v = (verdict, fit) => ({ verdict, fit, headline: `${verdict} ${fit}`, must_haves_missing: [] });
  const out = applySecondOpinion({ picks: [{ candidate_index: 0 }, { candidate_index: 1 }], runners_up: [{ candidate_index: 2, one_line: 'x' }], exceptions: [], dropped: [] },
    new Map([[0, v('probably_not', 45)], [1, v('no', 20)], [2, v('probably_not', 50)]]), found);
  assert.equal(out.picks.length, 0);
  assert.deepEqual(out.runners_up.map((r) => r.candidate_index), [2, 0]);
  assert.match(out.runners_up[0].one_line, /^Closest call/);
  assert.deepEqual(out.dropped.map((d) => d.candidate_index), [1]);
});

test('second opinion keeps a longer list in fit order and carries both fit numbers and the labels', () => {
  const found = 'ABCDEFGHIJ'.split('').map((t) => ({ book: { title: t } }));
  const v = (fit, extra = {}) => ({ verdict: 'probably', fit, fit_general: fit - 20, glance: [{ label: 'Romance', value: 'none' }], headline: `h${fit}`, why: 'w', you_will_love: 'l', will_bother_you: 'b', biggest_risk: 'r', best_moment: 'm', not_now_if: 'n', first_pages: 'f', must_haves_missing: [], confidence: 0.7, ...extra });
  const ranked = { picks: [0, 1].map((i) => ({ candidate_index: i, slot: 's' })), runners_up: [2, 3, 4, 5, 6, 7, 8, 9].map((i) => ({ candidate_index: i, one_line: '' })), exceptions: [], dropped: [], note_to_reader: '' };
  const verdicts = new Map([[0, v(61)], [1, v(75)], [2, v(90)], [3, v(64)], [4, v(66)], [5, v(68)], [6, v(70)], [7, v(72)], [8, v(62)], [9, v(63)]]);
  const out = applySecondOpinion(ranked, verdicts, found);
  assert.equal(out.picks.length, 8, 'up to eight books make the list');
  assert.deepEqual(out.picks.map((p) => p.check.fit), [90, 75, 72, 70, 68, 66, 64, 61], 'best fit first, and the two the ranker chose stay on it');
  assert.equal(out.picks[0].check.fit_general, 70);
  assert.equal(out.picks[0].check.glance[0].label, 'Romance');
  assert.deepEqual(out.runners_up.map((r) => r.candidate_index).sort(), [8, 9]);
});

test('check-in: several moods at once read as one line; the craving question offers earlier wishes', async () => {
  const { nextQuestion, recordAnswer } = await import('../src/pipeline/interview.js');
  DB.setFact({ key: 'onboarding_completed', value: true, kind: 'trait', source: 'answer' });
  const s1 = DB.createSession('quick');
  let nx = nextQuestion(s1);
  assert.equal(nx.question.id, 'mood_now'); assert.equal(nx.question.type, 'multi'); assert.equal(nx.question.max, 3);
  assert.ok(nx.question.options.some((o) => o.id === 'bored') && nx.question.options.some((o) => o.id === 'good_calm'), 'calm and bored are separate answers');
  recordAnswer(s1, { qId: 'mood_now', answer: ['bored', 'tired'] });
  recordAnswer(s1, { qId: 'need_now', answer: 'indulge' });
  recordAnswer(s1, { qId: 'wish_now', answer: null, freeText: 'vampire trash, the good kind' });
  const m = DB.moodLog(5).find((x) => x.session_id === s1);
  assert.equal(m.mood, 'Bored, understimulated + Tired, drained');
  assert.deepEqual(m.mood_id, ['bored', 'tired']);
  const s2 = DB.createSession('quick');
  recordAnswer(s2, { qId: 'mood_now', answer: ['good_calm'] }); recordAnswer(s2, { qId: 'need_now', answer: 'comfort' });
  nx = nextQuestion(s2);
  assert.equal(nx.question.id, 'wish_now', 'the craving is asked right after mood and need');
  assert.equal(nx.question.suggestions[0].text, 'vampire trash, the good kind');
});

test('taste trainer answers become reading history, are never recommended, and "not read" takes an answer back', async () => {
  const { trainerAnswer, listTrainer } = await import('../src/pipeline/insights.js');
  trainerAnswer({ title: 'Trainer Book', author: 'T. Author', verdict: 'loved', as: 'treat' });
  trainerAnswer({ title: 'Other Book', author: 'O. Author', verdict: 'hated' });
  const rows = listTrainer();
  assert.equal(rows.find((r) => r.title === 'Trainer Book').my_rating, 5);
  assert.match(rows.find((r) => r.title === 'Trainer Book').my_review, /guilty pleasure/);
  assert.equal(rows.find((r) => r.title === 'Other Book').my_rating, 1);
  assert.ok(isKnown({ id: 999999, title: 'Trainer Book', author: 'T. Author' }, DB.knownBooks()), 'a book she rated in the trainer is known, so never suggested');
  trainerAnswer({ title: 'Other Book', author: 'O. Author', verdict: 'unread' });
  assert.ok(!listTrainer().some((r) => r.title === 'Other Book'));
});

test('a wish is not a must-have unless she says so', () => {
  const a = DB.createSession('quick');
  DB.addAnswer({ sessionId: a, qId: 'wish_now', layer: 'checkin', question: 'q', options: null, answer: null, freeText: 'adult high fantasy with a smart lead, well written' });
  DB.addAnswer({ sessionId: a, qId: 'musts_now', layer: 'checkin', question: 'q', options: null, answer: null, freeText: '' });
  assert.equal(mustsAreWishes(a), true);
  const b = DB.createSession('quick');
  DB.addAnswer({ sessionId: b, qId: 'wish_now', layer: 'checkin', question: 'q', options: null, answer: null, freeText: 'fantasy, and it must have romance' });
  assert.equal(mustsAreWishes(b), false);
  const c = DB.createSession('quick');
  DB.addAnswer({ sessionId: c, qId: 'musts_now', layer: 'checkin', question: 'q', options: null, answer: null, freeText: 'vampires; romance' });
  assert.equal(mustsAreWishes(c), false);
});

test('follow-up answers from earlier interviews are remembered, and the current interview is left out', async () => {
  const { earlierFollowups, fullContext: ctxOf } = await import('../src/pipeline/context.js');
  const opts = [{ id: 'chaste', label: 'Chaste' }, { id: 'steamy', label: 'Steamy' }];
  const old = DB.createSession('quick');
  DB.addAnswer({ sessionId: old, qId: 'adaptive_1_heat', layer: 'adaptive', question: 'What heat level?', options: opts, answer: ['chaste', 'steamy'], freeText: 'whatever' });
  const now = DB.createSession('quick');
  DB.addAnswer({ sessionId: now, qId: 'adaptive_1_dark', layer: 'adaptive', question: 'How dark?', options: opts, answer: null, freeText: 'all fine' });
  const seen = earlierFollowups(now);
  assert.ok(seen.some((f) => f.asked === 'What heat level?' && f.answered === 'Chaste + Steamy | own words: whatever'));
  assert.ok(!seen.some((f) => f.asked === 'How dark?'));
  assert.ok(ctxOf(now).earlier_followups.some((f) => f.asked === 'What heat level?'));
});

test('a pick has two separate answers: where it is kept and what she thinks of it; each can be taken back', async () => {
  const { feedbackDigest } = await import('../src/pipeline/context.js');
  const sid = DB.createSession('quick');
  const b = DB.upsertBook({ goodreadsId: '9001', title: 'Two Answers', author: 'T. Wo', reviews: [{ text: 'x', likes: 0 }] });
  const r = DB.addRecommendation({ sessionId: sid, bookId: b, rank: 1, slot: 'safe_bet', fit: { kind: 'pick' } });
  const on = () => DB.shelvesForBook(b).map((s) => s.name);
  // loving a suggestion does not save the book
  DB.setRecommendationReaction(r, 'love');
  assert.deepEqual(on(), []);
  assert.equal(DB.placeRecommendation(r, 'up_next').feedback, 'saved'); assert.deepEqual(on(), ['Up next']);
  assert.equal(DB.placeRecommendation(r, 'maybe').feedback, 'maybe'); assert.deepEqual(on(), ['Maybe']);
  // taking the placement back leaves the reaction alone
  const back = DB.placeRecommendation(r, null);
  assert.equal(back.feedback, null); assert.equal(back.reaction, 'love'); assert.deepEqual(on(), []);
  // removing takes it off the shelf too, and hating does not remove
  DB.placeRecommendation(r, 'up_next');
  const gone = DB.placeRecommendation(r, 'removed');
  assert.equal(gone.feedback_note, DB.REMOVED_NOTE); assert.deepEqual(on(), []);
  DB.placeRecommendation(r, null); DB.setRecommendationReaction(r, 'hate', 'too grim');
  assert.equal(DB.placeRecommendation(r, 'maybe').reaction, 'hate');
  assert.ok(feedbackDigest().some((l) => l.includes('Two Answers') && l.includes('maybe') && l.includes('bad suggestion: too grim')));
  DB.setRecommendationReaction(r, null);
  assert.ok(feedbackDigest().some((l) => l.includes('Two Answers') && !l.includes('suggestion')));
});

test('a book she found herself: questions depend on how it went and how long ago it was', async () => {
  const { outsideQuestions } = await import('../src/questions.js');
  const ids = (o) => outsideQuestions(o).map((q) => q.id);
  assert.deepEqual(ids({ outcome: 'finished', rating: 5, when: 'recent' }), ['worked', 'bothered', 'read_as', 'more_like', 'words']);
  // Read years ago: nothing about "what next", and the wording admits it is from memory.
  assert.deepEqual(ids({ outcome: 'finished', rating: 5, when: 'older' }), ['worked', 'bothered', 'read_as', 'words']);
  assert.match(outsideQuestions({ outcome: 'finished', rating: 4, when: 'older' })[0].help, /remember/);
  // Disliked: what went wrong comes first, then "this book or this kind of book?".
  const bad = outsideQuestions({ outcome: 'finished', rating: 1, when: 'recent' });
  assert.deepEqual(bad.map((q) => q.id), ['bothered', 'worked', 'blame', 'read_as', 'words']);
  assert.match(bad[0].text, /went wrong/);
  // Dropped: why she stopped, then book-or-moment. Nothing about a job the book was picked for, nor a named risk.
  assert.deepEqual(ids({ outcome: 'dropped', when: 'recent' }), ['bothered', 'worked', 'fit_mood', 'words']);
  for (const o of [{ outcome: 'finished', rating: 3 }, { outcome: 'finished' }, { outcome: 'dropped' }]) assert.ok(!ids(o).includes('warning'));
  assert.equal(outsideQuestions({ outcome: 'finished', rating: 4 }).find((q) => q.id === 'read_as').max, 2);
});

test('a book she found herself: every status lands on the right shelf, in the history and in the evidence', async () => {
  const { recordOutside, recordDebrief, debriefPlan, knownAbout, confirmInsight } = await import('../src/pipeline/insights.js');
  const { fullContext, historyDigest } = await import('../src/pipeline/context.js');
  const { excludeList } = await import('../src/pipeline/context.js');
  const digest = { one_line: 'o', romance: { role: 'none' }, appeal: { pace: 'leisurely', tone: ['wry'], style: ['spare'], moods: ['reflective'], demand: 2 } };
  const mk = (gid, title, author = 'Olga Finder') => { const id = DB.upsertBook({ goodreadsId: gid, title, author, pages: 280, reviews: [{ text: 'r', likes: 1 }] }); DB.setReviewDigest(id, digest); return id; };
  const loved = mk('9001', 'Library Find One'), hated = mk('9002', 'Library Find Two'), dnf = mk('9003', 'Library Find Three'), now = mk('9004', 'Library Find Four'), want = mk('9005', 'Library Find Five'), nope = mk('9006', 'Library Find Six');

  // Finished: the first save alone already shelves it, rates it and writes the history (she may stop before the questions).
  let r = recordOutside({ bookId: loved, status: 'finished', rating: 5, when: 'this_year' });
  assert.equal(r.shelf, 'Finished'); assert.equal(r.next, 'questions');
  assert.equal(DB.shelfItemFor(loved, 'Finished').my_rating, 5);
  let h = DB.listHistory().find((x) => x.book_id === loved);
  assert.ok(h && h.status === 'read' && h.my_rating === 5 && h.source === 'interview' && h.date_read === String(new Date().getFullYear()));
  // Then the questions: saved as a debrief marked as her own find, with what kind of read it was.
  const plan = debriefPlan({ bookId: loved, outcome: 'finished', outside: { rating: 5, when: 'this_year' } });
  assert.ok(plan.questions.some((q) => q.id === 'read_as') && !plan.questions.some((q) => q.id === 'fit_mood'));
  const saved = recordDebrief({ bookId: loved, outcome: 'finished', rating: 5, answers: { worked: ['voice'], bothered: ['nothing'], read_as: ['treat', 'comfort'], origin: 'faked', insight: { takeaway: 'x', confirmed: true } }, text: 'found it on the returns trolley', origin: 'outside', readWhen: 'this_year' });
  const d = DB.getDebrief(saved.id);
  assert.equal(d.answers.origin, 'outside'); assert.equal(d.answers.read_when, 'this_year');
  h = DB.listHistory().find((x) => x.book_id === loved);
  assert.deepEqual(h.tags, ['treat', 'comfort']); assert.equal(h.my_review, 'found it on the returns trolley');
  assert.equal(DB.listHistory().filter((x) => x.book_id === loved).length, 1, 'one history row, not two');
  const line = fullContext(null).after_reading.books.find((l) => l.includes('Library Find One'));
  assert.match(line, /her own find, not a suggestion/); assert.match(line, /read earlier this year/); assert.match(line, /read as: A treat, Comfort/);
  assert.ok(JSON.parse(DB.shelfItemFor(loved, 'Finished').my_verdict).read_as.includes('A treat'));

  // Disliked, read years ago: no date, and "this kind of book" is carried into the line the prompts read.
  recordOutside({ bookId: hated, status: 'finished', rating: 1, when: 'older' });
  recordDebrief({ bookId: hated, outcome: 'finished', rating: 1, answers: { bothered: ['prose'], blame: 'this_kind' }, origin: 'outside', readWhen: 'older' });
  assert.equal(DB.listHistory().find((x) => x.book_id === hated).date_read, null);
  assert.match(fullContext(null).after_reading.books.find((l) => l.includes('Library Find Two')), /read years ago, from memory.*the fault lay with: This kind of book/);

  // Dropped, reading, want, not for me.
  recordOutside({ bookId: dnf, status: 'dropped', page: 60 });
  assert.equal(DB.shelfItemFor(dnf, 'Did not finish').note, 'stopped around page 60');
  assert.equal(DB.listHistory().find((x) => x.book_id === dnf).status, 'dnf');
  r = recordOutside({ bookId: now, status: 'reading', page: 33 });
  assert.equal(r.next, 'done'); assert.equal(DB.shelfItemFor(now, 'Reading now').page, 33);
  assert.ok(DB.readingNow().some((x) => x.book_id === now));
  recordOutside({ bookId: want, status: 'want', shelf: 'Someday', drew: ['premise', 'author', 'bogus'], words: 'a friend swears by it' });
  assert.equal(DB.shelfItemFor(want, 'Someday').note, 'Found it myself, drawn by the premise, the author: a friend swears by it');
  recordOutside({ bookId: nope, status: 'not_for_me', putOff: ['first_page'], words: 'present tense' });
  assert.match(DB.shelfItemFor(nope, 'Not for me').note, /Put off by the first pages: present tense/);
  assert.ok(DB.getFacts({ kind: 'trait' }).some((f) => f.key === 'rejected_' + nope && /present tense/.test(f.value.note)));
  // A wish with an unknown shelf name falls back to Up next; an unknown status is refused.
  assert.equal(recordOutside({ bookId: want, status: 'want', shelf: 'Finished' }).shelf, 'Up next');
  assert.throws(() => recordOutside({ bookId: want, status: 'burned' }), /unknown status/);
  assert.throws(() => recordOutside({ bookId: 999999, status: 'want' }), /no such book/);

  // Read, dropped, being read or rejected books are never suggested again; a saved wish on Someday may resurface.
  const known = DB.knownBooks();
  for (const id of [loved, hated, dnf, now, nope]) assert.ok(known.ids.has(id));
  assert.ok(!known.ids.has(recordOutside({ bookId: mk('9007', 'Library Find Seven'), status: 'want', shelf: 'Maybe' }) && mk('9007', 'Library Find Seven')));
  assert.ok(excludeList().some((x) => x.startsWith('Library Find One')));

  // The fingerprint counts them: her own finds are signal like any debriefed book.
  const sig = DB.signalBooks();
  assert.ok(sig.find((s) => s.book_id === loved)?.finished && sig.find((s) => s.book_id === loved).rating === 5);

  // A rating on Finished is not deleted by a later, different answer unless she confirms.
  assert.throws(() => recordOutside({ bookId: loved, status: 'want' }), (e) => e.status === 409);
  assert.equal(DB.shelfItemFor(loved, 'Finished').my_rating, 5);
  recordOutside({ bookId: loved, status: 'reading', confirm: true });
  assert.deepEqual(DB.shelvesForBook(loved).map((s) => s.name), ['Reading now']);
  // Saying "finished" again without a rating keeps the words and the rating already in the history.
  recordOutside({ bookId: loved, status: 'finished', when: 'recent' });
  h = DB.listHistory().find((x) => x.book_id === loved);
  assert.equal(h.my_rating, 5); assert.equal(h.my_review, 'found it on the returns trolley'); assert.deepEqual(h.tags, ['treat', 'comfort']);

  // The tool's own reading of a book is evidence only after she says it is right.
  DB.updateDebriefAnswers(saved.id, { ...DB.getDebrief(saved.id).answers, insight: { takeaway: 'You forgive a slow book for a funny narrator.', confirmed: null } });
  const lineOf = () => fullContext(null).after_reading.books.find((l) => l.includes('Library Find One'));
  assert.doesNotMatch(lineOf(), /funny narrator/);
  confirmInsight(saved.id, false); assert.doesNotMatch(lineOf(), /funny narrator/);
  confirmInsight(saved.id, true); assert.match(lineOf(), /which she confirmed: You forgive a slow book/);
  assert.ok(DB.getFacts({ kind: 'trait' }).find((f) => f.key === 'after_' + loved).value.line.includes('funny narrator'));
  assert.throws(() => confirmInsight(saved.id + 9999, true), /nothing to confirm/);
  assert.equal(knownAbout(loved).debrief.id, saved.id);
  assert.ok(historyDigest().loved.filter((x) => x.startsWith('Library Find One')).length === 1);
});

test('a book she found herself: what the tool already knows is used, not duplicated', async () => {
  const { recordOutside, recordDebrief, knownAbout, trainerAnswer } = await import('../src/pipeline/insights.js');
  const { historyDigest, fullContext } = await import('../src/pipeline/context.js');
  // 1) She answered about it in the taste trainer; now she adds it properly. The trainer row is linked, the rating offered, the book listed once.
  trainerAnswer({ title: 'Known Already', author: 'Tessa Trainer', verdict: 'loved', as: 'treat' });
  const b = DB.upsertBook({ goodreadsId: '9101', title: 'Known Already: A Novel', author: 'Tessa Trainer', reviews: [{ text: 'r', likes: 1 }] });
  let k = knownAbout(b);
  assert.equal(k.history.length, 1); assert.equal(k.history[0].source, 'trainer'); assert.equal(k.rating, 5);
  recordOutside({ bookId: b, status: 'finished', rating: 4, when: 'recent' });
  recordDebrief({ bookId: b, outcome: 'finished', rating: 4, answers: { worked: ['pull'] }, origin: 'outside', readWhen: 'recent' });
  assert.ok(DB.listHistory().filter((h) => h.book_id === b).length === 2, 'the trainer row is linked to the book');
  assert.equal(historyDigest().loved.filter((x) => x.startsWith('Known Already')).length, 1, 'listed once, her own account wins');
  assert.match(historyDigest().loved.find((x) => x.startsWith('Known Already')), /4\/5/);
  // A different book with a longer title by another author is not mistaken for it.
  const other = DB.upsertBook({ goodreadsId: '9102', title: 'Known', author: 'Someone Else' });
  assert.equal(knownAbout(other).history.length, 0);

  // 2) It was a pick from one of her reports that she never answered about: the outcome is recorded on the pick.
  const sid = DB.createSession('full'); DB.updateSession(sid, { status: 'recommended' });
  const p = DB.upsertBook({ goodreadsId: '9103', title: 'Picked Earlier', author: 'P', reviews: [{ text: 'r', likes: 1 }] });
  const rid = DB.addRecommendation({ sessionId: sid, bookId: p, rank: 1, slot: 'safe_bet', fit: { headline: 'A sure thing' } });
  assert.equal(knownAbout(p).rec.id, rid);
  recordOutside({ bookId: p, status: 'want', shelf: 'Maybe' });
  assert.equal(DB.recommendationRow(rid).feedback, 'maybe'); assert.equal(DB.recommendationRow(rid).shelf, 'Maybe');
  recordOutside({ bookId: p, status: 'finished', rating: 3 });
  assert.equal(DB.recommendationRow(rid).feedback, 'finished');
  assert.equal(JSON.parse(DB.db.prepare('SELECT outcome FROM recommendations WHERE id = ?').get(rid).outcome).rating, 3);
  // A recorded outcome is not overwritten by "I am reading it" (a reread): the pick keeps "finished".
  recordOutside({ bookId: p, status: 'reading', confirm: true });
  assert.equal(DB.recommendationRow(rid).feedback, 'finished');
  // A gift pick is about someone else: her own reading of that book never touches it.
  const gs = DB.createSession('gift'); DB.updateSession(gs, { status: 'recommended' });
  const g = DB.upsertBook({ goodreadsId: '9104', title: 'For Aunt Halina', author: 'G' });
  const grid = DB.addRecommendation({ sessionId: gs, bookId: g, rank: 1, slot: 'safe_bet', fit: {} });
  assert.equal(knownAbout(g).rec, null);
  recordOutside({ bookId: g, status: 'not_for_me', words: 'too sweet' });
  assert.equal(DB.recommendationRow(grid).feedback, null);

  // 3) The tool had judged the book before she read it: the verdict is kept beside her answer, so it can be checked against it.
  const v = DB.upsertBook({ goodreadsId: '9105', title: 'Judged Before', author: 'V', reviews: [{ text: 'r', likes: 1 }] });
  DB.addVerdict(v, { verdict: 'probably_not', fit: 31, headline: 'Too slow for you' });
  recordOutside({ bookId: v, status: 'finished', rating: 5 });
  const dv = recordDebrief({ bookId: v, outcome: 'finished', rating: 5, answers: { worked: ['atmosphere'], tool_verdict: { verdict: 'yes', fit: 99 } }, origin: 'outside', readWhen: 'recent' });
  assert.deepEqual({ verdict: DB.getDebrief(dv.id).answers.tool_verdict.verdict, fit: DB.getDebrief(dv.id).answers.tool_verdict.fit }, { verdict: 'probably_not', fit: 31 });
  assert.match(fullContext(null).after_reading.books.find((l) => l.includes('Judged Before')), /the tool had judged it beforehand: probably not \(31% fit\)/);

  // 4) Told twice: the newer account is the one the prompts read, once.
  recordDebrief({ bookId: v, outcome: 'finished', rating: 4, answers: { worked: ['ideas'] }, origin: 'outside', readWhen: 'recent' });
  const lines = fullContext(null).after_reading.books.filter((l) => l.includes('Judged Before'));
  assert.equal(lines.length, 1); assert.match(lines[0], /4\/5.*The ideas/);
});

test('a book she found herself: near-twins stay apart, and what she said before is never overwritten', async () => {
  const { recordOutside, recordOutcome, recordDebrief, knownAbout, outsideBook, outsideSearch, reportStats } = await import('../src/pipeline/insights.js');
  const G = await import('../src/sources/goodreads.js');
  // 1) A sequel in her imported history is not taken for the first volume, and is not linked to it.
  DB.addHistory({ title: 'Cornerstone and Empire', author: 'Ivy Asim', myRating: 2, source: 'csv' });
  DB.addHistory({ title: 'Saga Wars: Second Book', author: 'Ivy Asim', myRating: 1, source: 'csv' });
  const first = DB.upsertBook({ goodreadsId: '9301', title: 'Cornerstone', author: 'Ivy Asim' });
  const saga = DB.upsertBook({ goodreadsId: '9302', title: 'Saga Wars: First Book', author: 'Ivy Asim' });
  assert.equal(knownAbout(first).history.length, 0); assert.equal(knownAbout(first).rating, null);
  assert.equal(knownAbout(saga).history.length, 0);
  recordOutside({ bookId: first, status: 'finished', rating: 5 });
  assert.equal(DB.listHistory().find((h) => h.title === 'Cornerstone and Empire').book_id, null);
  // Typed by hand, another volume of a series already in the app is a new book, not the old one.
  const typed = await outsideBook({ manual: { title: 'Saga Wars: Third Book', author: 'Ivy Asim' } });
  assert.notEqual(typed.book.id, saga);
  // 2) Her own note on a shelf survives adding the book again.
  const w = DB.upsertBook({ goodreadsId: '9303', title: 'Rainy Weekend Book', author: 'W' });
  DB.addToShelf({ shelfId: DB.listShelves().find((s) => s.name === 'Up next').id, bookId: w, note: 'for a rainy weekend', exclusiveStatus: true });
  recordOutside({ bookId: w, status: 'want', drew: ['cover'], shelf: 'Up next' });
  assert.equal(DB.shelfItemFor(w, 'Up next').note, 'for a rainy weekend');
  // 3) A pick she already reported on keeps her words when the same outcome is told again; another outcome needs a yes.
  const sid = DB.createSession('full'); DB.updateSession(sid, { status: 'recommended' });
  const p = DB.upsertBook({ goodreadsId: '9304', title: 'Told Before', author: 'T' });
  const rid = DB.addRecommendation({ sessionId: sid, bookId: p, rank: 1, slot: 'safe_bet', fit: {} });
  recordOutcome(rid, { outcome: 'dropped', page: 80, reason: 'the middle sagged' });
  recordOutside({ bookId: p, status: 'dropped' });
  assert.match(DB.recommendationRow(rid).feedback_note, /the middle sagged/);
  assert.match(DB.shelfItemFor(p, 'Did not finish').note, /the middle sagged/);
  assert.equal(knownAbout(p).held, 'Did not finish');
  assert.throws(() => recordOutside({ bookId: p, status: 'finished', rating: 4 }), (e) => e.status === 409);
  assert.match(DB.recommendationRow(rid).feedback_note, /the middle sagged/);
  // The questions that follow, answered without new words, keep the first reason too; the page is updated.
  recordDebrief({ bookId: p, recId: rid, outcome: 'dropped', page: 90, answers: { bothered: ['dragged'] }, origin: 'outside', readWhen: 'recent' });
  assert.match(DB.recommendationRow(rid).feedback_note, /page 90.*the middle sagged/);
  assert.match(DB.shelfItemFor(p, 'Did not finish').note, /the middle sagged/);
  // Moved off on purpose and told again later: it is back on its shelf with the new rating, not left where it was.
  const f = DB.upsertBook({ goodreadsId: '9306', title: 'Finished Twice', author: 'F' });
  const fid = DB.addRecommendation({ sessionId: sid, bookId: f, rank: 2, slot: 'safe_bet', fit: {} });
  recordOutcome(fid, { outcome: 'finished', rating: 3 });
  recordOutside({ bookId: f, status: 'want', shelf: 'Someday', confirm: true });
  assert.equal(DB.shelfItemFor(f, 'Finished'), null);
  recordOutside({ bookId: f, status: 'finished', rating: 5 });
  assert.equal(DB.shelfItemFor(f, 'Finished').my_rating, 5); assert.equal(DB.shelfItemFor(f, 'Someday'), null);
  // New words of her own are added to a note; an automatic note gives way to them.
  recordOutside({ bookId: w, status: 'want', shelf: 'Up next', words: 'Ania says the ending is worth it' });
  assert.match(DB.shelfItemFor(w, 'Up next').note, /^for a rainy weekend · Found it myself: Ania says/);
  const n = DB.upsertBook({ goodreadsId: '9307', title: 'Put Back Twice', author: 'N' });
  recordOutside({ bookId: n, status: 'not_for_me' });
  assert.equal(DB.shelfItemFor(n, 'Not for me').note, 'Looked at it myself: not for me');
  recordOutside({ bookId: n, status: 'not_for_me', putOff: [], words: 'the blurb gives away the twist' });
  assert.match(DB.shelfItemFor(n, 'Not for me').note, /^Looked at it myself\. the blurb gives away/);
  // 4) Read years ago: in the history, but not counted as read this quarter.
  const before = reportStats('quarter').history_added;
  const o = DB.upsertBook({ goodreadsId: '9305', title: 'Read Long Ago', author: 'O' });
  recordOutside({ bookId: o, status: 'finished', rating: 4, when: 'older' });
  assert.ok(DB.listHistory().some((h) => h.book_id === o && !h.date_read));
  assert.equal(reportStats('quarter').history_added, before);
  recordOutside({ bookId: o, status: 'finished', rating: 4, when: 'recent' });
  assert.equal(reportStats('quarter').history_added, before + 1);
  // 5) The Goodreads search page refuses but the rest answers: the search-box endpoint stands in, with no long wait.
  const realFetch = globalThis.fetch; const cfg = { ...G.gateConfig };
  Object.assign(G.gateConfig, { gap: 1, retryWait: 1 }); G.resetGoodreadsGate();
  try {
    globalThis.fetch = async (url) => (String(url).includes('auto_complete')
      ? { status: 200, ok: true, json: async () => [{ bookId: '777', title: 'Stand-in Hit', bookTitleBare: 'Stand-in Hit', author: { name: 'A. Uthor' }, avgRating: '4.10', ratingsCount: 12, imageUrl: 'https://i.gr-assets.com/x/1._SY75_.jpg' }] }
      : { status: 202, ok: true, text: async () => '' });
    const rows = await G.searchGoodreads('stand-in', { patient: false, tries: 1 });
    assert.deepEqual(rows.map((r) => [r.goodreadsId, r.title, r.author, r.rating]), [['777', 'Stand-in Hit', 'A. Uthor', 4.1]]);
    assert.equal(rows[0].cover, 'https://i.gr-assets.com/x/1.jpg');
    assert.equal(G.goodreadsPausedFor(), 0, 'a refusing search page with a working stand-in never pauses the rest');
    // For the next ten minutes the stand-in is asked first: the refusing page is left alone.
    let pages = 0; const f2 = globalThis.fetch; globalThis.fetch = async (url) => { if (!String(url).includes('auto_complete')) pages++; return f2(url); };
    for (let i = 0; i < 5; i++) await G.searchGoodreads('stand-in', { patient: false });
    assert.equal(pages, 0); assert.equal(G.goodreadsPausedFor(), 0);
    // A book she added by hand is shown once: its Goodreads twin is hidden, another author's same-titled book is not.
    await outsideBook({ manual: { title: 'Stand-in Hit', author: 'Ann Uthor' } });
    globalThis.fetch = async (url) => (String(url).includes('auto_complete')
      ? { status: 200, ok: true, json: async () => [{ bookId: '777', title: 'Stand-in Hit', author: { name: 'A. Uthor' }, ratingsCount: 12 }, { bookId: '778', title: 'Stand-in Hit', author: { name: 'Someone Else' }, ratingsCount: 5 }] }
      : String(url).includes('openlibrary') ? { status: 200, ok: true, json: async () => ({ docs: [] }) } : { status: 202, ok: true, text: async () => '' });
    const found = (await outsideSearch('stand-in hit')).results.map((r) => [r.source, r.goodreadsId || null]);
    assert.deepEqual(found, [['app', null], ['goodreads', '778']]);
    // A failure that is not a refusal (a 500) is not retried four times.
    G.resetGoodreadsGate(); let hits = 0;
    globalThis.fetch = async () => { hits++; return { status: 500, ok: false, text: async () => '' }; };
    await assert.rejects(G.searchGoodreads('x', { patient: false }), /goodreads 500/); assert.equal(hits, 2);
  } finally { globalThis.fetch = realFetch; Object.assign(G.gateConfig, cfg); G.resetGoodreadsGate(); }
});

test('a book she found herself: search looks in the app first, falls back when Goodreads gives nothing, and takes a book typed by hand', async () => {
  const { outsideSearch, outsideBook, recordOutside, knownAbout } = await import('../src/pipeline/insights.js');
  const G = await import('../src/sources/goodreads.js');
  const realFetch = globalThis.fetch;
  const inApp = DB.upsertBook({ goodreadsId: '9201', title: 'Żółta Łódź Podwodna', author: 'Ignacy Łoś', ratingsCount: 900 });
  const cfg = { ...G.gateConfig };
  try {
    Object.assign(G.gateConfig, { gap: 1, retryWait: 2 });
    // Goodreads refuses; Open Library answers. The book already in the app is found without diacritics and comes first.
    G.resetGoodreadsGate();
    globalThis.fetch = async (url) => {
      if (String(url).includes('goodreads.com')) return { status: 202, ok: true, text: async () => '' };
      if (String(url).includes('openlibrary.org/search.json')) return { ok: true, status: 200, json: async () => ({ docs: [{ key: '/works/OL777W', title: 'Zolta lodz podwodna', author_name: ['Ignacy Łoś'], first_publish_year: 1999 }, { key: '/works/OL778W', title: 'A Village Chronicle', author_name: ['Wanda Nowa'], first_publish_year: 1987, cover_i: 5, number_of_pages_median: 212 }] }) };
      if (String(url).includes('openlibrary.org/works/OL778W.json')) return { ok: true, status: 200, json: async () => ({ description: { value: 'Forty years in one village.' }, subjects: ['Villages'] }) };
      throw new Error('unexpected fetch ' + url);
    };
    const s = await outsideSearch('zolta lodz');
    assert.equal(s.results[0].source, 'app'); assert.equal(s.results[0].bookId, inApp);
    assert.ok(['blocked', 'failed', 'paused'].includes(s.goodreads), s.goodreads);
    assert.ok(!s.results.some((r) => r.source === 'openlibrary' && /zolta/i.test(r.title)), 'the Open Library twin of a book in the app is not offered twice');
    const s2 = await outsideSearch('village chronicle');
    const ol = s2.results.find((r) => r.source === 'openlibrary' && r.olKey === '/works/OL778W');
    assert.ok(ol && ol.pages === 212);
    assert.deepEqual((await outsideSearch(' ')).results, []);
    // Taking the Open Library hit creates one book with its description; taking it again finds the same one.
    const a = await outsideBook({ manual: ol });
    assert.equal(a.book.title, 'A Village Chronicle'); assert.equal(a.book.has_reviews, false); assert.match(a.book.description, /Forty years/);
    const again = await outsideBook({ manual: { title: 'a village chronicle', author: 'Wanda Nowa' } });
    assert.equal(again.book.id, a.book.id);
    // Typed by hand with nothing but a title; a cover from anywhere but Open Library is ignored.
    const m = await outsideBook({ manual: { title: '  Zeszyt babci  ', cover: 'https://evil.example/x.jpg', year: 'abc' } });
    assert.equal(m.book.title, 'Zeszyt babci'); assert.equal(m.book.cover, null); assert.equal(m.book.year, null);
    await assert.rejects(outsideBook({ manual: { title: '   ' } }), /title is needed/);
    await assert.rejects(outsideBook({ goodreadsId: '12; DROP' }), /bad Goodreads id/);
    // A hand-typed book takes the same answers as any other and is excluded from future suggestions.
    recordOutside({ bookId: m.book.id, status: 'finished', rating: 4, when: 'older' });
    assert.equal(knownAbout(m.book.id).rating, 4);
    assert.ok(DB.knownBooks().ids.has(m.book.id));
    // An existing book is opened by id with what is known about it.
    const e = await outsideBook({ bookId: inApp });
    assert.equal(e.book.id, inApp); assert.deepEqual(e.known.shelves, []);
  } finally { globalThis.fetch = realFetch; Object.assign(G.gateConfig, cfg); G.resetGoodreadsGate(); }
});

test('Goodreads pushing back: everything pauses together, resumes, and gives up cleanly when it stays blocked', async () => {
  const G = await import('../src/sources/goodreads.js');
  const realFetch = globalThis.fetch; const cfg = { ...G.gateConfig }; let stop = () => {};
  Object.assign(G.gateConfig, { gap: 1, pauses: [20, 20, 20], retryWait: 1 });
  const page = '<html>' + 'x'.repeat(3000) + '</html>';
  try {
    // 1) refused seven times, then it answers: the request waits through the pauses and succeeds
    G.resetGoodreadsGate(); let calls = 0; const pauses = [];
    stop = G.onGoodreadsPause((sec) => pauses.push(sec));
    globalThis.fetch = async () => (++calls <= 7 ? { status: 202, ok: true, text: async () => '' } : { status: 200, ok: true, text: async () => page });
    const tryOnce = () => G.searchGoodreads('anything').then(() => 'ok', (e) => (e.blocked ? 'blocked' : 'failed'));
    const first = await Promise.all([tryOnce(), tryOnce(), tryOnce()]);
    assert.ok(first.includes('ok'), `one of the parallel requests got through: ${first}`);
    assert.ok(pauses.length >= 1 && pauses.length <= 3, `paused ${pauses.length} times`);
    assert.equal(G.goodreadsBlocked(), false);
    // 2) refused forever: after the last pause the address counts as blocked and nobody keeps asking
    G.resetGoodreadsGate(); calls = 0;
    globalThis.fetch = async () => { calls++; return { status: 202, ok: true, text: async () => '' }; };
    const all = []; for (let i = 0; i < 6; i++) all.push(await tryOnce());
    assert.ok(all.includes('blocked')); assert.equal(G.goodreadsBlocked(), true);
    const before = calls; assert.equal(await tryOnce(), 'blocked'); assert.equal(calls, before, 'no request is sent while blocked');
    // 3) short blips on different days do not add up to a block: good answers earn the patience back
    G.resetGoodreadsGate(); let n = 0;
    globalThis.fetch = async () => (n++ % 13 < 3 ? { status: 202, ok: true, text: async () => '' } : { status: 200, ok: true, text: async () => page });
    for (let i = 0; i < 70; i++) await tryOnce();
    assert.equal(G.goodreadsBlocked(), false, 'five recovered blips must not end in a block');
    // 4) someone waiting for one search is told to come back, not left hanging through a pause
    G.resetGoodreadsGate(); Object.assign(G.gateConfig, { pauses: [60_000, 60_000, 60_000] });
    globalThis.fetch = async () => ({ status: 202, ok: true, text: async () => '' });
    await tryOnce();
    const t0 = Date.now(); const quick = await G.searchGoodreads('x', { patient: false }).then(() => 'ok', (e) => (e.paused ? 'paused' : e.message));
    assert.equal(quick, 'paused'); assert.ok(Date.now() - t0 < 500);
  } finally { globalThis.fetch = realFetch; Object.assign(G.gateConfig, cfg); G.resetGoodreadsGate(); stop(); }
});
