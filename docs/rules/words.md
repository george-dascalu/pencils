# Words in the app: rules

The rules for every area are in `AGENTS.md`. Each text that a person reads in the app or the plugin is in ASD-STE100 Simplified Technical English: messages, errors, warnings, notices, questions, hints, empty states, labels, settings and help (owner, 2 January 2027). `node scripts/app-texts.mjs [file...]` lists the texts, and `test/app-texts.test.js` finds the faults that a program can find. It cannot find all of them, so read each new text with the rules below.

- Write one idea in each sentence. An instruction has at most 20 words, and each other sentence has at most 25.
- Use the active voice and the present, past or future tense: "Pencils cannot save the card", not "the card could not be saved". If the state is the message, "The card is not saved" is correct.
- Write an instruction as a command, one in each sentence: "Check the address. Then try again."
- Say first what is true, and then what the person can do. Say what the person knows (a card, a date, a file), not the name of a field in the code.
- Write full words and the articles: "cannot" and "do not", never "can't" and "don't". A label, a heading and a name of a column can leave the article out.
- Use no "-ing" form, except in a name ("meeting", "warning", "drawing", "Planning") and in a label of a short wait that ends in "…" ("Saving…", "Loading boards…"). Names that are correct are in `NAMES` of the test.
- Use one word for one thing, and the same word in each view: card, document, board, project, organisation, view, field, tag, source, column, row. Name a button with the same words as on the button.
- Keep the names of products, keys, files and settings, and a text that another program gives. Keep `{}` values and the meaning. A text that a program compares, stores or sends is data, and it does not change.
- Use these words:

| Do not write | Write |
|---|---|
| invalid, illegal | "is not correct", "is not valid" for a format, or say what is correct: "Use a date such as 2026-11-02." |
| could not, unable to, failed to, couldn't | cannot, or "did not" for one event in the past |
| unavailable, missing | not available, not there |
| please, simply, just, currently | (no word) |
| ensure, verify | make sure, check |
| detect, locate, obtain, retrieve | find, get |
| enable, disable, toggle | turn on, turn off |
| allow, permit | let, or "you can" |
| require, need to | "is necessary", must |
| should, may, might, could, would | must, can, or the simple present |
| exceed | is more than |
| contain | has |
| retain, preserve, remain | keep, stay |
| attempt | try |
| modify, alter | change |
| purchase, utilise, perform | buy, use, do |
| via, e.g., i.e., etc. | through, for example, that is, (no word) |
| prior to, subsequently, upon | before, then, when |
| about, around (a quantity) | approximately |
| occur, encounter | "there is", find |
