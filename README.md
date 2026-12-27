<p align="center"><img src="docs/banner.svg" alt="Book Finder" width="100%"></p>

# Book Finder

A readers' advisor in a box. It interviews you the way a good librarian would, mostly with closed questions and always with room for your own words, then reads what real readers wrote about every candidate and gives you a ranked list of books for right now, best fit first, each with a fit number, the reasons and the risks. Ask it anything about a pick. Let it judge a book you already have in mind. Or ask for a reading path: two to four books in order that take you from where you are to where you want to be.

It runs on your own computer, keeps everything in one SQLite file, and uses your **Claude Max** login through the Claude Agent SDK. No API key, no per-token bill, no account anywhere.

<p align="center"><img src="docs/screenshots/home.jpg" alt="The home page: what should you read next, with the five ways to start" width="100%"></p>

## What makes it different

- **Mood, not genre.** The interview asks what the book must do for you tonight (distract, comfort, sit with it, thrill, make you think, make you laugh) and translates everything into the appeal vocabulary librarians use: pace, tone, style, character, storyline.
- **Reviews, not ratings.** Every candidate gets its real Goodreads page: description, the full one-to-five star spread, the most-liked reviews and twenty of the one- and two-star ones. A model reads them and writes what readers love, what they complain about, who should skip it and how the first hundred pages feel.
- **Honest about the risk.** Each pick names the single most likely reason you would abandon it, and the candidates dropped after reading reviews are listed with the reason.
- **Today's craving outranks your taste.** You can love classic British novels and want vampire trash tonight. The craving decides the kind of book; your lasting taste only chooses the best book of that kind for you. Every book carries two numbers: the fit for today and the fit in general.
- **Must-haves are rules, and they mean what you mean.** Say what the book must have this time ("romance", "high fantasy", "a clever heroine") and the tool first asks what exactly you mean by each one (is a romantic subplot enough, or must it be the main story?). Every book on the list passes those tests as you defined them. When too few do, it searches a second time; when that fails too it says so plainly, shows which rule ruled out the most books, and asks for one example of a book that has it all, or lets you relax a rule. Near misses are shown apart, never slipped in.
- **More choice, less reading.** Up to eight books, one line each: title, how it differs from the others ("warmest", "more plot, sooner"), a fit number and small labels that answer your first questions. Romance and series are always there; the other labels follow the search (spice and the lead for a romance, twists and violence for a thriller), plus any you pin in Settings. The full case opens on a tap.
- **Adjust without starting over.** "More romance", "better written", "less like this one", or your own words: the books already researched are ranked again in about a minute, with no new research.
- **Teach it with books you know.** The taste trainer shows well-known books in and around your territory; one tap says loved, fine, hated or not read, and a second says how you loved it (a treat, comfort, a serious read, a thrill). Rated books are never suggested, and the ones you loved and hated get their real reviews read so they count in appeal terms.
- **A fast pick.** When earlier searches have left enough researched books behind, the summary screen offers a pick among those in about five minutes, with no new research.
- **Watch it work, and overrule it.** During the research every candidate appears with its cover and a line on what it is, and you see which ones are set aside and why. "Keep it in" puts any of them on your list whatever the tool decides; afterwards "Add it anyway" does the same for anything it left out.
- **A second look before you see it.** Every book is checked by the same "Should I read this?" judge the book page uses, so the list and the verdicts agree. Only *yes* and *probably* make the list; you may get two books instead of eight.
- **Trait and state.** Your taste is asked once and kept with its date. Your mood is asked every time. The tool learns which one to trust by watching what you actually finish.
- **Reading paths.** An arc of books over weeks, each one a step, with checkpoints and swaps.

<p align="center"><img src="docs/screenshots/path.jpg" alt="A reading path: three stages with checkpoints, swaps and transitions" width="100%"></p>

<p align="center"><img src="docs/screenshots/dna.jpg" alt="Reader DNA: mood over time, what you say versus what you do, the appeal fingerprint" width="100%"></p>

