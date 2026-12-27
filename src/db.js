// SQLite storage via Node's built-in node:sqlite (no native build step).
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
export const DATA_DIR = join(ROOT, 'data');
mkdirSync(DATA_DIR, { recursive: true });
export const db = new DatabaseSync(process.env.BOOKFINDER_DB || join(DATA_DIR, 'bookfinder.db'));
db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');

db.exec(`
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT);

-- Everything we know about the reader. kind: trait (stable), state (today), history (facts about books read).
-- Facts are never overwritten: a new row supersedes the old one (active=0). This keeps drift visible.
CREATE TABLE IF NOT EXISTS profile_facts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  key TEXT NOT NULL,
  value TEXT NOT NULL,            -- JSON
  kind TEXT NOT NULL,             -- trait | state | history
  confidence REAL DEFAULT 0.7,
  source TEXT,                    -- answer | inferred | import | feedback | manual
  note TEXT,
  session_id INTEGER,
  observed_at TEXT NOT NULL,
  active INTEGER DEFAULT 1
);
CREATE INDEX IF NOT EXISTS idx_facts_key ON profile_facts(key, active);

CREATE TABLE IF NOT EXISTS sessions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  started_at TEXT NOT NULL,
  ended_at TEXT,
  status TEXT NOT NULL DEFAULT 'interview',   -- interview | researching | recommended | closed
  mode TEXT NOT NULL DEFAULT 'full',          -- full | quick | onboarding
  summary TEXT,                               -- LLM one-paragraph reading of the person right now
  brief TEXT,                                 -- JSON: the recommendation brief built from answers
  progress TEXT,                              -- JSON: live progress log for the research step
  adaptive TEXT,                              -- JSON: LLM-generated follow-up questions
  adaptive_reasoning TEXT
);

CREATE TABLE IF NOT EXISTS answers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  session_id INTEGER NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  q_id TEXT NOT NULL,
  layer TEXT NOT NULL,            -- onboarding | checkin | adaptive | followup
  question TEXT NOT NULL,
  options TEXT,                   -- JSON array
  answer TEXT,                    -- JSON (selected option ids / values)
  free_text TEXT,
  skipped INTEGER DEFAULT 0,
  asked_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS books (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  goodreads_id TEXT UNIQUE,
  ol_key TEXT,
  title TEXT NOT NULL,
  author TEXT,
  year INTEGER,
  pages INTEGER,
  language TEXT,
  genres TEXT,                    -- JSON
  description TEXT,
  cover TEXT,
  url TEXT,
  rating REAL,
  ratings_count INTEGER,
  rating_dist TEXT,               -- JSON [1..5 star counts]
  reviews TEXT,                   -- JSON array of real reviews
  review_digest TEXT,             -- JSON: LLM digest (praise, complaints, who loves/hates, content notes)
  extra TEXT,                     -- JSON: awards, series, subjects...
  fetched_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_books_title ON books(title, author);

CREATE TABLE IF NOT EXISTS recommendations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  session_id INTEGER NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  book_id INTEGER NOT NULL REFERENCES books(id),
  rank INTEGER,
  slot TEXT,                      -- safe_bet | stretch | wildcard | comfort | ...
  fit TEXT,                       -- JSON: why_now, what_readers_love, what_readers_complain, risk_for_you, read_if, skip_if, confidence
  feedback TEXT,                  -- null | saved | not_now | not_for_me | already_read | started
  feedback_note TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS shelves (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT UNIQUE NOT NULL,
  kind TEXT NOT NULL DEFAULT 'custom',   -- system | custom
  description TEXT,
  sort INTEGER DEFAULT 100,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS shelf_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  shelf_id INTEGER NOT NULL REFERENCES shelves(id) ON DELETE CASCADE,
  book_id INTEGER NOT NULL REFERENCES books(id),
  note TEXT,                      -- why saved / for which mood
  my_rating INTEGER,              -- 1..5 once read
  my_verdict TEXT,                -- JSON: {loved:[], disliked:[], dnf_reason, would_reread}
  added_at TEXT NOT NULL,
  updated_at TEXT,
  UNIQUE(shelf_id, book_id)
);

-- Reading history (imports + manual). Separate from shelves so imports never pollute curated lists.
CREATE TABLE IF NOT EXISTS reading_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  book_id INTEGER REFERENCES books(id),
  title TEXT NOT NULL,
  author TEXT,
  my_rating INTEGER,
  my_review TEXT,
  date_read TEXT,
  status TEXT,                    -- read | dnf | to-read | currently-reading
  tags TEXT,                      -- JSON (shelves/tags from source)
  source TEXT NOT NULL,           -- goodreads_csv | storygraph_csv | manual | interview
  raw TEXT,                       -- JSON original row
  imported_at TEXT NOT NULL,
  UNIQUE(title, author, source)
);

-- Conversations about one book (or about a whole slate when book_id is null), kept per session.
CREATE TABLE IF NOT EXISTS chats (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  book_id INTEGER REFERENCES books(id),
  session_id INTEGER REFERENCES sessions(id) ON DELETE CASCADE,
  messages TEXT NOT NULL,         -- JSON [{role, text, at}]
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_chats ON chats(book_id, session_id);

-- "Should I read this?" verdicts on a specific book, against the profile at that time.
-- Lines the reader underlined, notes while reading: strong evidence of what they respond to.
CREATE TABLE IF NOT EXISTS notes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  book_id INTEGER REFERENCES books(id),
  text TEXT NOT NULL,
  page INTEGER,
  kind TEXT NOT NULL DEFAULT 'quote',   -- quote | note
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS verdicts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  book_id INTEGER NOT NULL REFERENCES books(id),
  verdict TEXT NOT NULL,          -- JSON
  created_at TEXT NOT NULL
);

-- After-reading debriefs: the short interview right after finishing or dropping a book. Freshest evidence there is.
CREATE TABLE IF NOT EXISTS debriefs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  book_id INTEGER NOT NULL REFERENCES books(id),
  rec_id INTEGER REFERENCES recommendations(id) ON DELETE SET NULL,
  outcome TEXT NOT NULL,          -- finished | dropped
  rating INTEGER,
  page INTEGER,
  answers TEXT NOT NULL,          -- JSON {worked:[], bothered:[], fit_mood, warning, more_like, followup:{question, labels}}
  text TEXT,                      -- the reader's own words
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_debriefs_book ON debriefs(book_id);
`);

