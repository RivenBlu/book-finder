# Design notes

Why the tool is built the way it is. Sources are summarised; the research behind them came from readers'-advisory literature (Saricks, Wyatt, Pearl), NoveList's appeal taxonomy, StoryGraph and Whichbook, mood-management psychology, and recommender-systems work on diversity, serendipity and explanation.

## 1. Ask about appeal, not genre
Librarians found decades ago that readers do not want "another spy novel"; they want the same *pacing*, *tone*, *characterization*, *storyline* and *frame*. Genre is a soft signal only. The whole prompt chain (`src/prompts.js`) speaks NoveList-style appeal vocabulary, and the brief translates every answer into those terms.

## 2. Trait vs state
Taste is stable; what you need tonight is not. Two layers:
- **Trait** ("Reader DNA"): asked once, confirmable later with the previous answer shown, superseded rather than overwritten so drift is visible.
- **State**: mood, need, effort, time, light/dark, safe/disturbing, novelty, life context. Asked every session, stored per session.
State wins for "which book now"; trait vetoes (dealbreakers).

## 3. Negative signal is worth more than positive
Dislikes, abandoned books and dealbreakers predict failure better than likes predict success. The interview asks for abandoned books with reasons, hard dealbreakers (filters) and soft turn-offs (penalties). The ranking step matches each candidate's 1-3 star review themes against those turn-offs and says so explicitly.

## 4. Mood management, not mood repair by default
A low mood may want distraction, comfort, or company in the dark. The check-in asks "what should the book DO" (distract / comfort / sit with it / thrill / think / laugh / awe / learn / feel) instead of assuming cheer-up.

## 5. Short, closed, with an escape hatch
Survey telemetry shows completion drops steeply past ~15 items and ~7 minutes; forced-choice beats Likert on completion. Check-in is ~12 closed items (quick mode 6), then 2-3 LLM follow-ups, each with an "Other / my own words" box because free text is where the best signal lives. Keyboard 1-9 selects.

## 6. Adaptive follow-ups do real work
Claude designs the last questions from the whole context: reconcile contradictions, pairwise "which of these two blurbs tonight", clarify free text, probe a dealbreaker made relevant by the mood. It never asks what is already known.

## 7. Real data per candidate, cached forever
Ratings cluster at 3.8-4.2 and are inflated for hyped books, so the mean is weak evidence. Per book the tool stores description, genres, full 1-5 star distribution and the 30 most-liked real reviews; Claude writes a digest (praise, complaints, who loves it, who should skip, first-100-pages feel, content notes, verbatim quotes, polarising flag). Digests are reused across sessions.

## 8. Slate design
Never five of the same thing. The brief names slots (safe bet, stretch, wildcard/serendipity, short/comfort, ...) and the ranker fills them, ordering by likelihood that the reader *starts and finishes this week*, not prestige. Runners-up and dropped candidates (with reasons) are shown for transparency.

## 9. Explanation format
Per pick: headline, "why now" tied to today's answers, what readers love, what readers complain about (flagging matches to the reader's turn-offs), the single biggest risk for this reader, read-if / skip-if, how to approach the opening. Second person, specific, no "perfect".

## 10. Learning loop
Every save, rejection (with reason), finished rating/verdict and DNF reason is stored. "Rebuild Reader DNA" reads everything and writes inferred patterns with confidence and evidence; the reader can delete wrong ones. Anything read, shelved, shown or rejected is excluded from future long lists ("Someday"/"Maybe" may resurface).

## 11. Interface
Readability first: 18px reading face (Literata) at a 65-character measure, secondary text never lighter than 7:1 contrast, light paper by default with a deliberately designed dark theme behind a toggle. Fraunces for headings and questions, Instrument Sans for controls. The interview is one question per screen with keycaps, Enter, Back, a 400ms auto-advance on single choice, a short reaction line after each answer, and a summary before the research starts. The five-minute job shows a paced percentage, the current step, a time estimate and the brief as soon as it exists. Only book cards are cards; everything else is flat sections. Covers are always 2:3 with a text fallback.

## 12. Conversation and single-book verdicts
A slate answers "what should I read"; it cannot answer the follow-ups a reader actually has ("how slow is the opening, really?", "does the dog die?", "is there a Polish edition?"). So every book carries a conversation grounded in the same real reviews and the reader's profile, with spoilers only on request and web search reserved for facts outside the reviews. The "Should I read this?" verdict is the reverse direction of the same engine: a book the reader already has in mind, judged against trait, state and the 1-3 star reviews, with "no" as a legitimate answer. Both are stored, so a verdict or chat is there when the reader returns.

## 13. Seeing drift
State answers are only useful if the reader can see them change. "Mood over time" draws the three scales (effort, light/dark, safe/disturbing) as single-series strip charts over check-ins, with mood and need in words underneath (no colour coding of seven moods; words are more honest), and states a few deterministic patterns. The weekly automatic rebuild keeps the Reader DNA from going stale without the reader having to remember a button; it runs only when there is new evidence.