## Run

```
start.cmd
```

or `npm start`, then open http://localhost:3737. Data lives in `data/bookfinder.db` (SQLite). Back it up by copying the file.

Requirements: Node 22.13+ (24 installed), Claude Code CLI logged in (`claude auth status`). Do **not** set `ANTHROPIC_API_KEY` in your environment or the app will bill an API key instead of using the subscription.

## How it works

1. **Taste profile** (once, editable): loved books and *why*, abandoned books and *why*, "doorway" (story/character/setting/language/ideas), pace and prose preference, feel-vs-think, dealbreakers (hard filters), turn-offs (soft penalties), languages, formats, films/series/games as taste proxies.
2. **Check-in** (every session, ~13 questions): mood (up to three of thirteen states in four groups, because calm, tired, bored and numb lead to different books), what the book must *do* (distract / comfort / sit with it / thrill / think / laugh / awe / learn / feel / pure indulgence), what you feel like reading today (earlier wishes are offered as one-tap chips), effort available, how you will read it, light-dark, safe-disturbing, familiar-strange, fiction/nonfiction, life context, last book, free-text itch. Quick mode asks 8.
3. **Adaptive follow-ups** (2-3, generated by Claude): resolves contradictions, "pick one of these two blurbs" pairs, clarifies your free text.
4. **Brief**: Claude translates everything into appeal terms (pace, tone, style, character, storyline, moods), constraints, hard excludes, anchors and anti-anchors, and designs the slate (safe bet, stretch, wildcard, short/comfort).
5. **Long list**: 12-22 real candidates, excluding everything you have read, shelved, been shown or rejected.
6. **Real data**: for each candidate, the Goodreads page (description, genres, rating distribution, the 30 most-liked real reviews), Open Library subjects, optional Hardcover crowd moods, and for Polish sessions lubimyczytac.pl ratings (1-10) and Polish reviews. Cached forever per book.
7. **Review digests**: Claude reads the real reviews per book: praise, complaints, who loves it, who should skip, how the first 100 pages read, content notes, verbatim quotes. Cached per book.
8. **Final slate**: up to 5 picks (no quota: fewer when fewer deserve it) with slot, headline, "why now", what readers love and complain about, the single biggest risk *for you*, read-if / skip-if, how to approach the opening, plus runners-up and the candidates dropped after reading reviews (with reasons).
9. **Second look**: each pick, runner-up and exception gets a full "Should I read this?" verdict against today's check-in and must-haves. Picks that fail it move down or out, with the reason; runners-up it likes move up. The verdicts are saved, so a book page shows the same answer. Switch it off in Settings for faster, looser slates.

Every answer is stored with a timestamp. Trait answers are superseded, never overwritten, so drift stays visible. State answers (mood, need) are kept per session.

## Reading paths

"A reading path" on the home page asks where you are, where you want to be in a few weeks, how many books (two to four), how long, and how the books should connect (by feeling, by a thread, by contrast, by world). The tool designs an arc with one stage per book, finds candidates for every stage, reads the real reviews, and puts the books in order. Each stage comes with a checkpoint ("if by page 60 the diary structure bores you, take the alternate"), a transition into the next book, and a swap. You can also name a book to build toward; the earlier stages then prepare for its specific demands.

## The book in hand

Once you are reading something, the home page opens with it: the page you are on, "Finished it", "Dropped it", "Is it worth continuing?", and a one-tap check-in (pulling me in, not sure yet, losing me). "Losing me" offers the two honest exits, which the tool treats differently: park it for another mood (it moves to Someday), or drop it (a short debrief follows). Under it sits the Up next shelf as covers, best fit first.

## Closing the loop

At the start of every new session the tool shows the books it last suggested and asks what happened (picks you never touched are asked about for three weeks and then lapse quietly; ones you saved or started are asked about after a week): finished (rate it), dropped (around which page), not started yet, or not interested after all. One screen per book, number keys, with "Remind me what it was" (the description, why it was suggested, the risk the tool named) and a link to the book page. This is where the tool learns most.