// Columns added after the first release (CREATE TABLE IF NOT EXISTS does not alter existing tables).
function addColumn(table, col, type) {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name);
  if (!cols.includes(col)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${col} ${type}`);
}
addColumn('sessions', 'anchors', 'TEXT');        // JSON: anchor-disambiguation questions for this session
addColumn('shelf_items', 'page', 'INTEGER');     // reading progress for "Reading now"
addColumn('books', 'digested_at', 'TEXT');       // when the review digest was written (stale digests are refreshed)
addColumn('recommendations', 'outcome', 'TEXT'); // JSON: {outcome, page, reason, rating, at} from the loop-closer screen
addColumn('recommendations', 'superseded_at', 'TEXT'); // set when "Same answers, different picks" replaces a slate; the rows stay as evidence
addColumn('recommendations', 'reaction', 'TEXT');      // love | hate: her take on the suggestion itself, separate from where the book is kept
addColumn('recommendations', 'reaction_note', 'TEXT');
// One afternoon "Love it" also saved the book and wrote the reaction into the note; split the two.
db.exec("UPDATE recommendations SET reaction = 'love', feedback_note = NULL WHERE feedback_note = 'Loved this suggestion'");
db.exec("UPDATE recommendations SET reaction = 'hate', reaction_note = NULLIF(substr(feedback_note, 23), ''), feedback_note = NULL WHERE feedback_note LIKE 'Hated the suggestion%'");
db.exec("UPDATE reading_history SET my_review = replace(my_review, '(Her answer in the taste trainer.)', '(Answered in the taste trainer.)') WHERE my_review LIKE '%(Her answer in the taste trainer.)%'");
// Authorless history rows: NULL never collides in UNIQUE(title, author, source), so re-imports duplicated them.
db.exec("UPDATE OR IGNORE reading_history SET author = '' WHERE author IS NULL");
// A run that was cut off (app closed mid-research) must not leave its session stuck as 'researching'.
db.exec("UPDATE sessions SET status = CASE WHEN EXISTS (SELECT 1 FROM recommendations r WHERE r.session_id = sessions.id) THEN 'recommended' ELSE 'interview' END WHERE status = 'researching'");

const SYSTEM_SHELVES = [
  ['Reading now', 'What I am reading at the moment', 1],
  ['Up next', 'Chosen, waiting for me', 2],
  ['Someday', 'Liked the recommendation, not for this moment', 3],
  ['Maybe', 'Intrigued but unsure', 4],
  ['Finished', 'Read it (rate it and tell the tool what you thought)', 5],
  ['Did not finish', 'Abandoned, with the reason', 6],
  ['Not for me', 'Rejected; the tool will stop suggesting these and learn from why', 7],
  ['Gifts', 'Books chosen for other people, with who they were for', 8],
];
for (const [name, description, sort] of SYSTEM_SHELVES) {
  db.prepare('INSERT OR IGNORE INTO shelves(name, kind, description, sort, created_at) VALUES (?, ?, ?, ?, ?)')
    .run(name, 'system', description, sort, now());
}

export function now() { return new Date().toISOString(); }
const J = (v) => (v == null ? null : JSON.stringify(v));
const P = (s) => { if (s == null) return null; try { return JSON.parse(s); } catch { return s; } };

// ---------- settings ----------
export function getSetting(key, fallback = null) {
  const r = db.prepare('SELECT value FROM settings WHERE key = ?').get(key);
  return r ? r.value : fallback;
}
export function setSetting(key, value) {
  db.prepare('INSERT INTO settings(key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(key, value ?? '');
}
export function allSettings() {
  return Object.fromEntries(db.prepare('SELECT key, value FROM settings').all().map((r) => [r.key, r.value]));
}

// ---------- profile facts ----------
export function setFact({ key, value, kind = 'trait', confidence = 0.8, source = 'answer', note = null, sessionId = null }) {
  db.prepare('UPDATE profile_facts SET active = 0 WHERE key = ? AND active = 1').run(key);
  db.prepare(`INSERT INTO profile_facts(key, value, kind, confidence, source, note, session_id, observed_at, active)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1)`).run(key, J(value), kind, confidence, source, note, sessionId, now());
}
export function getFacts({ kind = null, includeInactive = false } = {}) {
  let sql = 'SELECT * FROM profile_facts WHERE 1=1';
  const args = [];
  if (!includeInactive) sql += ' AND active = 1';
  if (kind) { sql += ' AND kind = ?'; args.push(kind); }
  sql += ' ORDER BY observed_at DESC';
  return db.prepare(sql).all(...args).map((r) => ({ ...r, value: P(r.value) }));
}
export function factHistory(key) {
  return db.prepare('SELECT * FROM profile_facts WHERE key = ? ORDER BY observed_at DESC').all(key).map((r) => ({ ...r, value: P(r.value) }));
}
export function deleteFact(id) { db.prepare('DELETE FROM profile_facts WHERE id = ?').run(id); }

// ---------- sessions & answers ----------
export function createSession(mode = 'full') {
  const r = db.prepare('INSERT INTO sessions(started_at, status, mode) VALUES (?, ?, ?)').run(now(), 'interview', mode);
  return Number(r.lastInsertRowid);
}
// Sessions opened and abandoned before the first answer are noise, not history: drop them once they are a few minutes old.
export function pruneEmptySessions(olderThanMinutes = 10) {
  const cutoff = new Date(Date.now() - olderThanMinutes * 60_000).toISOString();
  return db.prepare(`DELETE FROM sessions WHERE status = 'interview' AND started_at < ? AND NOT EXISTS (SELECT 1 FROM answers a WHERE a.session_id = sessions.id)`).run(cutoff).changes;
}
export function getSession(id) {
  const s = db.prepare('SELECT * FROM sessions WHERE id = ?').get(id);
  if (!s) return null;
  return { ...s, brief: P(s.brief), progress: P(s.progress), adaptive: P(s.adaptive), anchors: P(s.anchors) };
}
export function updateSession(id, patch) {
  const cols = []; const args = [];
  for (const [k, v] of Object.entries(patch)) { cols.push(`${k} = ?`); args.push(typeof v === 'object' && v !== null ? J(v) : v); }
  args.push(id);
  db.prepare(`UPDATE sessions SET ${cols.join(', ')} WHERE id = ?`).run(...args);
}
export function listSessions(limit = 30) {
  return db.prepare('SELECT * FROM sessions ORDER BY id DESC LIMIT ?').all(limit).map((s) => ({ ...s, brief: P(s.brief), progress: undefined, adaptive: undefined, anchors: undefined }));
}
export function addAnswer({ sessionId, qId, layer, question, options, answer, freeText = null, skipped = false }) {
  db.prepare(`INSERT INTO answers(session_id, q_id, layer, question, options, answer, free_text, skipped, asked_at)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(sessionId, qId, layer, question, J(options), J(answer), freeText, skipped ? 1 : 0, now());
}
export function getAnswers(sessionId) {
  return db.prepare('SELECT * FROM answers WHERE session_id = ? ORDER BY id').all(sessionId)
    .map((a) => ({ ...a, options: P(a.options), answer: P(a.answer) }));
}
export function recentAnswers(qId, limit = 5) {
  return db.prepare('SELECT a.*, s.started_at FROM answers a JOIN sessions s ON s.id = a.session_id WHERE a.q_id = ? AND a.skipped = 0 ORDER BY a.id DESC LIMIT ?')
    .all(qId, limit).map((a) => ({ ...a, options: P(a.options), answer: P(a.answer) }));
}

