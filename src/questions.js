// Question bank. Two layers:
//  - onboarding (trait layer, "Reader DNA"): asked once, editable, re-asked rarely
//  - checkin (state layer, "right now"): asked every session, kept short
// Every question is closed with an "Other / my own words" escape. `showIf(ctx)` gates branching.
// Vocabulary follows readers' advisory appeal factors (pace, tone, style, character, storyline),
// StoryGraph moods and Whichbook bipolar sliders; the LLM reads the ids, so keep ids meaningful.

const S = (id, label, hint) => ({ id, label, hint });

export const ONBOARDING = [
  {
    id: 'loved_books', layer: 'onboarding', type: 'text',
    text: 'Name 2 to 5 books you genuinely loved (any time in your life). Add a few words on WHY if you can.',
    help: 'Title plus author is enough. Why matters more than what: "could not stop", "felt like a hug", "the prose", "the twist", "the world".',
    placeholder: 'e.g. Piranesi (Clarke) - the strangeness and calm; Pachinko - generations, quiet devastation; ...',
    required: true,
  },
  {
    id: 'abandoned_books', layer: 'onboarding', type: 'text',
    text: 'Books you abandoned or actively disliked, and why.',
    help: 'This is the most valuable answer in the whole interview. Hype letdowns count.',
    placeholder: 'e.g. Dune - too much lore before anything happened; The Alchemist - preachy; ...',
  },
  {
    id: 'doorway', layer: 'onboarding', type: 'multi', max: 2,
    text: 'When a book grabs you, what is usually the door you walk in through?',
    help: 'Nancy Pearl\'s "doorways". Pick what is true most often. Two is fine.',
    options: [
      S('story', 'Story', 'What happens next; I turn pages for the plot'),
      S('character', 'Character', 'I need to care about someone; I would follow them anywhere'),
      S('setting', 'Setting / world', 'A place or era I can live inside'),
      S('language', 'Language', 'Sentences I want to reread; voice and style'),
      S('ideas', 'Ideas', 'A book that rearranges how I think'),
    ],
  },
  {
    id: 'pace_baseline', layer: 'onboarding', type: 'single',
    text: 'Your usual pace preference?',
    options: [
      S('fast', 'Fast', 'Short chapters, momentum, things happen'),
      S('intensifying', 'Slow start that accelerates', 'I will forgive a slow setup if it pays off'),
      S('leisurely', 'Leisurely', 'I like to linger; pace is not the point'),
      S('depends', 'Depends on mood', 'Genuinely varies'),
    ],
  },
  {
    id: 'prose_baseline', layer: 'onboarding', type: 'multi',
    text: 'Prose you enjoy most?',
    options: [
      S('spare', 'Spare and clean', 'Hemingway, Sally Rooney, thrillers'),
      S('lush', 'Lush and lyrical', 'Rich sentences, imagery, atmosphere'),
      S('witty', 'Witty and conversational', 'Banter, voice, dry humour'),
      S('invisible', 'Invisible', 'I do not notice prose, and I like it that way'),
    ],
  },
  {
    id: 'feel_vs_think', layer: 'onboarding', type: 'multi',
    text: 'Which of these are why you read?',
    help: 'Separate appetites. Pick every one that is true.',
    options: [
      S('feel', 'To feel deeply', 'I want to be moved, even wrecked'),
      S('think', 'To think hard', 'I want to be challenged; effort is pleasure'),
      S('escape', 'Mostly to escape', 'Transport me; the rest is optional'),
      S('learn', 'To learn', 'I read mostly to know things'),
    ],
  },
  {
    id: 'fiction_ratio', layer: 'onboarding', type: 'single',
    text: 'Fiction vs nonfiction, over a typical year?',
    options: [
      S('fiction', 'Almost all fiction', ''),
      S('mostly_fiction', 'Mostly fiction, some nonfiction', ''),
      S('half', 'About half and half', ''),
      S('mostly_nonfiction', 'Mostly nonfiction', ''),
    ],
  },
  {
    id: 'genres_love', layer: 'onboarding', type: 'multi',
    text: 'Genres you reach for (pick any). Treated as a soft signal, not a filter.',
    options: [
      S('literary', 'Literary fiction'), S('crime', 'Crime / mystery'), S('thriller', 'Thriller / suspense'),
      S('sff', 'Science fiction'), S('fantasy', 'Fantasy'), S('horror', 'Horror'), S('romance', 'Romance'),
      S('historical', 'Historical fiction'), S('classics', 'Classics'), S('magical_realism', 'Magical realism / weird'),
      S('memoir', 'Memoir / biography'), S('popsci', 'Popular science'), S('history', 'History'), S('psychology', 'Psychology / self-understanding'),
      S('essays', 'Essays'), S('reportage', 'Reportage / true stories'), S('poetry', 'Poetry'), S('graphic', 'Graphic novels'), S('ya', 'YA'), S('humor', 'Humour'),
    ],
  },
  {
    id: 'genres_avoid', layer: 'onboarding', type: 'multi',
    text: 'Genres you almost never enjoy (soft avoid).',
    options: [
      S('literary', 'Literary fiction'), S('crime', 'Crime / mystery'), S('thriller', 'Thriller / suspense'),
      S('sff', 'Science fiction'), S('fantasy', 'Fantasy'), S('horror', 'Horror'), S('romance', 'Romance'),
      S('historical', 'Historical fiction'), S('classics', 'Classics'), S('selfhelp', 'Self-help'), S('business', 'Business'),
      S('ya', 'YA'), S('poetry', 'Poetry'), S('graphic', 'Graphic novels'), S('none', 'Nothing is off the table'),
    ],
  },
  {
    id: 'dealbreakers', layer: 'onboarding', type: 'multi',
    text: 'Hard dealbreakers: content you do not want in a book, full stop.',
    help: 'These become hard filters. Use "Other" for anything specific (phobias, topics you are living through).',
    options: [
      S('sexual_violence', 'Sexual violence'), S('child_harm', 'Harm to children'), S('animal_harm', 'Harm to animals'),
      S('graphic_violence', 'Graphic violence / gore'), S('explicit_sex', 'Explicit sex'), S('suicide_selfharm', 'Suicide / self-harm'),
      S('addiction', 'Addiction'), S('eating_disorders', 'Eating disorders'), S('body_horror', 'Body horror'),
      S('religious_preaching', 'Religious preaching'), S('none', 'No hard dealbreakers'),
    ],
  },
  {
    id: 'turnoffs', layer: 'onboarding', type: 'multi',
    text: 'Soft turn-offs: things that make you roll your eyes or drift away.',
    options: [
      S('slow_start', 'Slow starts'), S('info_dump', 'Lore / info dumps'), S('unlikeable_lead', 'Protagonists I cannot stand'),
      S('love_triangle', 'Love triangles'), S('miscommunication', 'Plots built on misunderstandings'), S('purple_prose', 'Overwritten prose'),
      S('preachy', 'Preachiness / message first'), S('cliffhanger_series', 'Cliffhangers that force the next book'), S('bleak_ending', 'Bleak endings'),
      S('twee', 'Twee / cutesy'), S('male_gaze', 'Male-gaze writing'), S('huge_cast', 'Huge casts I cannot track'), S('present_tense', 'Present-tense narration'),
      S('trauma_plot', 'Trauma as the whole plot'), S('none', 'None of these bother me'),
    ],
  },
  {
    id: 'length_series', layer: 'onboarding', type: 'single',
    text: 'Length and series?',
    options: [
      S('short_standalone', 'Short standalones', 'Under ~300 pages, done in days'),
      S('any_standalone', 'Any length, standalone', 'Doorstoppers fine, but one book'),
      S('series_ok', 'Series are welcome', 'I like committing'),
      S('depends', 'Depends on mood', ''),
    ],
  },
  {
    id: 'era', layer: 'onboarding', type: 'multi',
    text: 'Which of these do you happily read?',
    options: [
      S('new', 'Just published (last 2 years)'), S('contemporary', 'Contemporary (last 25 years)'), S('late20c', '20th century'),
      S('classics', 'Older classics'), S('translated', 'Translated / non-Anglophone'), S('polish', 'Polish literature'),
    ],
  },
  {
    id: 'languages', layer: 'onboarding', type: 'multi',
    text: 'Languages you read in?',
    options: [S('en', 'English'), S('pl', 'Polish'), S('other', 'Other (say which)')],
  },
  {
    id: 'formats', layer: 'onboarding', type: 'multi',
    text: 'Formats you actually use?',
    options: [S('paper', 'Paper'), S('ebook', 'E-reader / phone'), S('audio', 'Audiobook')],
  },
  {
    id: 'proxies', layer: 'onboarding', type: 'text',
    text: 'Films, series, games or music whose FEELING you would like to find in a book.',
    help: 'Taste crosses media. "Arrival", "Severance", "Fleabag", "Disco Elysium", "Radiohead" all tell me something different.',
    placeholder: 'e.g. Severance (the uncanny office dread), Before Sunrise (talk as plot), Hades (myth retold with wit)...',
  },
  {
    id: 'reading_life', layer: 'onboarding', type: 'single',
    text: 'How is your reading life lately?',
    options: [
      S('steady', 'Steady', 'A book or more a month'),
      S('bursts', 'In bursts', 'Nothing for weeks, then three in a row'),
      S('slump', 'In a slump', 'I want to read and cannot get going'),
      S('returning', 'Returning after a long gap', ''),
    ],
  },
  {
    id: 'why_read', layer: 'onboarding', type: 'multi',
    text: 'What does reading do for you, mostly?',
    options: [
      S('escape', 'Escape / rest'), S('insight', 'Self-understanding'), S('aesthetic', 'Beauty / pleasure in craft'),
      S('knowledge', 'Knowledge'), S('company', 'Company / less alone'), S('identity', 'It is part of who I am'),
      S('social', 'Talking about books with people'), S('calm', 'Calming my mind before sleep'),
    ],
  },
];