**After reading.** Finished or dropped leads straight into a two-minute debrief while it is fresh: what did the work (the people, the voice, the pull, the atmosphere, the ideas, the feeling, the shape), what bothered you (slow start, dragged, prose, people, too dark, too light, predictable, confusing, the ending, unwanted content, wrong moment), did it do the job you needed, was the risk the tool named the actual problem, what next (more by the author, more of this feeling, something different, never again), and your own words. Then one more question written for that book by the model, from the reviews and what you just said ("You liked Lara but not the king: what held him back?"). Debriefs can also start from the home page (Reading now), any book page ("Finished it" / "Did not finish"), the Finished and Did not finish shelves, and Past picks, so books you read outside a recommendation count too. The debrief is stored as the strongest evidence there is: the brief reads it before anything else, the ranker is told what bothered you recently and penalises candidates whose complaints match, the Reader DNA rebuild weighs it above self-described taste, and the "Should I read this?" verdict sees it. Patterns ("what bothered you most often", "the tool's warning was right 3 of 5 times") appear on the Reader DNA page.

**Past picks** (in the top bar) lists every report the tool has written, newest first, with how it read you that day and every book: outcome, rating, debrief, and a "What happened?" / "Change" button to record or correct any of it. Each report opens in full; the results page carries the same buttons per book. The home page shows how many picks are waiting for an outcome; "Report" and "Reader DNA" show what the answers add up to:

- **What you say versus what you do**: what you asked for in each mood against what you actually finished, with the appeal factors of the finished and the dropped books.
- **Appeal fingerprint**: finish rate and your average rating per appeal factor (pace, tone, style, moods, length, demand), across every book with a verdict and a review digest.
- **Reading report**: month, quarter or year. Picks, finished, dropped and why, which kinds of picks worked, the tool's own confidence when it was right and when it was wrong, how your asks drifted. "Write the report" adds a narrative.

Imported history becomes evidence once it has real data: "Enrich 20 books" on the History page fetches the Goodreads page and reviews for your five-star, one- and two-star and abandoned books, twenty at a time.

## A book you found yourself

Not every book comes from a report. One from the library, a friend or a shop goes in through **Add it** on the home page, **+ Add a book** on any status shelf, or `#add`.

1. **Find it.** The search looks in the app first, then Goodreads, then Open Library when Goodreads gives nothing. Nothing found: type the title by hand. A hand-added book can be joined to its Goodreads page later from its own page ("Find its Goodreads page"), keeping everything you said about it.
2. **Say where you are with it**: finished, stopped, reading it, want to read it, or looked and put it back. If the tool already knows the book (a shelf, a trainer answer, an imported rating, an earlier pick), it says so first and does not ask twice.
3. **A few questions chosen for that case.** Finished: stars, when you read it (a book from years ago is asked less, "as far as you remember"), what worked, what bothered you, what kind of read it was for you (a treat, comfort, a serious read, a thrill, to learn something, out of duty), what next. A low rating also asks whether the fault lay with the book, the moment, or the whole kind, so one bad library pick does not condemn a genre. Want to read: what drew you, and which shelf. Put back: what put you off.
4. **One question written for you.** The model reads your answers against the whole profile and asks the one thing that settles a contradiction ("you usually mark down light books, yet this got five stars: what carried it?").
5. **What the tool takes from it.** A short reading of what this book changes in its picture of you, with how much weight one book deserves. It counts only after you press *That is right*; *Not quite* drops it and keeps your own answers.

Everything lands where the rest of the tool already reads: the shelf, the reading history, a debrief (marked as your own find), and one profile fact. The book is never suggested again, and if the tool had judged it earlier, its verdict is kept beside your answer so it can see where it was wrong. A rating or notes already on a shelf are never replaced without asking.

## Anchors