// ---------- books ----------
export function upsertBook(b) {
  const existing = b.goodreadsId ? db.prepare('SELECT id FROM books WHERE goodreads_id = ?').get(String(b.goodreadsId)) : null;
  const row = {
    goodreads_id: b.goodreadsId ? String(b.goodreadsId) : null, ol_key: b.olKey || null, title: b.title, author: b.author || null,
    year: b.originalYear || b.year || null, pages: b.pages || null, language: b.language || null, genres: J(b.genres || []),
    description: b.description || null, cover: b.cover || null, url: b.url || null, rating: b.rating ?? null,
    ratings_count: b.ratingsCount ?? null, rating_dist: J(b.ratingDist || null), reviews: J(b.reviews || []),
    extra: J({ awards: b.awards || [], series: b.series || [], subjects: b.subjects || [], authorBio: b.authorBio || null, titleComplete: b.titleComplete || null, olStats: b.olStats || null, hardcover: b.hardcover || null }),
    fetched_at: b.fetchedAt || now(),
  };
  if (existing) {
    const sets = Object.keys(row).map((k) => `${k} = ?`).join(', ');
    db.prepare(`UPDATE books SET ${sets} WHERE id = ?`).run(...Object.values(row), existing.id);
    return existing.id;
  }
  const r = db.prepare(`INSERT INTO books(${Object.keys(row).join(',')}) VALUES (${Object.keys(row).map(() => '?').join(',')})`).run(...Object.values(row));
  return Number(r.lastInsertRowid);
}
export function getBook(id) {
  const b = db.prepare('SELECT * FROM books WHERE id = ?').get(id);
  return b ? hydrateBook(b) : null;
}
export function getBookByGoodreadsId(gid) {
  const b = db.prepare('SELECT * FROM books WHERE goodreads_id = ?').get(String(gid));
  return b ? hydrateBook(b) : null;
}
export function findBookByTitle(title, author) {
  const b = db.prepare('SELECT * FROM books WHERE lower(title) = lower(?) AND (author IS NULL OR ? IS NULL OR lower(author) = lower(?)) LIMIT 1').get(title, author, author);
  return b ? hydrateBook(b) : null;
}
export function setReviewDigest(bookId, digest) {
  db.prepare('UPDATE books SET review_digest = ?, digested_at = ? WHERE id = ?').run(J(digest), now(), bookId);
}
export function digestStale(book) {
  if (!book.review_digest) return true;
  if (!book.review_digest.romance) return true; // digests from before romance/series/rating fields were added
  if (!book.digested_at) return true;           // new reviews arrived (e.g. Polish ones) since the digest was written
  const age = Date.now() - Date.parse(book.digested_at || book.fetched_at || 0);
  const recent = book.year && book.year >= new Date().getFullYear() - 1;
  return age > (recent ? 90 : 730) * 864e5;
}
export function hydrateBook(b) {
  return { ...b, genres: P(b.genres) || [], rating_dist: P(b.rating_dist), reviews: P(b.reviews) || [], review_digest: P(b.review_digest), extra: P(b.extra) || {} };
}
export function bookSummary(b) {
  // compact form for prompts (no full reviews)
  return { id: b.id, title: b.title, author: b.author, year: b.year, pages: b.pages, genres: b.genres, rating: b.rating, ratings_count: b.ratings_count };
}