export const CHECKIN = [
  {
    // Moods follow the two axes psychologists use (pleasant-unpleasant, wound-up-run-down), because the two
    // low-energy states people lump together want opposite books: calm wants to stay calm, bored wants something to happen.
    id: 'mood_now', layer: 'checkin', type: 'multi', max: 3,
    text: 'How are you, right now, honestly?',
    help: 'Pick up to three. Calm, tired, bored and numb are four different states and lead to four different books.',
    options: [
      { id: 'good_energetic', label: 'Energetic, up for something', hint: '', group: 'Bright' },
      { id: 'curious', label: 'Curious, hungry for something new', hint: '', group: 'Bright' },
      { id: 'good_calm', label: 'Calm and content', hint: 'Nothing needs fixing', group: 'Bright' },
      { id: 'tired', label: 'Tired, drained', hint: 'Nothing wrong, just no fuel', group: 'Run down' },
      { id: 'bored', label: 'Bored, understimulated', hint: 'I want something to happen', group: 'Run down' },
      { id: 'numb', label: 'Flat, numb', hint: 'Not feeling much of anything', group: 'Run down' },
      { id: 'stressed', label: 'Stressed, overloaded', hint: 'Too much on my plate', group: 'Wound up' },
      { id: 'anxious', label: 'Anxious, worried', hint: 'My head will not stop', group: 'Wound up' },
      { id: 'restless', label: 'Restless, cannot focus', hint: '', group: 'Wound up' },
      { id: 'irritable', label: 'Irritable, fed up', hint: '', group: 'Wound up' },
      { id: 'low', label: 'Sad, low', hint: '', group: 'Heavy' },
      { id: 'lonely', label: 'Lonely', hint: '', group: 'Heavy' },
      { id: 'raw', label: 'Raw (grief, breakup, big change)', hint: '', group: 'Heavy' },
    ],
  },
  {
    id: 'need_now', layer: 'checkin', type: 'multi', max: 3,
    text: 'What do you need a book to DO for you right now?',
    help: 'Mood management: a low mood can want distraction, comfort, or company in the dark. Only you know which.',
    options: [
      S('distract', 'Distract me', 'Grip me so I forget the day'),
      S('comfort', 'Comfort me', 'Warm, safe, kind'),
      S('sit_with_it', 'Sit with it', 'Something that matches how I feel and does not flinch'),
      S('thrill', 'Thrill me', 'Dread, tension, twists'),
      S('think', 'Make me think', 'Ideas, puzzle, argument'),
      S('laugh', 'Make me laugh', ''),
      S('awe', 'Give me awe', 'Scale, strangeness, wonder'),
      S('learn', 'Teach me something', ''),
      S('feel', 'Make me feel a lot', 'Cry if needed'),
      S('indulge', 'Pure indulgence', 'A guilty pleasure, no nutritional value required'),
    ],
  },
  {
    // Today's craving: asked early, because it outranks lasting taste for "which book now".
    id: 'wish_now', layer: 'checkin', type: 'text', suggest: true,
    text: 'What do you feel like reading today? Guilty pleasures count.',
    help: 'Today\'s craving beats your usual taste: you can love the classics and want vampire trash tonight. A kind of book, a trope, a place, "like X but Y". Leave it empty if nothing comes to mind.',
    placeholder: 'e.g. vampire romance, the trashy kind; something set by the sea; like Severance but a novel; no romance please',
  },
  {
    id: 'demand_now', layer: 'checkin', type: 'scale',
    text: 'How much effort can you give a book this week?',
    left: 'Easy, I need it to carry me', right: 'Demanding, I want to work',
    options: [S('1', 'Easy'), S('2', ''), S('3', 'Medium'), S('4', ''), S('5', 'Demanding')],
  },
  {
    id: 'time_now', layer: 'checkin', type: 'multi',
    text: 'How will you read this one?',
    options: [
      S('one_sitting', 'One sitting', 'Short enough to finish in an evening'),
      S('binge', 'Devour it in a day or two', 'Full focus, up all night if needed. Long is fine'),
      S('this_week', 'Over a week or two', ''),
      S('slow_month', 'Slowly, over a month or more', 'A companion book'),
      S('commute', 'In fragments (commute, waiting)', 'Short chapters help'),
      S('audio', 'Mostly as audio', 'While walking / driving'),
    ],
  },
  {
    id: 'tone_now', layer: 'checkin', type: 'scale',
    text: 'Tonight: light or dark?',
    left: 'Light / hopeful', right: 'Dark / bleak',
    options: [S('1', 'Light'), S('2', ''), S('3', 'In between'), S('4', ''), S('5', 'Dark')],
  },
  {
    id: 'safe_now', layer: 'checkin', type: 'scale',
    text: 'Safe or disturbing?',
    left: 'Safe, nothing that will haunt me', right: 'Disturb me, I can take it',
    options: [S('1', 'Safe'), S('2', ''), S('3', 'Some edge'), S('4', ''), S('5', 'Disturbing')],
  },
  {
    id: 'familiar_now', layer: 'checkin', type: 'multi',
    text: 'Familiar or strange? More than one is fine.',
    options: [
      S('familiar', 'Give me more of what I know I love', ''),
      S('adjacent', 'Adjacent: same feeling, new territory', ''),
      S('strange', 'Surprise me; I want something I would not pick myself', ''),
    ],
  },
  {
    id: 'form_now', layer: 'checkin', type: 'single',
    text: 'Fiction or nonfiction this time?',
    options: [S('fiction', 'Fiction'), S('nonfiction', 'Nonfiction'), S('either', 'Either, whatever fits')],
  },
  {
    id: 'lang_format_now', layer: 'checkin', type: 'multi',
    text: 'Language and format for THIS book?',
    options: [S('en', 'English'), S('pl', 'Polish'), S('paper', 'Paper'), S('ebook', 'E-book'), S('audio', 'Audio')],
  },
  {
    id: 'life_now', layer: 'checkin', type: 'multi',
    text: 'Anything going on in life that the book should know about?',
    help: 'Optional. Books can meet you where you are, or deliberately not.',
    options: [
      S('nothing', 'Nothing special'), S('work_stress', 'Work stress / burnout'), S('relationship', 'Relationship stuff'),
      S('grief', 'Grief / loss'), S('transition', 'Big transition (move, job, identity)'), S('health', 'Health'),
      S('travel', 'Travelling soon'), S('holiday', 'On holiday / free time'), S('insomnia', 'Sleeping badly'),
      S('lonely', 'Lonely'), S('in_love', 'In love / new relationship'), S('creative', 'Creative project'),
    ],
  },
  {
    id: 'last_book', layer: 'checkin', type: 'text',
    text: 'Last book you read (or are reading) and how it landed, in a few words.',
    help: 'Anchors the recommendation without letting one book define you.',
    placeholder: 'e.g. Tomorrow and Tomorrow and Tomorrow - loved the friendship, dragged in the middle',
  },
  {
    id: 'musts_now', layer: 'checkin', type: 'text', suggest: true,
    text: 'Anything the book MUST have this time? Non-negotiables only.',
    help: 'Optional. Every pick will have all of them, and I will ask what exactly you mean by each. If a book comes to mind that has exactly this, name it: one example helps more than any description.',
    placeholder: 'e.g. romance at the centre; a clever, capable heroine; high fantasy with real politics; under 400 pages. Like: Kushiel\'s Dart',
  },
];