After the taste questions the tool reads the books you said you loved and abandoned and asks one closed question per book: which part did the work (the solitude, the prose, the slow reveal), or what killed it. Librarians always ask this; the brief uses the answers instead of guessing.

## Talking about a book

Every pick on a results page, and every book page, has **Ask about this book**: a conversation grounded in the real reviews, the digest, your profile and (on a results page) the rest of the slate. Starter questions cover the usual worries: how slow the opening is, how dark it gets, whether anything in it would bother you, comparisons with the other picks, Polish editions and audiobooks. Spoilers only when you ask for them. The conversation can look things up on the web for facts outside the reviews (editions, narrators, sequels); switch that off in Settings if you want faster answers. **Ask about these picks** on a results page talks about the whole slate.

**Reading companion**: on a book page, set "I am on page N". From then on the conversation keeps everything after that page secret, and "Is it worth continuing?" is answered from what reviewers say about the later parts and from your own history of dropping books, with honest permission to stop. The same page takes lines you underlined; they feed the Reader DNA. "More by this author" ranks the author's other books for you.

Every pick and book page also answers the questions readers ask first: **romance** (none, a hint, a subplot or at the centre; who, which tropes, how spicy, what readers thought of it), **series** (standalone, book 1 of a finished trilogy, ends on a cliffhanger) and **why the rating is what it is**.

## Should I read this?

"Check a book" (or the box on the home page) takes a title, fetches its real reviews, and gives a verdict against your whole profile including your latest check-in: Yes / Probably / Maybe / Probably not / No, a fit percentage, what you will love, what will bother you, the biggest risk, the best moment to read it, and sometimes a better alternative for the same itch. Verdicts are kept on the book page; "Judge again" after your taste or mood changes.

## For someone else

"A gift for someone else" asks eight questions about the recipient (who they are, what they loved, what they would hate, how much they read, the occasion, what the book should do, language and format). Your own profile stays out of it. Picks go to the Gifts shelf with a note of who they were for.

## Where to get it

Every pick and book page has links to Goodreads, Google Books, Open Library, StoryGraph, Libby/OverDrive, Audible, lubimyczytac.pl, Legimi and Empik. "Check for a Polish edition" looks the book up on lubimyczytac.pl and records the Polish title, the translator, the rating and whether an audiobook exists.

## Audio

If you answer "mostly as audio" or pick the audio format, the review digests note what readers said about the narration, the long list avoids books that depend on footnotes, maps or typography, and every pick carries an "As audio" line.

## Export

On a results page: **Copy as text** (Markdown, ready for a note or a message), **Download .md**, or **Print** for a clean sheet without buttons.

## Choosing from what you saved

On **Up next**, **Someday** and **Maybe**, "Which of these fits me right now?" ranks only the books already on that shelf against how you are now (a few words, or your latest check-in), with a verdict and one caution per book, and moves the winner to Reading now in one click. Books that already have a verdict start from it, and any change is explained.

## Shelves and learning

System shelves: Reading now, Up next, Someday, Maybe, Finished, Did not finish, Not for me. Add custom shelves ("Beach", "For when sad", "Gifts"). Finished items take a rating and a verdict; DNF and Not-for-me take a reason. All of it feeds the **Reader DNA** rebuild (Reader DNA page), which infers stable patterns with confidence levels you can delete.

Import your **Goodreads** or **StoryGraph** export CSV (History page) or any CSV with Title, Author, Rating columns. Imports are never recommended again. Rereads are the one exception: when the need is comfort, the long list may include one of your own loved books, marked as a reread.

The Reader DNA also **rebuilds itself once a week** while the app is running, but only when there is new evidence (answers, shelf verdicts, history, feedback). Switch it off in Settings. The Reader DNA page shows **Mood over time**: effort, light/dark and safe/disturbing per check-in as small charts, with the mood and need in words, plus a few plain-language patterns (what you most often arrive as, what you ask for on harder days).

## Using it