## 14. Reading paths
A slate answers "tonight". A path answers "this month": two to four books whose order is the point. The brief designs stages (from-state, to-state, the job of the book, appeal targets, a page budget), the first stage is chosen for the certainty of being started in today's state, every next stage moves one or two appeal axes by a notch, and the last stage delivers the destination or the named target book. Each stage carries a checkpoint and a swap because paths fail at transitions, not at choices; the loop closer picks up where the reader actually is.

## 15. Say versus do
Self-report is the weakest evidence the tool has, and the only evidence it had. Outcomes (finished, dropped at page N for a reason, kept, rejected) are joined to the mood and need of the session that produced the pick and to the appeal tags of the book's digest. The result is deterministic and shown as plain sentences; the brief reads it and is told to trust what the reader finished over what they asked for. The appeal fingerprint does the same for imported history once it has real data. Anchor questions remove the other big guess: which part of a loved book did the work.

## 16. The debrief: ask right after, in appeal terms, and let it outrank everything
Memory for why a book worked decays within weeks and gets rewritten by what we say about it; the signal is strongest in the first days after finishing or abandoning. So the tool interviews at that moment, not at the next session: five closed questions mapped to appeal factors (what carried it, what bothered, did it do the job asked, was the named risk the real problem, what next), a free-text line, and one model-written question that uses the book's own specifics to split the remaining ambiguity (character fit versus pacing, book versus moment). The closed vocabulary is deliberately the same as the digests' complaint categories so a debrief can be matched mechanically against a candidate's one- and two-star reviews. Debriefs are written to every place evidence is read (shelf verdict, recommendation outcome, a profile fact, reading history, the context block "after_reading") and the prompts are told to trust them over self-described taste. The "warning" question is the tool grading itself: it is the only evidence of whether the risk it names per pick means anything.

## 17. Every report stays open
Recommendations are hypotheses; the reader must be able to go back to any of them, reread the reasoning, and correct the record ("I did read it", "it was not the slow start, it was the narrator"). Past picks is that record: every slate with its reading of the day, every book with its outcome, and the same outcome and debrief flow available from the report, the book page, the shelves and the home page. Correction is as valuable as a new interview and much cheaper.

## 18. State outranks trait, visibly
The first weeks of real use showed the profile leaning on the reader's stated taste even when she asked for something else. Principle 2b in the prompts now says it outright: today's craving chooses the kind of book, lasting taste chooses within that kind. The judge returns two numbers (fit for today, fit in general) so a guilty pleasure is not marked down for not being literature, and the reader can see which of the two a book is. The mood question follows the two axes of the affect circumplex (pleasant to unpleasant, wound-up to run-down): thirteen states in four groups, up to three at once, because the low-energy states that used to share one answer want opposite books.

## 19. A must-have is a test both sides agreed on
Two real searches failed on interpretation, not on supply: "romance" was failed by a quiet subplot, "high fantasy" by a book without magic, "best in class" by split reviews. So each must-have is now defined before the search (one closed question per ambiguous rule, loosest to strictest reading; reference books for judgements), written into the brief as "her words: the test", and applied by every later step exactly as written. Fewer than two passing books triggers one narrower second search that sees what failed and why. If that fails too, the page says so, counts which rule ruled out how many books, and asks for an example book or a rule to relax. It never pads.

## 20. A list to scan, a case to open
One pick used to be about 1,200 pixels of prose. The list is now up to eight rows (rank, cover, title, a two-word label for how it differs, one sentence, labels, fit), ordered by the judge's fit; the full case sits behind each row. Long lists are only hard when each item is heavy to compare (Chernev 2015), and the reader asked for more choice. The labels answer the questions she kept typing into the chat: romance and series always, the rest chosen per search by the brief (`glance_questions`) plus any she pins.

## 21. The reader can overrule the tool, cheaply
Control cuts algorithm aversion (Dietvorst 2018) and a wrong slate used to cost a ten-minute rerun. Three overrides: "Keep it in" on any candidate while the research runs, "Add it anyway" on anything set aside afterwards (both get an honest verdict, and a miss on a must-have is printed beside the book), and nudges, which rank the session's researched pool again in one model call. Nudges are stored as answers, so later sessions learn from them.

## 22. Reactions beat descriptions
After three weeks the profile still rested on a handful of books named from memory, and no book had earned a clear yes. People mispredict what they enjoy when asked in the abstract (Wilson & Gilbert 2005) and choosing among real items elicits taste better than describing it (Graus & Willemsen 2015). The taste trainer asks for reactions to books the reader already knows, chosen by the model to settle what is still unknown about her, including popular books she may dislike. "Loved as a treat" and "loved as a serious read" are stored separately because she has one taste per mood (section 18). Answers are ordinary reading history with the source "trainer".