// Quick mode: the minimum that still produces a good slate when the trait profile already exists.
export const QUICK_IDS = ['mood_now', 'need_now', 'wish_now', 'demand_now', 'tone_now', 'time_now', 'familiar_now', 'musts_now'];

// Reading path: a few books over weeks that form an arc, from where you are to where you want to be.
export const PATH = [
  {
    id: 'path_arc', layer: 'path', type: 'single',
    text: 'What journey do you want these books to take you on?',
    help: 'A path is two to four books in order. Each one moves you a step; the last one is where you want to arrive.',
    options: [
      S('numb_to_feeling', 'From numb to feeling something again', ''),
      S('wound_to_calm', 'From wound-up to calm', ''),
      S('heavy_to_light', 'From heavy to light', 'Earn the laugh'),
      S('scattered_to_focus', 'From scattered to able to sit with a long book', 'Short and gripping first, then slower and bigger'),
      S('through_loss', 'Through a loss, gently', ''),
      S('deepen', 'Deeper into one theme or question', ''),
      S('build_up', 'Build up to a demanding book I keep avoiding', 'Name it in the next questions'),
      S('widen', 'Out of my comfort zone, one step at a time', ''),
      S('rest', 'A month of pure rest and pleasure', ''),
    ],
  },
  {
    id: 'path_to', layer: 'path', type: 'text',
    text: 'Where do you want to be at the end of it? One sentence.',
    help: 'How you want to feel, or what you want to be able to do, or understand.',
    placeholder: 'e.g. calm enough to read a long Russian novel; curious again; able to think about my father without flinching',
  },
  {
    id: 'path_books', layer: 'path', type: 'single',
    text: 'How many books?',
    options: [S('2', 'Two', 'A short arc'), S('3', 'Three', 'The classic shape: ease in, the turn, the arrival'), S('4', 'Four', 'A longer climb')],
  },
  {
    id: 'path_weeks', layer: 'path', type: 'single',
    text: 'Over how long?',
    options: [S('3', 'Three weeks'), S('4', 'A month'), S('6', 'Six weeks'), S('8', 'Two months'), S('open', 'No deadline')],
  },
  {
    id: 'path_link', layer: 'path', type: 'single',
    text: 'How should the books connect?',
    options: [
      S('feeling', 'By feeling', 'Each book shifts the mood one notch'),
      S('theme', 'By a thread', 'One theme, place or question running through'),
      S('contrast', 'By contrast', 'Deliberate opposites that talk to each other'),
      S('world', 'By world', 'Same place, era or author circle'),
      S('free', 'Let the tool decide', ''),
    ],
  },
  {
    id: 'path_theme', layer: 'path', type: 'text',
    text: 'A theme, place, question, or the book you want to build toward? Optional.',
    placeholder: 'e.g. the sea; work and dignity; "Anna Karenina" at the end; Polish reportage',
  },
];
export const PATH_CHECKIN_IDS = ['mood_now', 'life_now', 'demand_now', 'time_now', 'lang_format_now', 'safe_now', 'musts_now'];