// ---------- recommendations ----------
export function addRecommendation({ sessionId, bookId, rank, slot, fit }) {
  const r = db.prepare('INSERT INTO recommendations(session_id, book_id, rank, slot, fit, created_at) VALUES (?, ?, ?, ?, ?, ?)')
    .run(sessionId, bookId, rank, slot, J(fit), now());
  return Number(r.lastInsertRowid);
}
export function getRecommendations(sessionId) {
  return db.prepare(`SELECT r.*, (SELECT s2.name FROM shelf_items i2 JOIN shelves s2 ON s2.id = i2.shelf_id WHERE i2.book_id = r.book_id AND s2.name IN ('Reading now', 'Up next', 'Someday', 'Maybe', 'Finished', 'Did not finish', 'Not for me') LIMIT 1) AS shelf, b.title, b.author, b.year, b.pages, b.genres, b.cover, b.url, b.rating, b.ratings_count, b.description, b.review_digest, b.language FROM recommendations r JOIN books b ON b.id = r.book_id WHERE r.session_id = ? AND r.superseded_at IS NULL ORDER BY r.rank`)
    .all(sessionId).map((r) => ({ ...r, fit: P(r.fit), genres: P(r.genres) || [], review_digest: P(r.review_digest) }));
}
export function setRecommendationFeedback(id, feedback, note = null, outcome = null) {
  db.prepare('UPDATE recommendations SET feedback = ?, feedback_note = ?, outcome = COALESCE(?, outcome) WHERE id = ?').run(feedback, note, outcome ? J(outcome) : null, id);
}
// Her take on a suggestion (love | hate | null). It never moves the book anywhere.
export function setRecommendationReaction(id, reaction, note = null) {
  db.prepare('UPDATE recommendations SET reaction = ?, reaction_note = ? WHERE id = ?').run(reaction, reaction ? note : null, id);
}
// Where a suggested book is kept: on Up next, on Maybe, off this list, or (null) nowhere yet. Each press is undoable.
export const REMOVED_NOTE = 'Removed from the list';
// How many picks the "what happened" screen can actually ask about (the number shown on its links).
export function untoldCount() { return pendingFollowups(null, 1000, { all: true }).length; }
// One report row as the page needs it: the answer on the pick, her take, and the reading-state shelf the book is really on.
export function recommendationRow(id) {
  return db.prepare(`SELECT r.id, r.book_id, r.feedback, r.feedback_note, r.reaction, r.reaction_note,
    (SELECT s2.name FROM shelf_items i2 JOIN shelves s2 ON s2.id = i2.shelf_id WHERE i2.book_id = r.book_id AND s2.name IN ('Reading now', 'Up next', 'Someday', 'Maybe', 'Finished', 'Did not finish', 'Not for me') LIMIT 1) AS shelf
    FROM recommendations r WHERE r.id = ?`).get(id);
}
// What actually happened to a book. The quick Keep answers never overwrite one of these.
export const RECORDED_OUTCOMES = ['finished', 'dropped', 'not_for_me', 'already_read', 'started'];
export function placeRecommendation(id, place) {
  const rec = db.prepare('SELECT book_id, feedback, feedback_note FROM recommendations WHERE id = ?').get(id);
  if (!rec) return null;
  if (RECORDED_OUTCOMES.includes(rec.feedback)) throw Object.assign(new Error('This book already has an outcome. Change it from Past picks.'), { status: 409 });
  const off = (names) => db.prepare(`DELETE FROM shelf_items WHERE book_id = ? AND shelf_id IN (SELECT id FROM shelves WHERE name IN (${names.map(() => '?').join(',')}))`).run(rec.book_id, ...names);
  const shelf = (name) => { const s = db.prepare('SELECT id FROM shelves WHERE name = ?').get(name); if (s) addToShelf({ shelfId: s.id, bookId: rec.book_id, exclusiveStatus: true }); };
  const note = rec.feedback_note === REMOVED_NOTE ? null : rec.feedback_note; // a reason she typed stays when the book only changes shelf
  if (place === 'up_next') { shelf('Up next'); setRecommendationFeedback(id, 'saved', note); }
  else if (place === 'maybe') { shelf('Maybe'); setRecommendationFeedback(id, 'maybe', note); }
  else if (place === 'removed') { off(['Up next', 'Maybe']); setRecommendationFeedback(id, 'not_now', REMOVED_NOTE); }
  else { off(['Up next', 'Maybe']); setRecommendationFeedback(id, null); }
  return recommendationRow(id);
}
// Picks from earlier sessions that never got an outcome: the loop-closer screen asks about them. A pick she never
// touched is asked about from its third day (nothing has "happened" to a book suggested this morning) for three weeks
// and then lapses quietly; one she saved or started is asked about after a week.
export function pendingFollowups(excludeSessionId = null, limit = 6, { all = false } = {}) {
  // all: she asked for every pick without an outcome (from Past picks or the report), whatever its age.
  const young = all ? new Date(Date.now() + 864e5).toISOString() : new Date(Date.now() - 2 * 864e5).toISOString(), old = all ? '1970' : new Date(Date.now() - 21 * 864e5).toISOString();
  return db.prepare(`SELECT r.id, r.session_id, r.book_id, r.slot, r.fit, r.created_at, b.title, b.author, b.cover, b.pages, b.year, b.url, b.description, b.review_digest, s.mode
                     FROM recommendations r JOIN books b ON b.id = r.book_id JOIN sessions s ON s.id = r.session_id
                     WHERE r.slot NOT IN ('runner_up', 'exception') AND s.mode != 'gift' AND r.session_id != ? AND r.created_at < ? AND r.superseded_at IS NULL
                       AND COALESCE(r.reaction, '') != 'hate'
                       AND ((r.feedback IS NULL AND r.created_at > ? AND r.created_at < ?) OR (r.feedback IN ('saved', 'started') AND r.created_at < ?))
                     ORDER BY r.id DESC LIMIT ?`).all(excludeSessionId ?? -1, all ? young : new Date(Date.now() - 36e5).toISOString(), old, young, new Date(Date.now() - 7 * 864e5).toISOString(), limit)
    .map((r) => ({ ...r, fit: P(r.fit), description: (r.description || '').slice(0, 600), review_digest: compactDigest(P(r.review_digest)) }));
}
function compactDigest(d) {
  return d ? { one_line: d.one_line, first_100_pages: d.first_100_pages, who_loves_it: d.who_loves_it, who_should_skip: d.who_should_skip, appeal: d.appeal } : null;
}
// Every session that produced picks, newest first, with the picks and what became of each: the "Past picks" page.
export function listSessionsWithPicks(limit = 100) {
  const sessions = db.prepare("SELECT * FROM sessions WHERE status IN ('recommended', 'researching') ORDER BY id DESC LIMIT ?").all(limit)
    .map((s) => ({ ...s, brief: P(s.brief), progress: undefined, adaptive: undefined, anchors: undefined }));
  const picksStmt = db.prepare(`SELECT r.id, r.book_id, r.rank, r.slot, r.feedback, r.feedback_note, r.reaction, r.outcome, r.fit, b.title, b.author, b.cover, b.pages, b.year,
                                       (SELECT d.id FROM debriefs d WHERE d.book_id = r.book_id ORDER BY d.id DESC LIMIT 1) AS debrief_id
                                FROM recommendations r JOIN books b ON b.id = r.book_id WHERE r.session_id = ? AND r.superseded_at IS NULL ORDER BY r.rank`);
  return sessions.map((s) => ({
    ...s,
    reader_now: s.brief?.reader_now || s.summary || null, brief: undefined,
    picks: picksStmt.all(s.id).map((r) => { const f = P(r.fit) || {}; return { ...r, outcome: P(r.outcome), fit: { kind: f.kind, headline: f.headline, risk_for_you: f.risk_for_you } }; }),
  }));
}
// Every recommendation with its outcome, session state and book appeal: the "say versus do" evidence.
export function outcomeRows() {
  return db.prepare(`SELECT r.id, r.session_id, r.book_id, r.slot, r.feedback, r.feedback_note, r.outcome, r.fit, r.created_at, s.mode, s.started_at,
                            b.title, b.author, b.pages, b.year, b.review_digest
                     FROM recommendations r JOIN books b ON b.id = r.book_id JOIN sessions s ON s.id = r.session_id
                     WHERE r.slot NOT IN ('runner_up', 'exception') ORDER BY r.id`).all()
    .map((r) => ({ ...r, fit: P(r.fit), outcome: P(r.outcome), review_digest: P(r.review_digest) }))
    // A replaced slate stays as evidence, but a re-ranked list copies its rows, so within one session the same book
    // counts once (its newest row). The same book in another session is a different suggestion and is kept.
    .filter((r, _, all) => !all.some((x) => x.session_id === r.session_id && x.book_id === r.book_id && x.id > r.id));
}
// The owner's own past recommendations (gift slates are about someone else), including replaced slates.
export function pastRecommendations(limit = 60) {
  return db.prepare("SELECT r.book_id, r.feedback, r.feedback_note, r.reaction, r.reaction_note, r.created_at, b.title, b.author, b.goodreads_id FROM recommendations r JOIN books b ON b.id = r.book_id JOIN sessions s ON s.id = r.session_id WHERE s.mode != 'gift' ORDER BY r.id DESC LIMIT ?").all(limit);
}
// Everything the owner has read, shelved (other than Someday/Maybe) or been recommended: ids and title keys,
// so the pipeline can drop a candidate in code even when the model forgot the exclusion list.
export function knownBooks() {
  const ids = new Set(), gids = new Set(), keys = [];
  const add = (r) => { if (r.book_id) ids.add(r.book_id); if (r.goodreads_id) gids.add(String(r.goodreads_id)); if (r.title) keys.push({ title: r.title, author: r.author || '' }); };
  db.prepare("SELECT h.book_id, h.title, h.author, b.goodreads_id FROM reading_history h LEFT JOIN books b ON b.id = h.book_id WHERE h.status IS NULL OR h.status != 'to-read'").all().forEach(add);
  db.prepare("SELECT i.book_id, b.title, b.author, b.goodreads_id FROM shelf_items i JOIN shelves s ON s.id = i.shelf_id JOIN books b ON b.id = i.book_id WHERE s.name NOT IN ('Someday', 'Maybe', 'Gifts')").all().forEach(add);
  pastRecommendations(5000).forEach(add);
  return { ids, gids, keys };
}