- One question per screen. Press 1 to 9 to answer, Enter to continue, Backspace or the Back button to go back. Single-choice questions advance by themselves; multi-choice and free text wait for Continue.
- "Other / my own words" is under every question and is read as the strongest signal.
- Light theme by default; the circle in the header switches to dark.
- Covers are fetched through the app and cached in `data/covers`, so they load even when the image host is slow.

## Settings

Per-step model tiers (fast = Haiku, smart = Sonnet, best = Opus, max = Fable) including conversations and verdicts, web search on/off for the candidate step and for conversations, weekly automatic Reader DNA rebuild on/off, number of adaptive questions, optional Hardcover API token. A full run takes roughly 4-7 minutes with the defaults; the progress page updates live and you can leave it.

## Security and privacy

- The server binds to `127.0.0.1` only and has no accounts: anyone who can run programs on your computer can use it. Do not expose the port (no port-forwarding, no `0.0.0.0`).
- The API refuses state-changing requests that carry a foreign `Origin` or `Referer`, and accepts JSON bodies only, so a web page you happen to visit cannot drive the app through your browser.
- The cover proxy fetches `https` image URLs only, refuses private and loopback hosts, refuses redirects that land on a private host, and keeps only responses that are images.
- Home-network mode is off by default. When you turn it on in Settings, the app also listens on your local network, and any other device must first open a one-time link that carries a secret token; the token is set as an HttpOnly cookie and checked on every request. Loopback requests never need it. Use it only on a network you trust and never forward the port.
- A copy of the database is written to `data/backups` every day the app starts (seven kept). Settings has "Export everything" (JSON, without tokens) and an import that merges or replaces.
- Everything personal lives in `data/` (database, cached covers, settings including an optional Hardcover token). That folder is git-ignored; never commit it. Back it up by copying the file.
- The model is called through your own Claude Code login; nothing is sent anywhere except Anthropic (your answers and the review material for the book in question), Goodreads, Open Library, lubimyczytac.pl and Hardcover (searches and book pages), and the web search the model may run for a conversation.
- This repository contains no reader data. To report a security problem, open an issue.

## Data sources and their terms

- Open Library (free API, polite rate) for search and metadata.
- Goodreads pages for reviews and rating spreads. There is no Goodreads API; this reads the public page's embedded JSON, and asks the page's own review endpoint for twenty one- and two-star reviews so that complaints rest on real critical reviews, not only on the most-liked ones. Goodreads' terms disallow automated gathering, so this is personal, low-volume (one page per book, cached, throttling respected with retries), and it may break if the page layout changes. A health check runs ten seconds after start and the home page warns when a parser fails; `npm test` runs the parsers against saved fixtures, and `npm run fixtures` refreshes them.
- lubimyczytac.pl (Polish) likewise: public page JSON-LD, personal use, same caveat.
- Hardcover.app: optional, sanctioned for personal use, needs a free token.

## Layout

```
src/server.js            HTTP + API (localhost only)
src/db.js                SQLite schema and queries
src/llm.js               Claude via Agent SDK (Max login), concurrency gate
src/questions.js         question bank (trait + state layers)
src/prompts.js           appeal vocabulary, principles, JSON schemas, system prompts
src/pipeline/interview.js  next-question logic, adaptive follow-ups
src/pipeline/recommend.js  brief -> long list -> enrich -> digest -> rank
src/pipeline/reflect.js    Reader DNA rebuild, CSV import
src/pipeline/talk.js       conversations about a book or slate, "should I read this?" verdicts, Markdown export, weekly auto-rebuild
src/pipeline/insights.js   loop closer outcomes, after-reading debriefs, reports, history enrichment, "which book by this author next"
src/pipeline/evidence.js   say-versus-do and the appeal fingerprint (pure functions over the database)
src/ops.js                 backups, parser health check, export/import, home-network mode
tests/                     node --test suite with saved parser fixtures
src/sources/*.js         goodreads, openlibrary, lubimyczytac, hardcover, googlebooks
web/                     vanilla single-page UI
```