// Gift mode: a short interview about someone else. The reader's own profile is not used.
export const GIFT = [
  {
    id: 'gift_who', layer: 'gift', type: 'text', required: true,
    text: 'Who is it for? Name or relationship, roughly their age, and anything that matters.',
    placeholder: 'e.g. my brother, 40, engineer, new dad, dry sense of humour',
  },
  {
    id: 'gift_loved', layer: 'gift', type: 'text',
    text: 'Books, films or series they loved. Guesses are fine.',
    help: 'What they talk about, reread, or quote. If you do not know, say what they do with their evenings.',
    placeholder: 'e.g. loved The Martian, watches every Scandinavian crime series, reread Hobbit as a kid',
  },
  {
    id: 'gift_avoid', layer: 'gift', type: 'multi',
    text: 'What would they hate, or what must the book not be?',
    options: [
      S('dark', 'Nothing dark or bleak'), S('romance', 'No romance'), S('long', 'Nothing long'), S('series', 'No series'),
      S('explicit', 'Nothing explicit'), S('literary', 'Nothing too "literary"'), S('genre', 'Nothing too genre'), S('nonfiction', 'No nonfiction'), S('fiction', 'No fiction'),
    ],
  },
  {
    id: 'gift_reading', layer: 'gift', type: 'single',
    text: 'How much do they read?',
    options: [S('lot', 'A lot', 'Will have read the obvious things'), S('some', 'Now and then', ''), S('rarely', 'Rarely', 'The book must hook fast'), S('lapsed', 'Used to, stopped', 'Something to bring them back')],
  },
  {
    id: 'gift_occasion', layer: 'gift', type: 'single',
    text: 'What is the occasion?',
    options: [S('birthday', 'Birthday'), S('holiday', 'Holiday / Christmas'), S('hard_time', 'A hard time', 'Illness, loss, burnout'), S('thanks', 'A thank-you'), S('just', 'Just because'), S('travel', 'A trip')],
  },
  {
    id: 'gift_do', layer: 'gift', type: 'single',
    text: 'What should the book do for them?',
    options: [S('comfort', 'Comfort them'), S('laugh', 'Make them laugh'), S('think', 'Make them think'), S('thrill', 'Grip them'), S('beauty', 'Give them something beautiful'), S('learn', 'Teach them something'), S('feel', 'Move them'), S('impress', 'Show you know them')],
  },
  {
    id: 'gift_format', layer: 'gift', type: 'multi',
    text: 'Language and format?',
    options: [S('en', 'English'), S('pl', 'Polish'), S('paper', 'Paper'), S('ebook', 'E-book'), S('audio', 'Audio')],
  },
  {
    id: 'gift_note', layer: 'gift', type: 'text',
    text: 'Anything else? What they are going through, what you want the gift to say.',
    placeholder: 'e.g. she just moved abroad and is lonely; I want it to say "I see you"',
  },
];