// ---------- shelves ----------
export function listShelves() {
  return db.prepare(`SELECT s.*, (SELECT COUNT(*) FROM shelf_items i WHERE i.shelf_id = s.id) AS count FROM shelves s ORDER BY s.sort, s.id`).all();
}
export function createShelf(name, description = null) {
  const r = db.prepare('INSERT INTO shelves(name, kind, description, sort, created_at) VALUES (?, ?, ?, ?, ?)').run(name, 'custom', description, 100, now());
  return Number(r.lastInsertRowid);
}
export function deleteShelf(id) { db.prepare("DELETE FROM shelves WHERE id = ? AND kind = 'custom'").run(id); }
export function shelfItems(shelfId) {
  return db.prepare(`SELECT i.*, b.title, b.author, b.year, b.pages, b.genres, b.cover, b.url, b.rating, b.ratings_count, b.description
                     FROM shelf_items i JOIN books b ON b.id = i.book_id WHERE i.shelf_id = ? ORDER BY i.added_at DESC`).all(shelfId)
    .map((r) => ({ ...r, genres: P(r.genres) || [], my_verdict: P(r.my_verdict) }));
}
// Reading-state shelves: a book sits on at most one of them. Gifts is a system shelf but not a reading state.
export const STATUS_SHELVES = ['Reading now', 'Up next', 'Someday', 'Maybe', 'Finished', 'Did not finish', 'Not for me'];
export function isStatusShelf(shelf) { return !!shelf && STATUS_SHELVES.includes(shelf.name); }
export function addToShelf({ shelfId, bookId, note = null, exclusiveStatus = false }) {
  if (exclusiveStatus) {
    const statusShelves = db.prepare(`SELECT id FROM shelves WHERE name IN (${STATUS_SHELVES.map(() => '?').join(',')})`).all(...STATUS_SHELVES).map((s) => s.id);
    db.prepare(`DELETE FROM shelf_items WHERE book_id = ? AND shelf_id IN (${statusShelves.map(() => '?').join(',')}) AND shelf_id != ?`).run(bookId, ...statusShelves, shelfId);
  }
  db.prepare(`INSERT INTO shelf_items(shelf_id, book_id, note, added_at) VALUES (?, ?, ?, ?)
              ON CONFLICT(shelf_id, book_id) DO UPDATE SET note = COALESCE(excluded.note, shelf_items.note), updated_at = excluded.added_at`)
    .run(shelfId, bookId, note, now());
}
export function updateShelfItem(id, { note, my_rating, my_verdict, page }) {
  // A saved note must not wipe what the after-reading debrief stored in the same field (worked, bothered, debrief_id).
  if (my_verdict) { const cur = P(db.prepare('SELECT my_verdict FROM shelf_items WHERE id = ?').get(id)?.my_verdict); if (cur && typeof cur === 'object') my_verdict = { ...cur, ...my_verdict }; }
  db.prepare('UPDATE shelf_items SET note = COALESCE(?, note), my_rating = COALESCE(?, my_rating), my_verdict = COALESCE(?, my_verdict), page = COALESCE(?, page), updated_at = ? WHERE id = ?')
    .run(note ?? null, my_rating ?? null, my_verdict ? J(my_verdict) : null, page ?? null, now(), id);
}
export function shelfItemFor(bookId, shelfName) {
  return db.prepare('SELECT i.* FROM shelf_items i JOIN shelves s ON s.id = i.shelf_id WHERE i.book_id = ? AND s.name = ?').get(bookId, shelfName) || null;
}
export function removeFromShelf(id) { db.prepare('DELETE FROM shelf_items WHERE id = ?').run(id); }
// Books on "Reading now", with the pick that brought them when there was one (for the debrief entry on the home page).
export function readingNow() {
  return db.prepare(`SELECT i.id AS item_id, i.book_id, i.page, i.added_at, b.title, b.author, b.cover, b.pages,
                            (SELECT r.id FROM recommendations r WHERE r.book_id = i.book_id AND r.slot NOT IN ('runner_up', 'exception') ORDER BY r.id DESC LIMIT 1) AS rec_id
                     FROM shelf_items i JOIN shelves s ON s.id = i.shelf_id JOIN books b ON b.id = i.book_id WHERE s.name = 'Reading now' ORDER BY i.added_at DESC`).all();
}
export function shelvesForBook(bookId) {
  return db.prepare(`SELECT s.id, s.name, i.id AS item_id, (i.my_rating IS NOT NULL OR (i.my_verdict IS NOT NULL AND i.my_verdict NOT IN ('null', '{}', '{"text":""}'))) AS has_verdict FROM shelf_items i JOIN shelves s ON s.id = i.shelf_id WHERE i.book_id = ? ORDER BY s.sort, s.id`).all(bookId);
}
export function allShelvedBooks() {
  return db.prepare(`SELECT b.id, b.title, b.author, s.name AS shelf, i.note, i.my_rating, i.my_verdict, i.added_at
                     FROM shelf_items i JOIN books b ON b.id = i.book_id JOIN shelves s ON s.id = i.shelf_id ORDER BY i.added_at DESC`).all()
    .map((r) => ({ ...r, my_verdict: P(r.my_verdict) }));
}

