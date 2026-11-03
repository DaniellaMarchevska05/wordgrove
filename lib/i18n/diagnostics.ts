// Finite app-owned diagnostics. Raw Error objects retain their original identity.
// This table never receives saved lesson, user, assistant, or provider content.
export const diagnosticCodes = {
  NAMED_LESSON_NOT_RESERVED: "setFirst.notStarted",
  PROFILE_CHANGED: "error.profileChanged",
  IMPORT_AUTH: "diagnostic.f29e2f3040c5",
  IMPORT_ACCESS: "diagnostic.9df11753314f",
  IMPORT_BILLING: "diagnostic.df85362b309d",
  IMPORT_RATE_LIMIT: "diagnostic.640eacc215fc",
  IMPORT_TIMEOUT: "diagnostic.271d85fa6d4d",
  IMPORT_PROVIDER_SCHEMA: "diagnostic.18f8832d6dfd",
  IMPORT_MODEL: "diagnostic.d1905d113c48",
  IMPORT_PROVIDER_REQUEST: "diagnostic.6b6afaa677e3",
  IMPORT_PROVIDER_UNAVAILABLE: "diagnostic.f11ecd5bf6ab",
  IMPORT_RESPONSE_UNUSABLE: "diagnostic.3385c18fd726",
  IMPORT_RESPONSE_SCHEMA: "diagnostic.349d1769a0eb",
  IMPORT_RESPONSE_REFUSED: "diagnostic.7c7d616c2c90",
  IMPORT_RESPONSE_TRUNCATED: "diagnostic.d8379314e2b1",
} as const;
export const ownedDiagnostics = {
  "Choose an available set in this profile.": "setFirst.changed",
  "This set changed. Select it again before starting.": "setFirst.changed",
  "Add words to this set before starting.": "talk.thisSetIsEmptyAddWordsIn",
  "Lessons and Talk use complete sets of up to 20 words. Edit this set or choose a smaller one.":
    "setFirst.limit",
  "Choose a named set before starting practice.": "setFirst.chooseToStart",
  "Choose a named set before talking.": "setFirst.chooseToStart",
  "Choose a named set to start a new lesson.": "setFirst.chooseToStart",
  "Choose a complete set, not one word.": "setFirst.chooseToStart",
  "This earlier conversation is read-only. Start a new chat with a named set.":
    "setFirst.historyReadOnly",
  "This conversation belongs to its original set. Start a new chat to change sets.":
    "setFirst.boundConversation",
  "This set changed. Start a new chat with the current set.":
    "setFirst.changed",
  "This lesson request already belongs to a different saved context.":
    "setFirst.requestConflict",
  "This request belongs to an earlier lesson. Read its saved status.":
    "setFirst.requestConflict",
  "Each word can have only one definition.": "setFirst.oneDefinition",

  "This set is no longer available in these languages. Choose a set again.":
    "diagnostic.2b414843c303",
  "This set changed. Choose it again before talking.":
    "diagnostic.ec7a4ce52b37",
  "This set is empty. Add words before talking.": "diagnostic.1796da5fa8c3",
  "Talk supports sets of up to 20 words. Choose a smaller set.":
    "diagnostic.71bfc8e1eb5a",
  "Live AI needs a server-side OPENAI_API_KEY. Choose the labeled free demo or enter words manually.":
    "diagnostic.4124901962e5",
  "Saved word not found for these languages.": "diagnostic.4dfc389ea1b7",
  "Confirm this paid send before uploading your recording.":
    "diagnostic.885494650310",
  "Recording prompt not found for these languages.": "diagnostic.b4483f02c296",
  "Choose WAV or MP3 audio only.": "diagnostic.44886ab6d9c5",
  "This recording prompt expired. Prepare a fresh prompt before sending.":
    "diagnostic.018527f96900",
  "Recording feedback was not confirmed. The paid request may have been processed; it will not be automatically sent again. Read its saved status.":
    "diagnostic.00d788aa7391",
  "This outfit has not been earned yet.": "diagnostic.64852f26488d",
  "Choose a saved word in your current languages.": "diagnostic.762fccfe8004",
  "This prompt does not belong to your current languages.":
    "diagnostic.6b8863ab4ff9",
  "Conflicting retry. This prompt already has a different response.":
    "diagnostic.53302e8e2f6d",
  "This prompt expired. Choose the word again.": "diagnostic.1350eba0af20",
  "This word changed or was deleted. Choose a fresh prompt.":
    "diagnostic.f5e08620247e",
  "Use the saved word or phrase and at least two additional words. This checks text only.":
    "diagnostic.9479ee6349a6",
  "Word not found.": "diagnostic.6dffe4b1d2c0",
  "Practice item not found.": "diagnostic.78b8335eb3b0",
  "Conflicting retry. This item already has a different answer.":
    "diagnostic.e32e589df271",
  "This session expired. Start a fresh session.": "diagnostic.a05f5dd93395",
  "This word was deleted. Start a fresh session.": "diagnostic.5028f57aa277",
  "This session belongs to different languages. Start a fresh session.":
    "diagnostic.8be21ccceb9f",
  "This word was edited. Start a fresh session.": "diagnostic.ba62b629065c",
  "This word was already reviewed in another session. Start a fresh session.":
    "diagnostic.313621944edf",
  "Supply each manual definition only once.": "diagnostic.5b985431b955",
  "A definition belongs to a word outside the selected set.":
    "diagnostic.4d99d6b7ff4b",
  "A definition draft belongs to an older word snapshot. Reload the preparation.":
    "diagnostic.a3e11d7955d1",
  "This sample has an authored definition. Edit its word meaning before supplying a different sense.":
    "diagnostic.1fba26317caf",
  "Demo knows six sample words only. Use the sample text, enter a word manually, or choose live AI.":
    "diagnostic.75faa9952664",
  "A lesson word was edited or removed. Keep the saved history and start a fresh lesson.":
    "diagnostic.146cb92573bc",
  "Lesson not found for these languages.": "diagnostic.e70320e8ecd2",
  "Conflicting lesson request.": "diagnostic.fc10e598a540",
  "A lesson in another mode is already in progress. Open or abandon it before starting another.":
    "diagnostic.0b721300a1ff",
  "Add at least one saved word to start a lesson.": "diagnostic.87d368bce22b",
  "This lesson is not ready to publish.": "diagnostic.bbe1a7b20a9b",
  "Lesson has an unsupported number of steps.": "diagnostic.21ff68a3cb27",
  "Open this lesson in the set workspace.": "diagnostic.8cd5433b6143",
  "This lesson cannot be paused or resumed.": "diagnostic.e43d92176b9a",
  "Preparation was already sent or closed. Read its saved status instead.":
    "diagnostic.3bd31d296e9f",
  "This request was already sent. Read its status before abandoning.":
    "diagnostic.8e5b8230f895",
  "Use the set lesson answer route.": "diagnostic.6243995f6a7e",
  "Resume this lesson before continuing.": "diagnostic.28dfe6afdb85",
  "This is not the current lesson step. Reload the saved lesson.":
    "diagnostic.2e64ebf75c64",
  "No hint is available for this step.": "diagnostic.55fd8567428e",
  "This step has no flashcard to reveal.": "diagnostic.8155ed13ee5a",
  "Conflicting answer retry. The first answer is already saved.":
    "diagnostic.bd5f23574421",
  "Answer is too long.": "diagnostic.2cda1ac4c62d",
  "Reveal this flashcard before continuing.": "diagnostic.49bdab7d1c39",
  "Choose one of the issued answers.": "diagnostic.d7c9345948b3",
  "Lesson preparation is no longer active.": "diagnostic.87922a6e6b5a",
  "Conflicting paid request.": "diagnostic.55a0445d2923",
  "Lesson preparation was cancelled or closed.": "diagnostic.cca0b76aa5d0",
  "This paid request was already dispatched. Read its saved status; do not resend it.":
    "diagnostic.94f4a9ca3b74",
  "Paid request is not awaiting a result.": "diagnostic.8c1da3c3a66e",
  "Generated lesson did not cover the selected words. No lesson was saved.":
    "diagnostic.469faaf7d069",
  "Generated context omitted a selected word. No lesson was saved.":
    "diagnostic.eb03ad03c5b2",
  "Generated grammar answer and explanation are inconsistent.":
    "diagnostic.6a3f5f09d34c",
  "Lesson step has an unknown target.": "diagnostic.22ed61420a7b",
  "Lesson content exceeds its limits.": "diagnostic.78db08cb2a34",
  "Lesson choices are ambiguous.": "diagnostic.da701463bb85",
  "The cloze cannot conceal one unambiguous target.": "diagnostic.5c5dae22a9cc",
  "Sentence tokens do not match the stored answer.": "diagnostic.6ad66dd26cb5",
  "Grammar practice needs an authored answer and explanation.":
    "diagnostic.2e71c05893e4",
  "Existing lesson uses a different mode.": "diagnostic.32ed087a25dc",
  "These saved examples could not form a supported lesson. No answers were recorded. Edit the examples or start a fresh lesson.":
    "diagnostic.eed780ea88da",
  "This live request was already sent. Read the lesson status; it will not be billed again automatically.":
    "diagnostic.b3dd23033614",
  "Live lesson could not be completed. The paid request may have been processed; no automatic retry or free replacement was made. Read its saved status.":
    "diagnostic.b95182239722",
  "Learning profile not found.": "diagnostic.1ad28b31c688",
  "Level context belongs to another learning profile.":
    "diagnostic.e07ea546f03d",
  "Your level changed elsewhere. Synchronize and choose again.":
    "diagnostic.a32b8f8df595",
  "Suggestion request belongs to another profile.": "diagnostic.c705cbdb5100",
  "Suggestion owner does not match this learning profile.":
    "diagnostic.31057ae242d4",
  "This request ID already belongs to a different word or request.":
    "diagnostic.657fae208fdb",
  "This suggestion request does not match the word and profile.":
    "diagnostic.ce41e1f62a8f",
  "An earlier lookup for this word is unconfirmed. Read its saved status; no new lookup was sent.":
    "diagnostic.12b2db864fa7",
  "Suggestion owner is unavailable.": "diagnostic.f871ac8dc2fd",
  "Choose the paid suggestion explicitly.": "diagnostic.ac01f074851d",
  "The suggestion outcome is unconfirmed and may have been charged. Read saved status; this request will not be sent again automatically.":
    "diagnostic.7ffcd7530575",
  "Image type does not match file contents.": "diagnostic.f497b0eda03c",
  "Use a static image up to 6000 pixels per side and 16 megapixels.":
    "diagnostic.a32c8e443fc3",
  "Decoded image is too large. Try a smaller crop.": "diagnostic.f15d2cf0facc",
  "Choose a PNG, JPEG or WebP image, or a PDF, with matching file contents.":
    "diagnostic.4640dc7eadee",
  "Use PNG, JPEG, WebP, WAV, MP3, M4A or WebM with matching file contents.":
    "diagnostic.abc7000a6547",
  "Choose an audio-only recording.": "diagnostic.620d639e6572",
  "Use one PDF up to 5 MB.": "diagnostic.02a219f013e3",
  "PDF type does not match its contents.": "diagnostic.622d7bf14924",
  "PDF could not be safely read. Use an unencrypted, valid PDF with at most 10 pages and 12,000 text characters.":
    "diagnostic.4a8cea4e9244",
  "Conversation not found for this learning profile.":
    "diagnostic.88f52cc39c93",
  "Saved reply unavailable for this profile.": "diagnostic.7271038fe5bd",
  "Saved voice status unavailable. No new request was sent.":
    "diagnostic.e290522cf0aa",
  "This reply is too long for AI voice.": "diagnostic.54aa0a26fc79",
  "Saved voice context unavailable.": "diagnostic.743df33bd445",
  "Invalid saved audio.": "diagnostic.2e380f4a06fe",
  "AI voice outcome unknown. Read saved status; do not resend.":
    "diagnostic.ad137b8d712f",
  "Wordgrove accepts loopback requests only. Open http://127.0.0.1:3000.":
    "diagnostic.12ef0f57e8d6",
  "A matching local Origin header is required.": "diagnostic.d56002c31aa0",
  "Upload is too large.": "diagnostic.b13c5a25b51c",
  "Request body is required.": "diagnostic.4f654a37411e",
  "Expected JSON.": "diagnostic.cfe12b6463a3",
  "Invalid JSON.": "diagnostic.70fddef4dd5b",
  "This set could not be prepared. Your words are safe; start a fresh request or edit the examples.":
    "diagnostic.e7844e18d7d3",
  "This paid preparation was already sent. Read its saved status; it will not automatically resend.":
    "diagnostic.8528d5b27684",
  "Paid set preparation was not confirmed. It may have been processed; no automatic paid retry or free substitute was made.":
    "diagnostic.a13a0c4af8bd",
  "Set lesson not found for these languages.": "diagnostic.444965265036",
  "Select 1–20 different words without duplicates.": "diagnostic.8ed3578db809",
  "An earlier request cannot accept new definition inputs.":
    "diagnostic.af5b9f52563c",
  "Conflicting set request. The saved selection and order cannot change.":
    "diagnostic.9ac0bee88baf",
  "Another set lesson is saved. Resume or explicitly abandon it before starting a different request.":
    "diagnostic.8b684219e66a",
  "A selected word is missing or belongs to another language pair.":
    "diagnostic.d7afc8213168",
  "Set preparation is closed.": "diagnostic.b7cd4a557da9",
  "Set content must cover every selected word exactly once.":
    "diagnostic.749bee0bc961",
  "Prepared content changed a frozen definition.": "diagnostic.4d63ad26e4d8",
  "A board omitted or duplicated a selected word.": "diagnostic.5daabfd7bc63",
  "This item is not a member of the issued stage.": "diagnostic.823e258c3283",
  "Only unresolved items in the current stage can be answered.":
    "diagnostic.452eb2de9302",
  "Read and acknowledge the whole vocabulary set first.":
    "diagnostic.d0bcf24734b7",
  "Choose an issued meaning or word class.": "diagnostic.da53f197f17e",
  "Choice does not belong to this stage.": "diagnostic.9d126e96e661",
  "Write an answer for this worksheet row.": "diagnostic.b0dbd47e1bcd",
  "Write a reflection or finish this practice.": "diagnostic.2c53f405dbbf",
  "Acknowledge this reading stage.": "diagnostic.66edfe262e81",
  "Stage not found.": "diagnostic.78f008497256",
  "Stage continuation does not accept a different answer payload.":
    "diagnostic.b7a4f140ea94",
  "This is not the current stage.": "diagnostic.28482720b601",
  "Complete every word in this stage before continuing.":
    "diagnostic.154643f176f3",
  "This preparation was already sent or closed.": "diagnostic.b5a60ea36d13",
  "Select 1–20 different words.": "diagnostic.6a477a75641d",
  "A selected word changed or belongs to another language pair.":
    "diagnostic.06871cbc1ac0",
  "This is not a worksheet stage.": "diagnostic.dd81b0a18a09",
  "Submit every worksheet row once in the issued order.":
    "diagnostic.6150d18d2179",
  "Conflicting worksheet retry. Keep every original answer, including saved mistakes.":
    "diagnostic.2226790cc2aa",
  "This worksheet is not current.": "diagnostic.6da3c56ffec4",
  "Generated set omitted or duplicated a selected word. No lesson was published.":
    "diagnostic.7b69f03c9fdb",
  "Generated set context or answer forms do not cover the frozen words.":
    "diagnostic.a56daefad677",
  "Choose one vocabulary context.": "diagnostic.b71190e13a51",
  "The focus word is not in the current language pair.":
    "diagnostic.5dd3ace1ca2f",
  "Choose a set or one focus word.": "diagnostic.8ea6e39f88a4",
  "The tutor is already replying to this conversation.":
    "diagnostic.c7b5776ffa13",
  "Tutor timeout.": "diagnostic.4a7293065de9",
  "Tutor call limit reached. Try a shorter request.": "diagnostic.3c3c62ba0bca",
  "Tutor context limit reached. Start a new conversation.":
    "diagnostic.27834a6d9791",
  "Tutor limit reached. Please start a shorter request.":
    "diagnostic.4e1e7f7ed29d",
  "Set not found in this profile.": "diagnostic.9ed2a1382acf",
  "A set member belongs to another profile.": "diagnostic.6388813c8750",
  "This request ID already belongs to a different set change.":
    "diagnostic.3f275ce06cf2",
  "This set changed elsewhere. Read the saved set before making another change.":
    "diagnostic.6cf7f0069f2b",
  "Choose each word only once.": "diagnostic.2ad36d81afec",
  "A set can hold up to 100 words.": "diagnostic.f7e96e400f11",
  "A word was removed or belongs to another profile.":
    "diagnostic.89b4a50e954a",
  "A saved word could not be linked.": "diagnostic.0850613bf607",
  "Saved set change not found in this profile.": "diagnostic.5dc1e0ffcbe5",
  "Contradictory spelling review response.": "diagnostic.ca47d67ae1ca",
  "A generated example cannot also request a spelling correction.":
    "diagnostic.21ab7ebe57b9",
  "This example belongs to another profile.": "diagnostic.ff2ad3e66625",
  "Conflicting example request.": "diagnostic.b03062c04a00",
  "Saved word not found for this profile.": "diagnostic.055e1b3472cb",
  "Review this saved word's spelling and meaning before requesting an example. No example can be applied.":
    "diagnostic.e8d490653f4d",
  "Contradictory generated example.": "diagnostic.21755a6d2c11",
  "The example must use the exact saved word or phrase.":
    "diagnostic.87d1d22dcd46",
  "Confirm this paid example request.": "diagnostic.113ffc04d149",
  "Example generation was not confirmed. It may have been processed; read saved status. It will not be sent again automatically.":
    "diagnostic.e1c24ead455b",
  "Example preview not found for this profile.": "diagnostic.704184e660ee",
  "No confirmed example is ready to apply.": "diagnostic.d1c1126bd450",
} as const;