// After-reading debrief: the mini interview right after finishing or dropping a book. Closed questions in appeal
// terms, asked while the experience is fresh; the answers outrank anything the reader said before reading.
const WORKED = [
  S('characters', 'The people', 'Characters I cared about or could not look away from'),
  S('voice', 'The voice and the sentences', 'Prose, narration, humour in the telling'),
  S('pull', 'The pull', 'Pace, plot, needing to know what happens'),
  S('atmosphere', 'The atmosphere', 'Setting, world, mood I could live inside'),
  S('ideas', 'The ideas', 'It made me think; it rearranged something'),
  S('feeling', 'The feeling', 'It moved me, or held me, or made me laugh out loud'),
  S('structure', 'The shape', 'Structure, the twist, the ending'),
  S('nothing', 'Nothing much', 'It never really landed'),
];
const BOTHERED = [
  S('slow_start', 'Slow start', 'Took too long to begin'),
  S('too_long', 'Dragged or too long', 'Sagged in the middle; I skimmed'),
  S('prose', 'The prose', 'Style got in the way: overwritten, flat, or trying too hard'),
  S('characters', 'The people', 'Flat, annoying, or I did not care'),
  S('too_dark', 'Too dark or heavy', 'More than I wanted to carry'),
  S('too_light', 'Too light or silly', 'Thinner than I needed'),
  S('predictable', 'Predictable', 'I saw everything coming'),
  S('confusing', 'Confusing', 'Lost the thread, too many names, unclear'),
  S('ending', 'The ending', 'Rushed, unearned, or a let-down'),
  S('content', 'Content I did not want', 'A theme or scene I would rather have skipped'),
  S('wrong_moment', 'Wrong moment', 'Fine book, wrong week for it'),
  S('nothing', 'Nothing really', 'No real complaint'),
];
export const DEBRIEF = [
  { id: 'worked', layer: 'debrief', type: 'multi', text: 'What did the work?', help: 'Pick anything that is true. The order does not matter.', options: WORKED },
  { id: 'bothered', layer: 'debrief', type: 'multi', text: 'What bothered you?', help: 'Honest and petty is fine. This is the most useful answer in the app.', options: BOTHERED },
  {
    id: 'fit_mood', layer: 'debrief', type: 'single', text: 'Did it do what you needed at the time?',
    options: [S('exactly', 'Exactly', 'The right book for that moment'), S('partly', 'Partly', 'Close, but not quite the job I wanted done'), S('other_job', 'It did something else', 'Good, but not what I asked for'), S('wrong_moment', 'Wrong moment', 'Right book, wrong week; I would try it again')],
  },
  {
    id: 'warning', layer: 'debrief', type: 'single', text: 'Was the risk I named the actual problem?', help: '', needsRisk: true,
    options: [S('exactly', 'Yes, exactly that', 'The warning was right'), S('partly', 'Partly', 'That, and something else'), S('elsewhere', 'No, the problem was elsewhere', 'The warning missed what mattered'), S('no_problem', 'No problem at all', 'The warning was needless')],
  },
  {
    id: 'more_like', layer: 'debrief', type: 'multi', text: 'What next, after this one?',
    options: [S('author', 'More by this author', 'Same hands'), S('feeling', 'More of this feeling', 'Same job, different book'), S('different', 'Something different now', 'Enough of this for a while'), S('never', 'Never again', 'Not this kind of book')],
  },
  { id: 'words', layer: 'debrief', type: 'text', text: 'Anything else, in your own words?', help: 'What you would tell a friend. What was bothering you. Half a sentence is enough.', placeholder: 'e.g. loved the sister, hated the romance; the last 50 pages saved it; too many dream sequences' },
];
export function debriefQuestions({ outcome = 'finished', risk = null } = {}) {
  return DEBRIEF.filter((q) => !q.needsRisk || risk).map((q) => {
    if (q.id === 'warning') return { ...q, help: `I wrote: “${String(risk).slice(0, 220)}”` };
    if (q.id === 'worked' && outcome === 'dropped') return { ...q, text: 'Did anything work before you stopped?', help: 'Pick anything that is true, or "nothing much".' };
    if (q.id === 'bothered' && outcome === 'dropped') return { ...q, text: 'What made you stop?', help: 'More than one is fine. This is the most useful answer in the app.' };
    if (q.id === 'fit_mood' && outcome === 'dropped') return { ...q, text: 'Was it the wrong book, or the wrong moment?', options: [S('wrong_book', 'Wrong book', 'I would not pick it up again'), S('wrong_moment', 'Wrong moment', 'Right book, wrong week; keep it around'), S('other_job', 'It did something else', 'Not the job I needed done'), S('partly', 'Hard to say', 'A bit of both')] };
    return q;
  });
}