// ---------- notes and quotes ----------
export function addNote({ bookId, text, page = null, kind = 'quote' }) {
  const r = db.prepare('INSERT INTO notes(book_id, text, page, kind, created_at) VALUES (?, ?, ?, ?, ?)').run(bookId || null, text, page, kind, now());
  return Number(r.lastInsertRowid);
}
export function listNotes({ bookId = null, limit = 200 } = {}) {
  return bookId
    ? db.prepare('SELECT n.*, b.title, b.author FROM notes n LEFT JOIN books b ON b.id = n.book_id WHERE n.book_id = ? ORDER BY n.id DESC LIMIT ?').all(bookId, limit)
    : db.prepare('SELECT n.*, b.title, b.author FROM notes n LEFT JOIN books b ON b.id = n.book_id ORDER BY n.id DESC LIMIT ?').all(limit);
}
export function deleteNote(id) { db.prepare('DELETE FROM notes WHERE id = ?').run(id); }

// Books the reader has a signal on (history rating/status, shelf verdict, recommendation outcome) joined to digests: the appeal fingerprint.
export function signalBooks() {
  const rows = [];
  for (const h of db.prepare('SELECT h.*, b.review_digest, b.pages FROM reading_history h JOIN books b ON b.id = h.book_id WHERE b.review_digest IS NOT NULL').all())
    rows.push({ book_id: h.book_id, title: h.title, source: 'history', rating: h.my_rating, finished: h.status === 'read', dnf: h.status === 'dnf', pages: h.pages, digest: P(h.review_digest) });
  for (const i of db.prepare(`SELECT i.*, s.name AS shelf, b.title, b.review_digest, b.pages FROM shelf_items i JOIN shelves s ON s.id = i.shelf_id JOIN books b ON b.id = i.book_id WHERE s.name IN ('Finished', 'Did not finish', 'Not for me') AND b.review_digest IS NOT NULL`).all())
    rows.push({ book_id: i.book_id, title: i.title, source: 'shelf', rating: i.my_rating, finished: i.shelf === 'Finished', dnf: i.shelf === 'Did not finish', rejected: i.shelf === 'Not for me', pages: i.pages, digest: P(i.review_digest) });
  for (const r of db.prepare(`SELECT r.book_id, r.feedback, r.outcome, b.title, b.review_digest, b.pages FROM recommendations r JOIN books b ON b.id = r.book_id JOIN sessions s ON s.id = r.session_id WHERE r.feedback IN ('finished', 'dropped') AND s.mode != 'gift' AND b.review_digest IS NOT NULL`).all())
    rows.push({ book_id: r.book_id, title: r.title, source: 'outcome', rating: P(r.outcome)?.rating || null, finished: r.feedback === 'finished', dnf: r.feedback === 'dropped', pages: r.pages, digest: P(r.review_digest) });
  for (const d of db.prepare(`SELECT d.book_id, d.outcome, d.rating, b.title, b.review_digest, b.pages FROM debriefs d JOIN books b ON b.id = d.book_id WHERE b.review_digest IS NOT NULL ORDER BY d.id`).all())
    rows.push({ book_id: d.book_id, title: d.title, source: 'debrief', rating: d.rating || null, finished: d.outcome === 'finished', dnf: d.outcome === 'dropped', pages: d.pages, digest: P(d.review_digest) });
  // A debrief is the reader's own fresh account and wins; a shelf verdict beats an import.
  const seen = new Map();
  const weight = { history: 0, outcome: 1, shelf: 2, debrief: 3 };
  for (const r of rows) { const k = r.book_id; if (!seen.has(k) || weight[r.source] >= weight[seen.get(k).source]) seen.set(k, r); }
  return [...seen.values()];
}