## 23. A fast answer from work already done
Every search researches 12 to 22 books and shows a few; the rest stay in the database with their reviews digested. A fast pick ranks those leftovers against today's answers and runs the second look on the best: no long list, no fetching, about five minutes. It is offered beside the full search, never instead of it, because it cannot find a book the tool has never looked at.

## 24. Small honesty in the interface
The reading check-in separates "not now" from "not for me", because a parked book and a rejected book teach opposite lessons. The Reader DNA page hides a chart until it has two points, keeps tables behind a fold, and puts "that is right" and "that is wrong" beside every inferred pattern, so a claim is either confirmed by the reader or gone. Questions the app asks in passing use its own dialog; the browser's grey boxes broke the look and did nothing on some phones.

## Known limits
- Goodreads has no API; page parsing may break when their layout changes (`src/sources/goodreads.js`). Their terms disallow automated gathering; this is strictly personal, one page per book, cached.
- Hardcover (sanctioned) is optional and needs a free token; its review text is not used yet.
- "Where to get it" is links, not an availability check; library catalogues differ too much to query generically.
- Author rankings and path alternates are the model's knowledge, verified only when you check a title.
- Full run is 4-7 minutes with default tiers because the long list and ranking use Opus at high effort. Lower tiers in Settings for speed.
- Single user, localhost only, no auth.

## 25. Follow-up questions that remember
An audit of every follow-up the tool had asked showed it asking the same three things in each interview (heat level, how dark, how central the romance) and getting "all fine" or "whatever" each time, because the answers never left the session they were given in. Earlier follow-ups and their answers are now part of the reader context (`earlierFollowups`), and the question writer may not repeat a settled one. It may also return fewer questions, or none. Each question covers one thing, makes sense without the earlier screens, and takes several answers; the page adds its own "No preference" answer, so the model no longer writes "either" options. A must-have ladder asks for the least that counts. A "which books are at that level" question draws on books she has read and spans the levels, so the answer says something.

## 26. Two answers under a book, not one
The first version of the report's quick answers put "Save", "Maybe", "Love it", "Hate it" and "Remove" in one line, and "Love it" quietly saved the book as well. Two different questions were mixed: where does this book go, and was this a good suggestion. They are now two labelled groups. **Keep** (Up next, Maybe, Remove) moves the book and nothing else. **Your take** (Love it, Hate it) is a taste signal and moves nothing. The pressed answer stays lit, pressing it again takes it back, a removed book leaves a one-line "Put it back" until the page is left, and every message says what did and did not happen. The reaction is stored on its own (`recommendations.reaction`), so loving a book kept as a maybe, or hating one that is still on the list, are both ordinary states.

## 27. What a full audit changed
- **Goodreads pushes back.** It answers the excess from one address with an empty 202. Every request now goes through one queue with a short gap; three refusals in a row pause all of them together (45 s, 90 s, 3 min) and the wait screen says so. If it still refuses, the run stops asking, works with what it has, and with fewer than five books it ends with a plain explanation and a "Fast pick instead" button rather than a list built on one book.
- **An outcome outranks a quick answer.** A row whose book is finished, dropped, rejected, already read or being read shows that outcome in place of the Keep buttons; the server refuses to overwrite it. Keep buttons light up from the shelf the book is really on, and "Put it back" restores where it was.
- **A re-ranked list keeps what she said.** Reactions and outcomes move to the new rows; books she removed, rejected or called a bad suggestion do not return.
- **The opening note must match the list.** When the second look adds or removes books, the ranker's note ("a thin slate, only one book") is replaced by one computed from what is on the page.
- **Nothing has "happened" to a book suggested this morning.** The home page asks about untouched picks from their third day; "tell me about the rest" on Past picks opens all of them whatever their age.
- **Each book counts once** in the report and in say-versus-do, however many times a list was re-ranked.
- **Smaller things:** the 1-to-5 scale is five equal boxes; the mood chart's words are a short table instead of sixteen squeezed columns; a debrief reads as a title and a list; the shelves page opens on the first shelf that has books; one-off pick labels are counted together in the report; the wait screen of a fast pick shows only the steps it runs.

## 28. Books she finds herself are the least biased evidence
A pick from a report is something the tool chose; a book from the library is something she chose with no help. That makes it the cleanest signal of taste, and the one the tool was blind to. So there is one door for it (`#add`), and it writes into the stores every prompt already reads, never a side table. Three rules keep it honest. Ask only what the case can answer: a book read years ago gets fewer questions, a wish gets "what drew you", a low rating gets "the book, the moment, or the kind?" so a single miss is not generalised. Use what is known: a trainer answer, an imported rating or an earlier verdict is shown and reused, and titles are matched whole (a sequel is another book). And the tool's own conclusion is a guess until she confirms it: the insight is stored unconfirmed and reaches the prompts only after "That is right".

Goodreads' search page sometimes refuses for hours while book pages answer. The search-box endpoint stands in (most-rated match first), and Open Library and typing by hand come after it, so adding a book never depends on one source.