// A book she found herself (the library, a friend, a shop) and brings to the tool. No interview came before it, so
// nothing is asked about "the job it was meant to do" or "the risk I named". What is asked depends on how it went
// and on how long ago it was: a book read years ago gets fewer questions, a disliked one gets "the book or the kind?".
const READ_AS = [
  S('treat', 'A treat', 'Pure pleasure, no ambition needed'),
  S('comfort', 'Comfort', 'Something to be held by'),
  S('serious', 'A serious read', 'It asked something of me'),
  S('thrill', 'A thrill', 'I could not put it down'),
  S('learning', 'To learn something', 'For the subject, not the story'),
  S('duty', 'Out of duty', 'A book club, a gift, someone insisted'),
];
const BLAME = [
  S('this_book', 'This book', 'I like the kind; this one failed'),
  S('this_kind', 'This kind of book', 'Do not suggest books like it'),
  S('this_author', 'This author', 'Their way of writing is not for me'),
  S('moment', 'The moment', 'Another week I might have liked it'),
];
const DREW = [
  S('premise', 'The premise', 'What it is about'),
  S('author', 'The author', 'A name I know or trust'),
  S('recommended', 'Someone recommended it', 'A friend, a review, a list'),
  S('first_page', 'The first page', 'I read a little and the voice caught me'),
  S('cover', 'The cover or the title', 'It simply looked like my kind of book'),
  S('mood', 'It fits a mood', 'The right book for a certain kind of day'),
  S('subject', 'The subject', 'I want to know more about it'),
];
const PUT_OFF = [
  S('premise', 'The premise', 'What it is about does not interest me'),
  S('first_page', 'The first pages', 'The voice or the style put me off'),
  S('kind', 'Not my kind of book', 'The genre or the type'),
  S('length', 'The length', 'More than I want to give it'),
  S('content', 'Something in it', 'A theme or content I do not want'),
  S('hype', 'The fuss around it', 'Everyone pushes it; I do not trust that'),
  S('author', 'The author', 'I have tried them before'),
];
export const OUTSIDE = [
  { id: 'read_as', layer: 'debrief', type: 'multi', max: 2, text: 'What kind of read was it for you?', help: 'The same book can be a treat for one person and a duty for another. Up to two.', options: READ_AS },
  { id: 'blame', layer: 'debrief', type: 'single', text: 'Was it this book, or this kind of book?', help: 'So that one bad book does not cost you a whole shelf of good ones.', options: BLAME },
  { id: 'drew', layer: 'debrief', type: 'multi', text: 'What drew you to it?', help: 'What you reach for by yourself says a lot. Pick anything that is true.', options: DREW },
  { id: 'put_off', layer: 'debrief', type: 'multi', text: 'What put you off?', help: 'Pick anything that is true, or say it your way.', options: PUT_OFF },
];
export const OUTSIDE_STATUSES = ['finished', 'dropped', 'reading', 'want', 'not_for_me'];
export const READ_WHEN = ['recent', 'this_year', 'older'];
/** The questions after "finished" or "dropped" for a book she found herself. when: recent | this_year | older. */
export function outsideQuestions({ outcome = 'finished', rating = null, when = 'recent' } = {}) {
  const base = Object.fromEntries(debriefQuestions({ outcome }).map((q) => [q.id, q]));
  const O = Object.fromEntries(OUTSIDE.map((q) => [q.id, q]));
  const old = when === 'older';
  const memory = old ? ' As far as you remember.' : '';
  const words = { ...base.words, help: old ? 'Whatever stayed with you. Half a sentence is enough.' : base.words.help };
  if (outcome === 'dropped') {
    return [{ ...base.bothered, help: base.bothered.help + memory }, base.worked, base.fit_mood, words];
  }
  const worked = { ...base.worked, help: base.worked.help + memory };
  if (rating && rating <= 2) {
    return [{ ...base.bothered, text: 'What went wrong?', help: 'More than one is fine.' + memory }, { ...worked, text: 'Did anything work, even so?', help: 'Pick anything that is true, or "nothing much".' + memory }, O.blame, O.read_as, words];
  }
  const bothered = { ...base.bothered, text: rating && rating >= 4 ? 'Did anything bother you, even so?' : base.bothered.text, help: (rating && rating >= 4 ? 'Petty is fine. "Nothing really" is an answer too.' : base.bothered.help) + memory };
  return [worked, bothered, O.read_as, ...(old ? [] : [base.more_like]), words];
}

export function questionById(id) {
  return [...ONBOARDING, ...CHECKIN, ...PATH, ...GIFT, ...DEBRIEF, ...OUTSIDE].find((q) => q.id === id) || null;
}