// ---------- after-reading debriefs ----------
export function addDebrief({ bookId, recId = null, outcome, rating = null, page = null, answers = {}, text = null }) {
  const r = db.prepare('INSERT INTO debriefs(book_id, rec_id, outcome, rating, page, answers, text, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    .run(bookId, recId, outcome, rating, page, J(answers), text, now());
  return Number(r.lastInsertRowid);
}
export function listDebriefs({ bookId = null, limit = 100 } = {}) {
  const sql = `SELECT d.*, b.title, b.author, b.cover, b.pages, b.review_digest FROM debriefs d JOIN books b ON b.id = d.book_id ${bookId ? 'WHERE d.book_id = ?' : ''} ORDER BY d.id DESC LIMIT ?`;
  return db.prepare(sql).all(...(bookId ? [bookId, limit] : [limit])).map((d) => ({ ...d, answers: P(d.answers) || {}, review_digest: P(d.review_digest) }));
}
export function latestDebrief(bookId) { return listDebriefs({ bookId, limit: 1 })[0] || null; }
export function getDebrief(id) {
  const d = db.prepare('SELECT d.*, b.title, b.author, b.cover, b.pages, b.review_digest FROM debriefs d JOIN books b ON b.id = d.book_id WHERE d.id = ?').get(id);
  return d ? { ...d, answers: P(d.answers) || {}, review_digest: P(d.review_digest) } : null;
}
export function updateDebriefAnswers(id, answers) { db.prepare('UPDATE debriefs SET answers = ? WHERE id = ?').run(J(answers), id); }

// ---------- reading history ----------
export function addHistory(h) {
  db.prepare(`INSERT INTO reading_history(book_id, title, author, my_rating, my_review, date_read, status, tags, source, raw, imported_at)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
              ON CONFLICT(title, author, source) DO UPDATE SET my_rating = excluded.my_rating, my_review = excluded.my_review, date_read = excluded.date_read, status = excluded.status, tags = excluded.tags`)
    .run(h.bookId || null, h.title, h.author || '', h.myRating ?? null, h.myReview || null, h.dateRead || null, h.status || 'read', J(h.tags || []), h.source, J(h.raw || null), now());
}
// Her own account of a book in the history (source "interview"), if there is one: a later, shorter save must not wipe its words.
export function interviewHistory(title, author) {
  return db.prepare("SELECT * FROM reading_history WHERE title = ? AND author = ? AND source = 'interview'").get(title, author || '') || null;
}
// "Years ago" has no date to sort on. The mark keeps such a book out of "read in this period" counts.
export function markHistoryWhen(title, author, when) { db.prepare("UPDATE reading_history SET raw = ? WHERE title = ? AND author = ? AND source = 'interview'").run(when === 'older' ? J({ read_when: 'older' }) : null, title, author || ''); }
export function linkHistoryBook(id, bookId) { db.prepare('UPDATE reading_history SET book_id = ? WHERE id = ?').run(bookId, id); }
export function listHistory({ limit = 500 } = {}) {
  return db.prepare('SELECT * FROM reading_history ORDER BY COALESCE(date_read, imported_at) DESC LIMIT ?').all(limit).map((r) => ({ ...r, tags: P(r.tags) || [] }));
}
export function deleteHistory(id) { db.prepare('DELETE FROM reading_history WHERE id = ?').run(id); }
export function historyStats() {
  const r = db.prepare('SELECT COUNT(*) AS n, SUM(CASE WHEN my_rating >= 4 THEN 1 ELSE 0 END) AS loved, SUM(CASE WHEN my_rating <= 2 AND my_rating > 0 THEN 1 ELSE 0 END) AS disliked FROM reading_history').get();
  return r;
}

// ---------- chats ----------
export function getChat(bookId, sessionId) {
  // A book's conversation continues across sessions: outside a session, pick up the most recent one about that book.
  const r = sessionId
    ? db.prepare('SELECT * FROM chats WHERE book_id IS ? AND session_id IS ? ORDER BY id DESC LIMIT 1').get(bookId ?? null, sessionId)
    : db.prepare('SELECT * FROM chats WHERE book_id IS ? ORDER BY updated_at DESC LIMIT 1').get(bookId ?? null);
  return r ? { ...r, messages: P(r.messages) || [] } : null;
}
export function saveChat({ id, bookId, sessionId, messages }) {
  if (id) { db.prepare('UPDATE chats SET messages = ?, updated_at = ? WHERE id = ?').run(J(messages), now(), id); return id; }
  const r = db.prepare('INSERT INTO chats(book_id, session_id, messages, created_at, updated_at) VALUES (?, ?, ?, ?, ?)').run(bookId ?? null, sessionId ?? null, J(messages), now(), now());
  return Number(r.lastInsertRowid);
}
export function clearChat(id) { db.prepare('DELETE FROM chats WHERE id = ?').run(id); }

// ---------- verdicts ----------
export function addVerdict(bookId, verdict) {
  const r = db.prepare('INSERT INTO verdicts(book_id, verdict, created_at) VALUES (?, ?, ?)').run(bookId, J(verdict), now());
  return Number(r.lastInsertRowid);
}
export function latestVerdict(bookId) {
  const r = db.prepare('SELECT * FROM verdicts WHERE book_id = ? ORDER BY id DESC LIMIT 1').get(bookId);
  return r ? { ...r, verdict: P(r.verdict) } : null;
}
export function recentVerdicts(limit = 20) {
  return db.prepare('SELECT v.*, b.title, b.author, b.cover FROM verdicts v JOIN books b ON b.id = v.book_id ORDER BY v.id DESC LIMIT ?').all(limit).map((r) => ({ ...r, verdict: P(r.verdict) }));
}

// ---------- mood log (state answers per session, oldest first) ----------
const MOOD_QS = ['mood_now', 'need_now', 'demand_now', 'tone_now', 'safe_now', 'time_now', 'life_now', 'familiar_now'];
export function moodLog(limit = 60) {
  const rows = db.prepare(`SELECT a.session_id, s.started_at, s.status, a.q_id, a.answer, a.free_text, a.options
                           FROM answers a JOIN sessions s ON s.id = a.session_id
                           WHERE a.layer = 'checkin' AND a.skipped = 0 AND a.q_id IN (${MOOD_QS.map(() => '?').join(',')})
                           ORDER BY a.session_id DESC, a.id`).all(...MOOD_QS);
  const by = new Map();
  for (const r of rows) {
    if (!by.has(r.session_id)) { if (by.size >= limit) break; by.set(r.session_id, { session_id: r.session_id, at: r.started_at, status: r.status }); }
    const e = by.get(r.session_id);
    const opts = P(r.options) || [];
    const ans = P(r.answer);
    const label = (id) => opts.find((o) => o.id === id)?.label || String(id);
    const key = r.q_id.replace(/_now$/, '');
    if (['demand', 'tone', 'safe'].includes(key)) e[key] = Number(ans) || null;
    else if (Array.isArray(ans)) e[key] = ['mood', 'need', 'time'].includes(key) ? ans.map(label).join(' + ') : ans.map(label); // several moods or needs read as one line
    else e[key] = ans != null ? label(ans) : null;
    e[key + '_id'] = ans;
    if (r.free_text) e[key + '_text'] = r.free_text;
  }
  return [...by.values()].sort((x, y) => x.at.localeCompare(y.at));
}

// Evidence stamp: changes whenever something the Reader DNA depends on changes.
export function evidenceStamp() {
  const r = db.prepare(`SELECT (SELECT COUNT(*) FROM answers) AS a, (SELECT COUNT(*) FROM reading_history) AS h,
    (SELECT COUNT(*) || '/' || COALESCE(MAX(updated_at), '') FROM shelf_items) AS s,
    (SELECT COUNT(*) FROM recommendations WHERE feedback IS NOT NULL) AS f, (SELECT COUNT(*) FROM debriefs) AS d`).get();
  return `${r.a}|${r.h}|${r.s}|${r.f}|${r.d}`;
}
