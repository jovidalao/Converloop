// English UI strings — the source of truth for the message key shape. Every
// other locale (see zh.ts) must provide the same keys, enforced by `Messages`.
export const en = {
  common: {
    edit: "Edit",
    delete: "Delete",
    rename: "Rename",
    cancel: "Cancel",
    save: "Save",
    back: "Back",
    close: "Close",
    confirm: "Confirm",
    retry: "Retry",
    loading: "Loading…",
    loadFailed: "Failed to load",
    copy: "Copy",
    details: "Details",
  },
  errorBoundary: {
    title: "Something went wrong",
    reload: "Reload",
  },
  startup: {
    title: "Converloop couldn't finish starting",
    description:
      "Your learning data is still on this device. Try again; if the problem continues, copy the detail below when reporting it.",
  },
  // User-facing errors thrown outside React (orchestrator / background runners).
  errors: {
    missingApiKey:
      "No API key configured, please fill it in on the settings page",
    lessonOnly:
      "Only focused-lesson sessions can confirm lesson mastery signals",
    lessonNoAgent: "This focused lesson has no learning agent linked",
    agentNotFound: "Learning agent not found",
    lessonTurnNotFound: "Focused-lesson turn not found",
    regenerateTurnNotFound: "Reply to regenerate not found",
    lessonNotLearnerOutput:
      "This turn is not learner output; nothing was written.",
    lessonNoWriteback: "No learning items to write back.",
    maintainerNoKey: "No API key configured",
    maintainerRunning: "Maintenance job already running",
    maintainerLanguageChanged:
      "The target language changed while the learner profile was updating. Run the update again for the current language.",
    sttNoProvider:
      "No speech-to-text provider selected. Choose one in Settings → Voice input.",
    sttNoKey:
      "No speech-to-text key configured. Add one in Settings → Voice input.",
    ttsNoKey:
      "Please configure the MiMo API key in Settings → Read aloud first.",
    ttsNoBaseUrl:
      "Please configure the MiMo Base URL in Settings → Read aloud first.",
    ttsBadBaseUrl: "MiMo Base URL must start with http:// or https://.",
    requestAuth:
      "Provider authentication failed. Check the API key or sign in again.",
    requestQuota:
      "The provider refused the request because of quota or rate limits.",
    requestTimeout: "The provider request timed out. Try again in a moment.",
    requestNetwork:
      "Network request failed. Check your connection or provider base URL.",
    requestFailed: "The provider request failed.",
    secondaryReplyFailed:
      "A second conversation partner couldn't reply. The main reply was kept. {reason}",
    optionalCapabilityFailed:
      "An optional AI check failed. Your main reply was kept. {reason}",
    conversationLanguageChanged:
      "This conversation belongs to another target language. Switch back to that learning language in Settings, or start a new conversation.",
    learningDataLanguageChanged:
      "The target language changed after this preview. Review the change again before applying it.",
    weakDrillRestart:
      "This weak-item session uses legacy or different-language learning data. Start a new weak-item drill.",
    weakDrillTutorDisabled:
      "Weak-item training requires the Correction Tutor. Enable it in the Agent Library, then start or retry the drill.",
    weakDrillBookkeepingRetry:
      "The weak-item attempt could not be saved safely. Retry this turn before continuing.",
    weakDrillComplete:
      "This weak-item drill is complete. Start a new drill to keep practicing.",
  },
  speak: {
    play: "Read aloud",
    stop: "Stop reading",
  },
  stt: {
    startRecording: "Voice input (speak, then click again to finish)",
    stopRecording: "Finish voice input (Esc to cancel)",
    noProvider:
      "Voice input is disabled until you choose an STT provider in Settings → Voice input.",
    micDenied:
      "Microphone unavailable — check the system microphone permission for Converloop.",
  },
  onboarding: {
    title: "Welcome to Converloop",
    subtitleLanguages:
      "Tell the coach who's learning what — you can change any of this later in Settings.",
    subtitleProvider:
      "Connect one AI model to power conversations and corrections. Your key stays on this device.",
    provider: "Model provider",
    keyPlaceholder: "Paste your {provider} API key",
    saveAndTest: "Save key & test connection",
    testOk: "Connected — the model replied “{sample}”.",
    loginOk: "Signed in. Subscription token saved.",
    noCredential: "No key or login found for this provider yet.",
    savedCredentialFound: "Saved credential found. Test it to continue.",
    next: "Next",
    finish: "Start learning",
    skip: "Skip for now",
  },
  slashMenu: {
    ariaLabel: "Slash commands",
    customBadge: "custom",
    editedBadge: "edited",
    customize: "Customize commands…",
    bodyMissing: "Type your input, then press Enter",
  },
  // Localized menu text for the built-in slash commands (commands.ts). Prompt-macro entries only
  // show these until the user overrides the text in settings — then their text wins as-is.
  slashCommands: {
    reply: "Draft a reply: drop a ready-to-edit suggestion in the box",
    btw: "Standalone side question: excluded from context and grading",
    btwHint: "<ask the AI anything>",
    topic: "Switch the conversation to a topic",
    topicHint: "<topic>",
    roleplay: "Role-play a scenario in this conversation",
    roleplayHint: "<scenario>",
    learn: "Learn a topic through conversation",
    learnHint: "<what to learn>",
    surprise: "Start chatting about a random topic",
    how: "Ask how to say something in the target language",
    howHint: "<what you want to say>",
    simpler: "Didn't catch that — ask your partner to say it more simply",
    keywords: "Get a few words or phrases you could use to reply",
    recap: "Recap this conversation: takeaways and what to review",
  },
  turnActivity: {
    thinking: "Thinking…",
    processing0: "Composing a reply…",
    processing1: "Matching learning focus…",
    processing2: "Preparing correction cues…",
    elapsedSeconds: "{n} seconds",
  },
  replyExplanation: {
    explain: "Explain",
    explainTooltip: "Explain this reply based on what you've mastered",
  },
  annotationIsland: {
    ariaLabel: "Selection learning actions",
    analyze: "Analyze",
    speak: "Read aloud",
    add: "Add",
    analyzing: "Analyzing…",
    selectTextHint: "Please select content that contains text or numbers",
    added: "Added to learning data: {label}",
    previewTitle: "Preview learning item",
    confirmAdd: "Add item",
    saving: "Saving…",
  },
  corrections: {
    category: {
      grammar: "Grammar",
      word_choice: "Word choice",
      collocation: "Collocation",
      spelling: "Spelling",
      punctuation: "Punctuation",
      register: "Register",
      naturalness: "Naturalness",
    },
    severity: {
      minor: "Minor",
      moderate: "Moderate",
      major: "Major",
    },
    nativeInputTitle: "Native-language / mixed input",
    nativeFallback: "Native",
    analyzing: "Analyzing…",
    correct: "Looks correct",
    noChanges: "No corrections needed",
    unavailable: "Correction unavailable",
    retry: "Regenerate correction",
    explain: "Explain",
    languageCorrection: "Language correction",
    correctedSentence: "Corrected sentence",
    naturalExpression: "Natural expression",
    expressionTemplate: "Reusable pattern",
    grammarDetails: "Grammar details",
    explanationHeader: "Explanation",
    keyItems: "Key words / patterns",
    degraded:
      "Correction fell back to plain text this turn; not recorded in mastery",
    showDiagnostic: "Show diagnostics",
    hideDiagnostic: "Hide diagnostics",
  },
  learningAgentDialog: {
    editAria: "Edit lesson {name}",
    title: "Edit lesson",
    builtIn: "Built-in lesson",
    custom: "Custom lesson",
  },
  coach: {
    title: "Learning coach",
    waitingInput: "Waiting for input",
    subtitle: "Your focus, updated each turn",
    type: {
      vocab: "Vocabulary",
      grammar: "Grammar",
      collocation: "Collocation",
      error_pattern: "Error pattern",
      expression_gap: "Expression gap",
    },
    // coach.signal.* is also used by the Mastery view's evidence list.
    signal: {
      error: "Marked wrong",
      correct: "Used correctly",
      introduced: "Newly introduced",
      gap: "Expression gap",
    },
    focus: {
      empty:
        "Start chatting — this shows the one thing most worth your attention after each sentence.",
      clean:
        "Nothing to fix in your last sentence. Keep the conversation going.",
      gapKicker: "You wanted to say",
      template: "Template: {template}",
      expand: "Show details",
      fixKicker: "Your last sentence",
      viewSentence: "View this sentence",
      recurringKicker: "Recurring ×{n}",
      recurringHint: "Watch for this next time.",
      praiseKicker: "Nicely done",
    },
    recall: {
      kicker: "Try to use this next",
    },
    lesson: {
      explain: "Explain this point",
      loading: "Explaining…",
      regenerate: "Explain again",
    },
    applied: "Applied {n} items.",
    confirmWrite: "Confirm write",
    dismiss: "Dismiss",
    proposal: {
      create: "Add to learning data: {label}",
      update: "Update: {label}",
      delete: "Remove: {label}",
      merge: "Merge {label} → {target}",
    },
    pendingMemoryTitle: "Pending memory",
    viewAllData: "View all learning data",
    // coach.hints.regenerate is used by the chat input's hint overlay.
    hints: {
      regenerate: "Try another",
    },
  },
  logs: {
    title: "Logs",
    description:
      "A record of every agent run — conversation, task planning, profile maintenance, summaries, and manual runs — filterable by source and status.",
    allSources: "All sources",
    allStatuses: "All statuses",
    refresh: "Refresh",
    empty: "No runs match these filters.",
    pageInfo: "Page {page} / {pages} · {total} items",
    prev: "Previous",
    next: "Next",
    source: {
      conversation: "Conversation",
      task_agent: "Task planning",
      maintainer: "Profile maintenance",
      summary: "Summary",
      manual: "Manual",
      ai_service: "AI service",
    },
    status: {
      succeeded: "Succeeded",
      failed: "Failed",
      running: "Running",
      pending: "Pending",
    },
  },
  learningAgents: {
    title: "Create lesson",
    description:
      'A "lesson" opens a new conversation with a teacher-style system prompt; it can explain in your native language or drill in your target language. After creating it, it appears in Practice Center, where you can start or edit it.',
    projectTitle: "Learning project",
    projectPlaceholder:
      "e.g. I have a frontend job interview in English next month — help me build a practice plan.",
    planning: "Planning…",
    generateProject: "Generate project",
    existingProjects: "Existing learning projects",
    nextActions: "Next actions",
    generatedLessons: "Generated lessons: {lessons}",
    projectLessons: "Project lessons",
    lessonProgress: "{done}/{total} lessons done",
    markLessonDone: "Mark lesson done",
    markLessonUndone: "Mark lesson not done",
    startLesson: "Start",
    statusActive: "Active",
    statusCompleted: "Completed",
    statusArchived: "Archived",
    projectStatusUpdated: "Project status updated.",
    canDoGoals: "Can-do goals",
    baselineTask: "First attempt",
    transferTask: "Transfer task",
    recordBaseline: "Record first attempt",
    baselineDone: "First attempt recorded",
    recordTransfer: "Record transfer evidence",
    transferDone: "Transfer demonstrated",
    baselineRecorded: "First-attempt evidence recorded.",
    transferRecorded: "Transfer evidence recorded; goal achieved.",
    materialTitle: "Learn from desktop material",
    materialDescription:
      "Import text, Markdown, CSV, JSON, or a PDF. Images can be previewed, but need your written description because the current cross-provider interface is text-only.",
    chooseMaterial: "Choose material",
    replaceMaterial: "Replace material",
    materialTaskPlaceholder:
      "What should you be able to do with this material? e.g. summarize it for a colleague or reply to it.",
    imageTaskPlaceholder:
      "Describe what the image shows and the real task you want to practise.",
    imageCapabilityNote:
      "The image is kept only as a local preview; its pixels are not sent to the language model.",
    imageDescriptionRequired: "Describe the image before creating a project.",
    createFromMaterial: "Create project from material",
    packageSection: "Import / export lessons",
    packageNote:
      "A share package only contains the prompt, permissions, and lesson structure — not your learning data, conversation history, or keys.",
    export: "Export",
    packagePlaceholder:
      "Paste converloop.package JSON. Old lang-agent.package files still import.",
    packageSummary: "{summary} · Reads: {reads} · Writes: {writes}",
    importing: "Importing…",
    importPackage: "Import package",
    importConfirmTitle: 'Import "{name}"?',
    importConfirmDesc:
      "{summary}. Runtime skills are imported disabled by default; lessons are available after import.",
    importEnabled: "Enabled after import",
    importDisabled: "Imported disabled by default",
    nlCreate: "Create from natural language",
    lessonPlaceholder:
      "e.g. Create a teacher that drills business email openings and closings, generating exercises from my expression gaps.",
    creating: "Creating…",
    autoCreate: "Auto-create",
    projectCreated: "Created a learning project and generated {n} lessons.",
    lessonCreated:
      "Lesson created. It's been added to Practice Center — start it directly or edit it there.",
    exported: 'Exported to the package text box under "Import / export" below.',
    imported: "Package imported: {lessons} lessons, {skills} skills.",
    importedSkipped:
      "{n} identical item(s) were already installed and were skipped.",
  },
  sidebar: {
    justNow: "just now",
    newChat: "New chat",
    newChatTooltip: "New chat {shortcut}",
    quickfire: "Scenario drills",
    quickfireTooltip:
      "Scenario drills: set one scenario, handle the concrete situations it throws at you",
    dictation: "Dictation",
    dictationTooltip:
      "Dictation drill: listen to a sentence and type exactly what you hear",
    reviewDrill: "Weak-spot drill",
    reviewDrillTooltip:
      "Active retrieval: micro-tasks that make you produce your due-for-review items",
    customLearning: "Practice Center",
    customLearningTooltip: "Start a training mode or browse focused lessons",
    conversationReplay: "Conversation replay",
    conversationReplayTooltip:
      "Revisit your own conversations by listening or typing what you hear",
    listening: "Listening replay",
    listeningTooltip:
      "Play the lines from your past conversations in order, on repeat — for ear training",
    dictationReview: "Replay review",
    dictationReviewTooltip:
      "Replay the real sentences you've chatted and type them back — served from cache, offline",
    group: {
      pinned: "Pinned",
      today: "Today",
      week: "This week",
      earlier: "Earlier",
    },
    pin: "Pin",
    unpin: "Unpin",
    moreActions: "More",
    noConversations: "No conversations yet",
    settings: "Settings",
    settingsTooltip: "Settings {shortcut}",
    back: "Back",
    resizeTooltip: "Drag to resize",
    sectionSettings: "Settings",
    sectionProfileDatabase: "Learning & data",
    general: "General",
    customization: "Conversation settings",
    personas: "Conversation settings",
    llmProviders: "AI model",
    sttProviders: "Voice input",
    ttsProviders: "Read aloud",
    slashCommands: "Slash commands",
    designNotes: "Design notes",
    about: "About",
    data: "Data",
    capabilities: "Capabilities",
    logs: "Logs",
    profile: "Learning profile",
    deleteLessonTitle: 'Delete lesson "{name}"?',
    deleteLessonDescription: "Existing conversations won't be deleted.",
    deleteConversationTitle: 'Delete conversation "{title}"?',
    deleteConversationDescription: "This action cannot be undone.",
  },
  conversationReplay: {
    listening: "Listen",
    dictation: "Dictation",
  },
  quickfire: {
    startTitle: "Scenario drills",
    startDescription:
      "Give me a scenario and I'll throw concrete situations at you to handle — take your time, check your corrections, and a quick model answer comes before the next one.",
    recommendedTopics: "Recommended topics",
    scenarioPlaceholder: "Describe a scenario… or pick one above",
    refresh: "Regenerate",
  },
  reviewDrill: {
    startTitle: "Weak-spot drill",
    startDescription:
      "I'll pick the items most worth reviewing right now and design micro-tasks that make you produce each one from memory — the fastest way to make them stick.",
    itemsLabel: "Up for review",
    empty:
      "Nothing is due for review right now. Chat or practice a bit more, then come back.",
    start: "Start drill",
    startHint: "Press “Start drill” above to begin",
  },
  drillReport: {
    button: "Session report",
    generating: "Writing the session report…",
    title: "Session report",
  },
  drillDialog: {
    createTitle: "New drill template",
    editTitle: "Edit drill template",
    subtitle:
      "A drill template is one Markdown document: frontmatter for the mechanics, sections for the prompts.",
    describePlaceholder:
      'Describe the training you want, e.g. "give me native-language sentences to translate aloud"…',
    generate: "Generate with AI",
    generateInvalid:
      "The generated document failed validation — see the errors below and fix or regenerate.",
    externalHint:
      "Prefer your own AI? Copy the authoring guide, paste it into ChatGPT/Claude with your idea, then paste the result here.",
    copySpec: "Copy AI authoring guide",
    insertExample: "Insert example",
    importMarkdown: "Import .md",
    importTraining: "Import training",
    importedChoices:
      "This package contains {n} trainings. Choose one to review.",
    specCopied: "Copied",
    documentPlaceholder:
      "Paste or write a converloop/drill@1 Markdown document…",
    errorsTitle: "The document failed validation",
    errorsHint:
      "Tip: paste these errors back to the AI that wrote the document and ask it to fix them.",
    validSummary: "Valid: “{name}” · interaction: {interaction}",
  },
  drill: {
    start: "Start",
    startHint: "Use the Start button above to begin",
    recommendedTopics: "Recommended topics",
    refresh: "Regenerate",
    noRecommendedTopics:
      "No recommendations are available yet. Type your own topic below, or set up an LLM provider and try regenerating.",
    themePlaceholder: "Describe a topic… or pick one above",
  },
  newChat: {
    choosePersona: "Choose a conversation partner",
    recentPersonas: "Recently used",
    allPersonas: "All partners",
    startGroup: "Start a group chat",
    createPersona: "Create a partner",
    groupTitle: "Start a group chat",
    groupDescription:
      "Choose 2–4 conversation partners. Each follows the same chat and shares only learning goals, preferences, and mastery.",
    groupName: "Group name (optional)",
    groupNamePlaceholder: "e.g. Weekend English Corner",
    groupSelected: "{n} selected · choose 2–4",
    useGroup: "Use this group",
    greetingMorning: "Good morning — warm up with a sentence or two?",
    greetingAfternoon: "Good afternoon — a few sentences to reset?",
    greetingEvening: "Good evening — wind down with some practice?",
    greetingNight: "Up late? Even one sentence counts.",
    recommendedTopics: "Recommended topics",
    refresh: "Regenerate",
    focusGrammar: "Your most frequent grammar miss",
    learnInChat: "Learn in chat",
    noRecommendedTopics:
      "No recommended topics are available yet. Type a first message below, or set up an LLM provider and regenerate.",
    providerLlm: "Model",
    providerTts: "Read aloud",
    providerStt: "Voice input",
    providerNotSet: "Not set",
    providerLocal: "On-device",
    providerChecking: "Checking connection",
    providerConnected: "Connected",
    providerDisconnected: "Set up required",
    ttsEdge: "Microsoft Edge",
    ttsMimo: "MiMo",
    sttSoniox: "Soniox",
    sttOpenai: "OpenAI compatible",
    sttParakeet: "Parakeet V3",
    sttQwen3: "Qwen3-ASR",
    ttsLangWarning:
      "This voice can't speak {language}. Switch to Microsoft Edge in Read aloud settings.",
    sttLangWarning:
      "This engine can't transcribe {language}. Use a cloud engine (Soniox / OpenAI) or Qwen3.",
  },
  dictation: {
    startTitle: "Dictation",
    startDescription:
      "Pick a theme and I'll read out sentences one at a time — type exactly what you hear, then I'll mark it and explain what you missed.",
    recommendedTopics: "Recommended themes",
    themePlaceholder: "Describe a theme… or pick one above",
    transcriptionPlaceholder: "Type what you hear…",
    awaitingEnterPlaceholder: "Press Enter or tap “Next question” to continue…",
    listenPrompt: "Listen and type what you hear",
    nextQuestion: "Next question",
    replay: "Replay",
    slowReplay: "Replay slowly",
    refresh: "Regenerate",
  },
  customLearning: {
    newDrill: "New drill template",
    duplicateDrill: "Duplicate as my drill template",
    exportDrill: "Copy document (.md)",
    deleteDrillTitle: "Delete drill template “{name}”?",
    deleteDrillDescription:
      "The drill template will be deleted. Existing sessions keep working from their snapshot.",
    title: "Practice Center",
    description:
      "Start a training mode or pick a focused lesson. Everything here opens a practice session built around your learning data — duplicate a built-in mode to tweak it, or invent your own with AI.",
    manage: "Create / manage",
    drillsLabel: "Training modes",
    lessonsLabel: "Focused lessons",
    empty: "No lessons yet. Create one from the button above.",
    previewHint: "Review this lesson before starting a new session.",
    startLesson: "Start lesson",
  },
  // Display texts for the built-in lessons seeded in db/learning-agents.ts. Applied only while a
  // row still matches its seed wording, so a user rename always wins (see lesson-display.ts).
  builtinLessons: {
    dailyReview: {
      name: "Daily review",
      description:
        "Opens with a today's practice report, then guides you through the top points to revisit.",
      intro:
        "Starts with a report of what you practised today — strengths, corrections, and the three points most worth revisiting — then turns each point into a short guided drill.",
    },
    grammarDrill: {
      name: "Grammar drill",
      description:
        "Explains each recent grammar mistake one by one, then drills them until they stick.",
      intro:
        "Diagnoses your recent grammar slips, grouped by underlying pattern, then drills them one at a time — explanation, examples, then sentences of your own — before moving to the next.",
    },
    expressionGap: {
      name: "Expression gap training",
      description:
        "Turns native-language or mixed-language fallback moments into reusable target-language patterns.",
      intro:
        "Revisits the moments you fell back to your native language, teaches the natural target-language phrasing as a reusable pattern, and has you produce a new sentence of your own with it.",
    },
  },
  listening: {
    title: "Conversation replay · Listen",
    settingsLabel: "Playback settings",
    selectConversations: "Conversations",
    selectAll: "All",
    selectVisible: "Shown ({n})",
    searchConversations: "Search conversations",
    clear: "Clear",
    sentenceCount: "{n} lines",
    noSelection: "Pick conversations to start listening",
    noItems: "The selected conversations have no playable lines yet.",
    noSelectionHint:
      "Their AI replies and the polished version of your own lines play in order.",
    play: "Play",
    pause: "Pause",
    prev: "Previous",
    next: "Next",
    seek: "Seek within the current line",
    repeatLabel: "Repeat",
    repeatTimes: "{n}×",
    speedLabel: "Speed",
    gapLabel: "Gap",
    gapOff: "None",
    gapSeconds: "{n}s",
    loopLabel: "Loop",
    reveal: "Show text",
    hide: "Hide text",
    sideUser: "You",
    sideAi: "Reply",
    userVoice: "Your lines",
    aiVoice: "AI lines",
    voiceDefault: "Default (global)",
    excludeSentence: "Remove from Listening and Dictation",
    excludedCount: "{n} removed line(s)",
    restoreExcluded: "Restore all",
    shortcutHint: "Space play/pause · ← → previous/next",
  },
  dictationReview: {
    title: "Replay review",
    modeAudio: "By ear",
    modeMeaning: "By meaning",
    typeAi: "AI replies",
    typeUser: "Your polished lines",
    sourceAi: "AI reply",
    sourceUser: "Your polished line",
    sourceConversation: "from “{title}”",
    defaultRecentSource: "Using your {n} most recent conversation(s).",
    customSource: "Using {n} selected conversation(s).",
    resetToRecent: "Use recent",
    autoplay: "Autoplay",
    noSelection: "Pick conversations to start replay review",
    noSelectionHint:
      "Replay the real sentences you've chatted — AI replies and the polished version of your own lines, all served from cache. Listen and type each one back.",
    noItems:
      "No matching lines in the selected conversations — try enabling another type.",
    allDone: "You have mastered every line in this mode.",
    allDoneHint:
      "Switch modes, pick another conversation, or practice them all again.",
    resetMastery: "Practice all again",
    resetConfirmTitle: "Practice these lines again?",
    resetConfirmDesc:
      "This clears mastery for the current replay queue and mode only. Conversation history stays unchanged.",
    settingsLabel: "Replay settings",
    contentLabel: "Lines to replay",
    queuePreview: "Queue preview",
    queueMore: "+{n} more lines",
    revealShape: "Show word count & length",
    inputPlaceholder: "Type what you hear…",
    inputPlaceholderMeaning: "Write the original sentence…",
    slow: "Slow",
    check: "Check",
    next: "Next",
    prev: "Previous",
    skip: "Skip",
    correct: "All correct",
    missedWords: "Missed {n} word(s)",
    masteredOtherMode: "{n} mastered in the other mode",
    translation: "Meaning",
    yourAnswer: "Your answer",
    playPronunciation: "Play pronunciation",
    pausePronunciation: "Pause pronunciation",
    resumePronunciation: "Resume pronunciation",
    playbackSpeed: "Playback speed",
    hint: "Hint",
    hintRule:
      "Hints fill one missing word; a correct answer after a hint does not advance mastery.",
    hintUsedNote:
      "Hint used — this answer is still checked, but a correct result will not advance mastery.",
    tryAgain: "Try again",
    submit: "Submit",
    showAnswer: "Show answer",
    meaningNeedsLlm: "By-meaning mode needs an LLM provider",
    translateNeedsLlm:
      "Showing the meaning needs an AI model — set one up in settings.",
    translateFailed: "Couldn't translate this line — try again.",
  },
  practiceStats: {
    trend: "Trend",
    activity: "Activity",
    goalCaption: "Today's goal progress",
    trendCaption: "Sentences/day · last {n} days",
    activityCaption: "Practice · last {n} days",
    sentencesTotal: "Total sentences",
    activeDays: "Active days",
    days: "{n}d",
    sentencesUnit: "{n} sentences",
    dayTooltip: "{count} sentences · {date}",
    goalMet: "Daily goal reached — anything more is a bonus.",
    goalRemaining: "{n} more to reach today's goal.",
    goalNone: "Nothing yet today — your goal of {goal} is waiting.",
    streakBest: "Best {n}d",
    streakAtRisk: "Practice today to keep your {n}-day streak.",
    streakStart: "Start a streak today.",
  },
  lessonReview: {
    reviewButton: "Review session & record mastery",
    reviewing: "Reviewing the session…",
    previewTitle: "Session review: items you demonstrated",
    apply: "Write {n} evidence item(s)",
  },
  commandPalette: {
    ariaLabel: "Quick jump",
    searchPlaceholder: "Search conversations, lessons…",
    noResults: "No matching results",
    practiceModes: "Practice modes",
    customLessons: "Custom lessons",
    recentConversations: "Recent conversations",
    newChat: "New chat",
    startNewSession: "Start a new session",
  },
  app: {
    expandSidebar: "Expand sidebar",
    collapseSidebar: "Collapse sidebar",
    back: "Back",
    forward: "Forward",
    newChat: "New chat",
    quickfire: "Scenario drills",
    dictation: "Dictation",
    reviewDrill: "Weak-spot drill",
    search: "Search",
    showCoach: "Show coach panel",
    hideCoach: "Hide coach panel",
    openFullCoach: "Open full view with coach",
    deriveFailed: "Failed to derive conversation: {error}",
    customLearningFallback: "Practice Center",
    smallWindow: "Small window",
    exitSmallWindow: "Exit small window",
    windowMinimize: "Minimize",
    windowMaximize: "Maximize",
    windowRestore: "Restore",
    windowClose: "Close",
  },
  actions: {
    "new-chat": "New chat",
    "command-palette": "Search conversations and lessons",
    "navigate-back": "Go back",
    "navigate-forward": "Go forward",
    "toggle-sidebar": "Show / hide sidebar",
    settings: "Open settings",
    "focus-sidebar": "Focus sidebar",
    "focus-chat": "Focus chat input",
    "focus-coach": "Focus coach panel",
    "toggle-coach-panel": "Show / hide coach panel",
    shortcuts: "Show shortcuts",
    "voice-input": "Start / stop voice input",
    "refresh-hints": "Refresh reply hint",
    "copy-latest-reply": "Copy latest AI reply",
    "toggle-latest-explanation": "Open / close latest AI reply explanation",
    "toggle-latest-reading-guide": "Open / close latest AI reply reading guide",
    "toggle-latest-bilingual": "Toggle latest AI reply translation",
    "speak-latest-reply": "Read latest AI reply aloud",
    "regenerate-latest-reply": "Regenerate latest AI reply",
    "jump-to-latest": "Jump to latest message",
    "slash-command": "Type a command",
    send: "Send message",
    "new-line": "New line",
    "stop-generating": "Stop generating",
    dismiss: "Close menu or dialog",
    "dictation-play": "Conversation replay: play pronunciation",
    "dictation-hint": "Conversation replay: hint current word",
    "dictation-reveal": "Conversation replay: show answer",
  },
  shortcutsDialog: {
    ariaLabel: "Keyboard shortcuts",
    title: "Keyboard shortcuts",
    subtitle: "Common actions can all be done from the keyboard.",
  },
  viewTitles: {
    today: "Today's training",
    conversationReplay: "Conversation replay",
    profile: "Learner profile",
    mastery: "Learning data",
    learning: "Create lesson",
    customLearning: "Practice Center",
    listening: "Conversation replay · Listen",
    dictationReview: "Replay review",
    design: "Design notes",
    agents: "Capabilities",
    logs: "Logs",
    general: "General settings",
    personas: "Conversation settings",
    customize: "Conversation settings",
    llm: "AI model",
    stt: "Voice input",
    tts: "Read aloud",
    commands: "Slash commands",
  },
  settings: {
    conversation: {
      title: "Conversation settings",
      description:
        "Set how practice should work, then choose who you talk with. Learning goals, preferences, and mastery are shared across every partner; personal facts and relationship histories are never retained.",
    },
    personas: {
      title: "Conversation partners",
      description:
        "Create distinct speaking partners. Existing conversations keep their original participants, while every partner uses the same learning-only memory.",
      create: "New partner",
      newTitle: "New partner",
      defaultBadge: "Default",
      setDefault: "Set as default",
      builtIn: "Built-in partner · editable, but cannot be deleted",
      custom: "Custom partner",
      available: "Available for new conversations",
      availableHint:
        "Turning this off does not alter conversations that already include this partner.",
      icon: "Icon",
      name: "Name",
      identitySection: "Identity and conversation style",
      voiceSection: "Voice and playback",
      introduction: "One-line introduction",
      prompt: "Core character direction",
      accent: "Accent / language variety",
      register: "Register",
      pace: "Conversation pace",
      casual: "Casual",
      neutral: "Neutral",
      formal: "Formal",
      relaxed: "Relaxed",
      balanced: "Balanced",
      brisk: "Brisk",
      edgeVoice: "Edge voice",
      mimoVoice: "MiMo voice",
      globalVoice: "Use global voice",
      speechRate: "Speed %",
      learningMemoryHint:
        "Partners keep their identity, voice, register, and pace. They share learning goals, practice preferences, and mastery; none keeps a private relationship or personal-life memory.",
      saved: "Partner saved.",
      duplicated: "Partner copied.",
      defaultUpdated: "Default partner updated.",
      deleteTitle: "Delete {name}?",
      deleteDescription:
        "The partner will disappear from new-chat choices. Existing conversation messages keep their saved identity snapshot.",
      deleted: "Partner deleted.",
    },
    customize: {
      toCapabilities:
        "Want to add a button, background analyzer, or reply rewrite? Go to Capabilities →",
    },
    general: {
      title: "General settings",
      description:
        "Adjust the app's appearance and learning languages. Changes here are saved locally right away.",
      appearanceGroup: "Appearance and interface",
      learningGroup: "Learning experience",
      theme: "Theme",
      accent: "Accent color",
      interfaceLanguage: "Interface language",
      nativeLanguage: "Native language",
      targetLanguage: "Target language",
      level: "Level",
      dailyGoal: "Daily goal",
      autoBilingual:
        "Auto-open bilingual reading for AI replies (sentence by sentence)",
      actionLabels: "Show text labels on chat action buttons",
      inputHintsAuto:
        "Auto reply hints each turn (generated along with the reply, usually no extra call)",
      glass: "Enable macOS glass effect",
    },
    backup: {
      title: "Data and backup",
      exportLabel: "Export learning data",
      exportButton: "Export backup",
      exporting: "Exporting…",
      exported: "Backup saved to {path}",
      importLabel: "Restore from a backup",
      importButton: "Import backup",
      importing: "Importing…",
      imported:
        "Backup restored. Current data was first saved to {safetyPath}. Reloading…",
      importConfirmTitle: "Replace all learning data?",
      importConfirmDesc:
        "This {source} backup contains {conversations} conversations · {turns} turns · {masteryItems} learning items, exported {date}. Restoring replaces everything currently in the app and cannot be undone.",
      importConfirmPortableDesc:
        "This {source} cross-platform backup contains {conversations} conversations · {turns} turns · {masteryItems} learning items, exported {date}. It replaces shared learning data but never restores legacy personal or relationship memory. This cannot be undone.",
      note: "Export one readable JSON file to move your learning progress between Converloop on iPhone, iPad, macOS, Windows, and Linux.",
      portableTitle: "One learning history, adapted to every device",
      portableDesc:
        "Cross-platform import moves conversations, correction memory, your learner profile, conversation partners, and projects. Desktop shortcuts, appearance, local capabilities, caches, and diagnostics stay on this device. API keys and login tokens never enter the backup.",
      platforms: {
        ios: "iPhone / iPad",
        macos: "macOS",
        windows: "Windows",
        linux: "Linux",
        unknown: "Converloop",
      },
    },
    shortcuts: {
      title: "Keyboard shortcuts",
      description:
        "Click Edit, then press a new key combination. A modifier key is required; Esc cancels. Some actions start unassigned.",
      edit: "Edit",
      recording: "Press keys…",
      unassigned: "Not set",
      reset: "Reset",
      resetAll: "Reset all",
      needModifier: "Add a modifier key (Cmd/Ctrl or Alt).",
      conflict: "Already used by “{action}”.",
    },
    themes: { light: "Light", dark: "Dark", system: "System" },
    accents: {
      gray: "Gray",
      blue: "Blue",
      purple: "Purple",
      claude: "Claude orange",
      vercel: "Vercel",
    },
    languages: { en: "English", zh: "中文" },
    card: {
      inUse: "In use",
      use: "Use",
    },
    llm: {
      title: "AI model",
      description:
        'All providers are listed below; each can be configured and saved independently. Open any one to edit its connection info — the "Use" button decides which one chat actually uses.',
      model: "Model",
      customModelOption: "{label} · Custom model",
      customModelId: "Custom model ID",
      modelId: "Model ID: {id}",
      contextWindow:
        "Context window (tokens · leave blank to infer from the model)",
      contextAuto: "Auto: {n}",
      jsonObjectFallback: "Degrade to JSON object mode",
      jsonObjectFallbackHint:
        "For endpoints that don't support response_format json_schema (DeepSeek / Qwen / Kimi / GLM / MiniMax and similar): the schema is added to the prompt and the reply is parsed leniently. On by default for providers known to lack it.",
      apiKeyLabel: "API key {state}",
      apiKeyStateSaved: "(saved · leave blank to keep)",
      apiKeyStateUnset: "(not set)",
      keyStorageNote:
        "Stored in your operating system's credential vault and never returned to the WebView or included in backups. Rust sends it only to the provider you configure.",
      saveKey: "Save key",
      clear: "Clear",
      clearKeyConfirmTitle: "Clear {provider} API key?",
      clearKeyConfirmDesc:
        "You will need to paste the key again before this provider can be used.",
      testing: "Testing…",
      testConnection: "Test connection",
      restorePreset: "Restore preset",
      restorePresetConfirmTitle: "Restore {provider} preset?",
      restorePresetConfirmDesc:
        "This resets the base URL, model, context window override, JSON fallback override, and custom model list for this provider.",
      statusSignedIn: "Signed in · subscription token",
      statusSignedOut: "Not signed in · browser subscription login required",
      statusKeySaved: "API key saved",
      statusKeyUnset: "No API key set",
      statusNotChecked: "Open to check credential",
      keySaved: "API key saved in the operating system credential vault.",
      keyCleared: "API key cleared from local storage.",
      loginSuccess:
        "✓ Signed in. Tokens are held by the operating system credential vault.",
      loginFailed: "✗ Login failed: {error}",
      loggedOut: "Signed out; token cleared.",
      noSubscription: "This provider doesn't support subscription login yet.",
      testNoCredential: "No API key / not signed in yet.",
      testOk: '✓ Connection OK — model replied: "{sample}"',
      modelAdded: "“{model}” added to the model list.",
      testFailed: "✗ Failed: {error}",
      subscriptionLogin: "Subscription login {state}",
      stateSignedIn: "· signed in",
      stateSignedOut: "· not signed in",
      waitingBrowser: "Waiting for browser authorization…",
      reLogin: "Sign in again",
      loginWithBrowser: "Sign in with browser",
      logout: "Sign out",
      logoutConfirmTitle: "Sign out of {provider}?",
      logoutConfirmDesc:
        "The saved subscription token will be removed from this device.",
      tokenRefresh: "The access token will auto-refresh before {date}.",
      subscriptionWarning:
        "⚠️ Using subscription tokens (claude.ai / ChatGPT) in third-party apps may violate the relevant terms of service and risk your account being flagged; for your own account, proceed at your own discretion.",
    },
    baseUrl: {
      openai: "Base URL (OpenAI-compatible)",
      gemini: "Base URL (Gemini native API)",
      anthropic: "Base URL (Anthropic)",
      deepseek: "Base URL (DeepSeek)",
      openrouter: "Base URL (OpenRouter)",
      xai: "Base URL (xAI Grok)",
      mistral: "Base URL (Mistral)",
      qwen: "Base URL (Qwen / DashScope)",
      moonshot: "Base URL (Moonshot / Kimi)",
      glm: "Base URL (Zhipu GLM)",
      minimax: "Base URL (MiniMax)",
      "claude-oauth": "Base URL (Anthropic official)",
      "codex-oauth": "Base URL (ChatGPT Codex backend)",
    },
    stt: {
      title: "Voice input (speech-to-text)",
      description:
        "Powers the microphone button in the chat composer. Recordings are transcribed by the selected STT provider and dropped into the input box for review before sending.",
      noProviderSelected:
        "No STT provider is selected. The chat microphone button will explain how to set one up when clicked.",
      disableVoiceInput: "Disable voice input",
      testTitle: "Test voice input",
      testHint:
        "Click the mic, say a short sentence, then click again to transcribe.",
      testNeedsProvider: "Choose an STT provider before testing.",
      testRecording: "Recording… click the mic again to stop.",
      testPartial: "Live transcript: {text}",
      testResult: "Transcript: {text}",
      testEmpty: "No speech was transcribed.",
      onlineGroup: "Online",
      onlineGroupHint:
        "Requires an API key and network — transcription runs in the cloud.",
      localGroup: "On-device",
      localGroupHint:
        "Runs offline on this machine — no key, private, after a one-time model download.",
      sonioxTitle: "Soniox (multilingual · recommended)",
      sonioxDescription:
        "Uses Soniox real-time streaming transcription — words appear in the input box as you speak. Language hints come from your native and target languages, while mixed-language input can still be detected automatically.",
      sonioxApiKeyLabel: "Soniox API key {state}",
      sonioxModel: "Soniox model",
      sonioxModelHint:
        "Use stt-rt-v3 by default; change this only when Soniox publishes a newer real-time model or alias.",
      openaiTitle: "OpenAI-compatible",
      openaiDescription:
        "Use OpenAI Whisper, Groq Whisper, or a local server that implements /audio/transcriptions.",
      openaiApiKeyLabel: "OpenAI-compatible STT key {state}",
      baseUrl: "Base URL (OpenAI-compatible)",
      model: "Model",
      parakeetTitle: "NVIDIA Parakeet V3 (on-device · no key)",
      parakeetDescription:
        "Runs fully on this device — no API key, no network once downloaded. Record-then-transcribe (no live streaming). Best for fast, private transcription when learning a European language.",
      parakeetLangNote:
        "Supports 25 European languages only — no Chinese, Japanese, or Korean. For Chinese, use Qwen3-ASR or a cloud STT provider; for Japanese/Korean, use Soniox or OpenAI-compatible STT.",
      parakeetModelLabel: "Model (~640 MB, downloaded once)",
      parakeetModelHint:
        "Downloaded from the official sherpa-onnx release to your app data folder. Kept across restarts; not included in backups.",
      parakeetDownload: "Download model",
      parakeetRedownload: "Re-download",
      parakeetDownloading: "Downloading… ({index}/{count})",
      parakeetDownloaded: "Downloaded",
      parakeetNotDownloaded: "Not downloaded",
      qwen3Title: "Qwen3-ASR (on-device · no key)",
      qwen3Description:
        "Runs fully on this device — no API key, no network once downloaded. Record-then-transcribe (no live streaming). Good local pick for Chinese/Cantonese; Japanese/Korean coverage is not claimed until verified with downloaded model tests.",
      qwen3ModelLabel: "Model (~1 GB, downloaded once)",
      keySaved: "STT API key encrypted and saved locally.",
      keyCleared: "STT API key cleared from local storage.",
      clearKeyConfirmTitle: "Clear STT API key?",
      clearKeyConfirmDesc:
        "Voice input for this cloud STT provider will stop working until you save a key again.",
    },
    tts: {
      title: "Read aloud",
      description:
        "The little speaker next to AI replies, corrections, and more-natural sentences in chat triggers speech synthesis. Identical sentences cache their audio to avoid repeat requests.",
      playbackGroup: "Playback behavior",
      providersGroup: "Voice providers",
      cacheCount: " {n} item(s) currently cached.",
      autoSpeak: "Auto-read AI replies",
      autoSpeakHint:
        "You can still tap the speaker to read manually after turning this off.",
      autoSpeakNatural: "Auto-read the more natural version",
      autoSpeakNaturalHint:
        "After correction finishes, read the tutor's more natural version of your sentence.",
      autoSpeakInterval: "Delay between auto-read items (seconds)",
      autoSpeakIntervalHint:
        "When both auto-read options are on, wait this long after the AI reply finishes.",
      mimoTitle: "MiMo (neural voice · API key required)",
      edgeTitle: "Microsoft Edge (free · no key needed)",
      edgeStatus: "Free to use · no API key needed",
      edgeDescription:
        "Uses Microsoft Edge online neural voices — free, no API key (synthesis goes through the local backend WebSocket).",
      mimoApiKeyLabel: "MiMo API key {state}",
      stylePrompt: "Reading style prompt (user message)",
      stylePromptPlaceholder:
        "Describe the tone, pace, and emotion of the reading…",
      voice: "Voice",
      model: "Model",
      baseUrl: "Base URL",
      rate: "Rate",
      pitch: "Pitch",
      mimoKeyPlaceholder: "MiMo API key…",
      testTts: "Test reading",
      testing: "Testing…",
      saveKey: "Save key",
      clear: "Clear",
      clearCache: "Clear reading cache",
      clearKeyConfirmTitle: "Clear MiMo TTS API key?",
      clearKeyConfirmDesc:
        "MiMo speech synthesis will stop working until you save a key again.",
      clearCacheConfirmTitle: "Clear reading cache?",
      clearCacheConfirmDesc:
        "This removes {n} cached audio item(s). They can be synthesized again later.",
      clearing: "Clearing…",
      mimoKeySaved: "MiMo TTS API key encrypted and saved locally.",
      mimoKeyCleared: "MiMo TTS API key cleared from local storage.",
      ttsOk: "✓ TTS OK — played {bytes} bytes of audio",
      testFailed: "✗ Failed: {error}",
      noMimoKey: "No MiMo TTS API key yet.",
      cacheCleared: "✓ Cleared reading cache ({n} item(s))",
      cacheClearFailed: "✗ Failed to clear cache: {error}",
    },
    commands: {
      title: "Slash commands",
      description:
        "Customize the / prompt commands used in chat. Each command turns into the prompt below before it's sent to the AI; the bubble still shows what you typed.",
      // {input} is the literal placeholder token (commands.ts PROMPT_INPUT_TOKEN); no interpolation param is passed.
      inputTokenHint:
        "Use {input} in a prompt to mark where the text you type after the command goes. A command without {input} (like /surprise) runs on its own.",
      builtinHeading: "Built-in commands",
      customHeading: "Your commands",
      add: "Add command",
      reset: "Reset",
      delete: "Delete",
      customEmpty:
        "No custom commands yet. Add one to create your own / shortcut.",
      nameLabel: "Command (no spaces)",
      descriptionLabel: "Menu description",
      promptLabel: "Prompt sent to the AI",
      argsHintLabel: "Input hint (shown in the menu)",
      promptPlaceholder:
        "Write the prompt. Use {input} where your typed text should go.",
      nameInvalid: "Use letters, digits, - or _; must start with a letter.",
      nameTaken: "This name is already used by another command.",
      previewLabel: "Preview of what the AI receives",
      // Stand-in shown inside the preview where {input} would be replaced.
      previewSample: "what you type",
    },
  },
  chat: {
    groupMembers: "Group members",
    currentPersona: "Conversation partner",
    personaMuted: "muted",
    unmutePersona: "Let this partner reply",
    mutePersona: "Mute replies",
    removePersona: "Remove {name} from this chat",
    startNewWith: "Start a new conversation",
    startWithPersona: "Start a new conversation with {name}",
    defaultModel: "Model",
    send: "Send",
    selectModel: "Select model",
    settingsDefaultModel: "Use settings default",
    sessionModel: "This conversation",
    emptyModelId: "Model ID not set",
    inputPlaceholderLesson:
      "Ask the teacher, answer exercises — native or target language…",
    inputPlaceholderPractice: "Write a natural reply, or type / for commands",
    composingReply: "Drafting a reply you can edit…",
    editUnavailableBusy:
      "Finish the current reply, grading, or voice input before editing",
    editFromHere: "Edit message",
    editEarlierTitle: "Edit an earlier message",
    editEarlierDesc:
      "Choose where to continue. A new conversation keeps this one unchanged. Editing here permanently removes this whole exchange (including the AI reply) and {n} newer turn(s).",
    editReplacesDraft: "Your current composer draft will be replaced.",
    editInNewConversation: "Edit in new conversation",
    editInCurrentConversation: "Edit in this conversation",
    editReplaceDraftTitle: "Replace your current draft?",
    editReplaceDraftDesc:
      "Editing the latest message removes that exchange, including the AI reply, and replaces the text currently in the composer.",
    editReplaceDraftConfirm: "Replace draft and edit",
    actionDiscardDraftTitle: "Leave your current draft?",
    actionDiscardDraftDesc:
      "Opening the new conversation will discard the text currently in the composer.",
    actionDiscardDraftConfirm: "Discard draft and continue",
    masteryWritten: "Wrote {n} mastery evidence item(s).",
    recordMastery: "Record this lesson answer as mastery evidence",
    masteryPreviewTitle: "Mastery evidence preview",
    masteryPreviewApply: "Write evidence",
    regenerateReply: "Regenerate reply",
    jumpToLatest: "Jump to latest",
    stopGenerating: "Stop generating",
    readingGuideTitle: "Show pinyin / furigana above target text",
    readingGuide: "Reading guide",
    bilingualTitle: "Target / native language sentence by sentence",
    bilingualReading: "Bilingual reading",
    btwLabel: "By the way · not in context",
    derivedContextLabel: "New conversation context prepared by Agent",
    context: {
      scenario: "Scenario",
      userRole: "Your role",
      aiRole: "AI role",
      difficulty: "Difficulty",
      continuity: "Continuity",
      opening: "Opening",
      constraints: "Constraints",
    },
    lessonStartFailed: "Failed to start lesson",
    derivationFailed: "Couldn't start the new conversation",
    sendFailed: "Send failed",
    sendFailedNoGrading: "Send failed, turn not graded",
    editFromHereTitle: "Restart from this message?",
    editFromHereDesc:
      "This message and all following turns will be discarded; the message text will return to the input for editing. Learning memory already recorded is unaffected.",
    editFromHereConfirm: "Discard and edit",
    lessonBadge: "Lesson",
    practiceBadge: "Practice",
    drillStartFailed: "Failed to start the drill",
    quickfireBadge: "Scenario drill",
    quickfireStartFailed: "Failed to start the scenario drill",
    dictationBadge: "Dictation",
    dictationStartFailed: "Failed to start dictation",
    reviewDrillBadge: "Weak-spot drill",
    reviewDrillStartFailed: "Failed to start the weak-spot drill",
    redo: "Say it again: re-produce the corrected version from memory",
    redoPrompt:
      "Say it again — express the same idea once more, using what the correction showed you. No peeking!",
    redoPlaceholder: "Say it again, the corrected way…",
    topicStartFailed: "Failed to start the conversation",
    derivedBadge: "New version",
    difficultyBadge: "Difficulty·{diff}",
    contextUsage: "~{used} / {limit} tokens · Context {pct}%",
    preparingLesson: "Preparing lesson…",
    lessonStartButton: "Start lesson",
    lessonStartHint: "Press “Start lesson” above to begin",
    startConversation: "Say something in your target language to start.",
    preparingContext: "Generating new conversation context…",
  },
  scopeLabel: {
    profile: {
      name: "Learner profile",
      desc: "interests, preferences, recent practice",
    },
    comfortable: {
      name: "Mastered scaffold",
      desc: "expressions, grammar, collocations safe to reuse",
    },
    weak_all: {
      name: "Weak items",
      desc: "vocab, grammar, collocations, error patterns still unmastered",
    },
    weak_grammar: {
      name: "Grammar / error patterns",
      desc: "recently missed or still-weak grammar points",
    },
    expression_gaps: {
      name: "Expression gaps",
      desc: '"want to say but can\'t" exposed by native/mixed input',
    },
    today_turns: {
      name: "Today's conversation",
      desc: "practice content and corrections from today or last 24h",
    },
    due_review: {
      name: "Due for review",
      desc: "items not revisited for a long time",
    },
    proficiency: {
      name: "Proficiency reading",
      desc: "difficulty calibration inferred from recent performance",
    },
  },
  mastery: {
    deleteTitle: 'Delete "{label}"?',
    deleteDesc: "The event log will be preserved.",
    errorRatio: "Errors/outputs {ratio}",
    lastSeen: "Last seen {date}",
    examplePlaceholder: "Example / original expression",
    notesPlaceholder: "Notes / target expression",
    markKnown: "Mark as mastered",
    startLesson: "Learn this point in a conversation",
    lessonTitle: "Focused lesson · {label}",
    markKnownTitle: 'Mark "{label}" as mastered?',
    markKnownDesc:
      "This resets its active error counters. The evidence timeline stays available.",
    history: {
      toggle: "Evidence timeline",
      empty: "No recorded observations for this item yet.",
      source: {
        review: "lesson write-back",
        manual: "added manually",
      },
      modality: {
        writing: "writing",
        speaking: "speaking",
        listening: "listening",
        reading: "reading",
      },
      assistance: {
        none: "no help",
        intent: "intent cue",
        keyword: "keyword hint",
        replay: "replay",
        sentence_starter: "sentence starter",
        model: "model answer",
        copy: "copied model",
      },
      elicitation: {
        spontaneous: "spontaneous",
        targeted: "targeted",
        review_task: "review task",
      },
      outcome: {
        correct: "correct",
        partial: "partial",
        error: "error",
        self_repaired: "self-repaired",
        introduced: "introduced",
      },
    },
    searchPlaceholder: "Search key, label, example",
    allStatuses: "All statuses",
    allTypes: "All types",
    status: {
      struggling: "Struggling",
      learning: "Learning",
      known: "Mastered",
    },
    empty: "No matching items",
    naturalEditTitle: "Edit data with natural language",
    naturalEditPlaceholder:
      'e.g. Mark grammar:article_usage as mastered; delete the duplicate make/do collocation; add an expression gap "politely decline a request".',
    naturalEditNote:
      "The system converts the request to a limited set of data operations before code executes it; it does not directly modify counts.",
    processing: "Processing…",
    apply: "Apply",
    preview: "Preview",
    previewTitle: "Preview changes",
    applyPreview: "Apply preview",
    applyPreviewTitle: "Apply these learning-data changes?",
    applyPreviewDesc:
      "This will apply {n} planned operation(s). Counts are only changed through the app's safe data-edit operations.",
    applied: "{summary} Applied {n} item(s).{skipped}",
    skippedSuffix: " Skipped: {items}",
    operation: {
      create: 'Create "{label}" ({type}) as {status} with key {key}.',
      update: "Update {key}: {changes}.",
      delete: "Delete {key}.",
      merge: "Merge duplicate {source} into {target}.",
      setStatus: "set status to {status}",
      setLabel: 'rename to "{v}"',
      setExample: 'set example to "{v}"',
      setNotes: 'set notes to "{v}"',
      noFieldChanges: "no visible field changes",
    },
    mergeSuggestions: "Possible duplicate learning items",
    mergeSuggestionsNote:
      "These are local text-similarity suggestions. Nothing is merged automatically.",
    merge: "Merge",
    mergeSuggestionTitle: "Merge these learning items?",
    mergeSuggestionDescription:
      'Merge "{source}" into "{target}". Counts and evidence will be combined under the target key.',
  },
  profile: {
    description:
      "A learning-only profile shared across devices and conversation partners. It stores goals, practice preferences, mastery, and expression gaps—not identity or personal-life facts.",
    loading: "Loading profile…",
    sections: "Profile sections",
    modulesCount: "{n} section(s)",
    aiCustomTitle: "Practice preferences",
    aiCustomDesc:
      "Describe your preferences in natural language; the system will write them to your profile and distribute to the corresponding modules.",
    aiPreferenceBadge: "Your settings · preserved when AI maintains profile",
    aiCustomAriaLabel: "Describe practice preferences in one sentence",
    smartDraftPlaceholder:
      "e.g. Use Australian English in conversation; I often dictate, don't fuss over capitalization and punctuation when grading; use Chinese analogies in explanations.",
    aiClassifying: "Classifying…",
    aiClassifySave: "Let AI classify and save",
    finetuneByModule: "Fine-tune by module",
    preferenceScope: {
      global: "Everywhere",
      conversation: "Conversation",
      tutor: "Correction",
      learning: "Lessons",
      reading: "Reading, translation, and bilingual view",
    },
    section: {
      learningGoals: "Learning goals",
      practicePreferences: "Practice preferences",
      workingOn: "Working on",
      comfortableWith: "Comfortable with",
      avoids: "Avoids / rarely attempts",
      recentlyIntroduced: "Recently introduced",
      expressionGaps: "Expression gaps",
    },
    badgeUser: "Your learning settings · AI never edits",
    badgeAi: "AI auto-maintains",
    prefGlobalPlaceholder:
      "Applies to all modules, e.g. use Australian English; keep it concise by default",
    prefConversationPlaceholder:
      "Affects regular chat only, e.g. ask more open-ended questions; keep replies concise",
    prefTutorPlaceholder:
      "Affects grading only, e.g. I often dictate, ignore pure capitalization and punctuation issues",
    prefLearningPlaceholder:
      "Affects lessons only, e.g. diagnose before practicing; practice one point at a time",
    prefReadingPlaceholder:
      "Affects reading assistance only, e.g. make translations more colloquial; give more context when explaining idioms",
    maintenanceTitle: "Maintenance",
    maintenanceDesc: "Manual refresh, undo, and raw Markdown editing.",
    saveMarkdown: "Save Markdown",
    alreadySaved: "Saved",
    refreshingBtn: "Refreshing…",
    aiRefresh: "Refresh profile with AI",
    undoRefresh: "Undo AI refresh",
    backToStructured: "Back to structured editing",
    editRawMarkdown: "Edit raw Markdown",
    editSectionLabel: "Edit {name}",
    userSectionPlaceholder:
      "Add a language-learning goal or practice preference. Do not add personal-life facts.",
    perLineHint: "One item per line",
    clickToAdd: "Click to add…",
    emptySection: "Empty",
    rawAriaLabel: "Raw Markdown",
    savedStatus: "✓ Saved.",
    aiClassifyingStatus:
      "AI is determining which module this preference belongs to…",
    classifiedStatus: "✓ Classified and saved to profile.",
    classifyFailed: "Classification failed: {error}",
    refreshingStatus:
      "AI is refreshing profile based on mastery data + recent conversations…",
    refreshedStatus: "✓ Profile updated (passed sanity check).",
    refreshNotUpdated: "Not updated: {reason}",
    refreshFailed: "Refresh failed: {error}",
    refreshDiffTitle: "AI refresh changes",
    refreshDiffBefore: "Before",
    refreshDiffAfter: "After",
    refreshDiffDismiss: "Looks good",
    noUndoVersion: "No version to restore.",
    undoneStatus: "✓ Restored to the version before AI refresh.",
  },
  agentLibrary: {
    title: "Capabilities",
    description:
      "All capabilities organized by entry point — each group shows where it triggers and when it appears. You can fine-tune (append supplemental instructions), enable/disable, or delete unused capabilities. Deleting built-in capabilities permanently hides them; deleting custom agents truly removes them; neither affects your learning data.",
    createCustom: "Create custom agent",
    editCustom: "Edit custom agent",
    newAgent: "New agent",
    toPreferences:
      "Just want to adjust how the AI talks? Go to Conversation settings →",
    basicInfo: "Basic info",
    namePlaceholder: "Name, e.g. Interview expression observer",
    descPlaceholder: "One-sentence description of what it does",
    type: "Type",
    observerTitle: "Observer Agent",
    observerDesc:
      "Observes your input in the background each turn, leaving a note in the coach panel.",
    actionTitle: "Conversation Derive Agent",
    actionDesc: "Generates a new conversation after you tap the button.",
    readableData: "Readable data",
    howToChooseScopes: "How to choose data scopes?",
    writebackPolicy: "Write-back policy",
    writebackNone: "Show only, no write suggestions",
    writebackPropose:
      "May propose learning data changes (requires confirmation)",
    observerPromptPlaceholder:
      "Describe what to observe each turn, how to give feedback, and when to suggest a learning-data change for confirmation.",
    actionPromptPlaceholder:
      "Describe how to generate a new conversation context based on the current conversation.",
    replyTransformerTitle: "Transformer Agent",
    replyTransformerDesc:
      "Adds a button to each AI reply or to your own message; runs on that turn when clicked (or automatically).",
    replyTransformerPromptPlaceholder:
      "Describe how to transform the turn — e.g. simplify the reply, point out more natural phrasings in your message, or extract key vocabulary.",
    stageLabel: "When it runs (stage)",
    stageAiReply: "On each AI reply",
    stageUserMessage: "On each message you send",
    stageAiReplyHint:
      "The button appears under the AI's reply and runs on that reply.",
    stageUserMessageHint:
      "The button appears under your own message and runs on what you wrote.",
    iconLabel: "Button icon",
    autoRunLabel: "Run automatically on each new turn",
    autoRunHint: "Otherwise it runs only when you click the button.",
    outputModeLabel: "Output",
    outputModePanel: "Panel below",
    outputModeReplace: "Replace the reply in place",
    outputModeCoach: "Note in the Coach panel",
    outputModeMemory: "Suggest a learning-data change",
    outputPreviewReplyTransformer:
      "Output → depends on the mode you pick above (panel / replace / Coach note / memory proposal).",
    customImpactObserver:
      "Impact: runs in the background during practice. If write-back is enabled, it can only create review proposals that you confirm later.",
    customImpactAction:
      "Impact: adds a manual action button that starts a derived conversation from the current context.",
    customImpactReplyTransformer:
      "Impact: adds a turn-level button, or runs automatically if enabled. Test with a low-risk conversation before using it broadly.",
    createAndEnable: "Create and enable",
    saveChanges: "Save changes",
    custom: "Custom",
    disabled: "Disabled",
    alwaysOn: "Always on",
    inputOutput: "Input → output",
    timing: "Timing",
    reads: "Reads",
    writes: "Writes",
    tuneTitle: "Fine-tune",
    exportTitle: "Export package",
    deleteTitle: "Delete",
    advancedBadge: "Advanced",
    tuneAdvancedHint:
      "Advanced: append extra instructions to this one capability. For global talk-style tweaks, Conversation settings is simpler.",
    officialBase: "Official base settings (read-only)",
    supplemental:
      "Supplemental instructions (appended after official settings, does not replace base prompt)",
    supplementalPlaceholder:
      "e.g. Keep explanations shorter; use examples from my industry.",
    supplementalPreview: "This exact text will be appended",
    tutorWarning:
      'Note: instructions that conflict with the grading system may reduce grading quality. You can "Restore defaults" at any time.',
    restoreDefaults: "Restore defaults",
    supplementalSaved: "Supplemental instructions saved.",
    supplementalCleared:
      "Supplemental instructions cleared, restored to official defaults.",
    restoredDefaults: "Restored to official defaults.",
    customUpdated: "Custom agent updated.",
    customCreated: "Custom agent created and enabled.",
    exportedTo: 'Exported to the package text box under "Advanced" below.',
    deleteCustomTitle: 'Delete custom agent "{name}"?',
    deleteCustomDesc:
      "Permanently deleted from the database, cannot be recovered. Existing conversations are unaffected.",
    deleteBuiltinTitle: 'Delete capability "{name}"?',
    deleteBuiltinDesc:
      "Permanently hides this built-in capability, cannot be recovered — clear app data to restore it.",
    deleted: 'Deleted "{name}".',
    agentNotFound: "This custom agent was not found.",
    advanced: "Advanced · Share package import/export",
    packagePlaceholder:
      "Paste converloop.package JSON; old lang-agent.package and lang-agent.agent-package files are also compatible. Exported packages appear here.",
    importPackage: "Import package",
    importConfirmTitle: 'Import "{name}"?',
    importConfirmDesc:
      "{summary}. Runtime skills are imported disabled by default; lessons are available after import.",
    importEnabled: "Enabled after import",
    importDisabled: "Imported disabled by default",
    importedPackage:
      "Package imported: {skills} skill(s), {lessons} lesson(s).",
    importedPackageSkipped:
      "{n} identical item(s) were already installed and were skipped.",
    outputPreviewObserver:
      "Output → a note in the coach panel (memory_proposals require your confirmation before writing)",
    outputPreviewAction:
      "Output → a new conversation context, automatically starts a new conversation",
    entryMeta: {
      auto_turn: {
        label: "Every turn (auto)",
        intro:
          "These capabilities run automatically in the background every time you speak; results appear in the coach panel.",
      },
      selection: {
        label: "On text selection",
        intro:
          "Learning actions that float up when you select a word or sentence in a message.",
      },
      reply_action: {
        label: "Reply action buttons",
        intro: "Buttons below each AI reply — one tap to use.",
      },
      message_action: {
        label: "On your message",
        intro:
          "Buttons below each message you send — they run on what you just wrote.",
      },
      derive: {
        label: "Derive new conversation",
        intro:
          "After clicking, generates a brand-new conversation based on the current session, without affecting the original.",
      },
      lesson: {
        label: "Lessons",
        intro: "The teacher that runs your lesson-style sessions.",
      },
    },
    entryIo: {
      auto_turn: "Your sentence → corrections / notes in the coach panel",
      selection: "Selected text + context → native-language analysis",
      reply_action: "Current reply → explanation / bilingual reading",
      message_action: "Your message → a transformed view / note / proposal",
      derive: "Current session → a brand-new conversation",
      lesson: "Your message → teacher-style lesson reply",
    },
    // Localized name + description for the built-in capabilities (registered in English in runtime/builtins.ts).
    builtinCards: {
      conversation: {
        title: "Conversation Partner",
        desc: "Replies naturally in the target language, continuing the conversation — correction is the tutor's job.",
      },
      lessonTeacher: {
        title: "Focused Lesson Teacher",
        desc: "Runs a teacher-style focused lesson using the course prompt and bounded learning data.",
      },
      tutor: {
        title: "Correction Tutor",
        desc: "Corrects in parallel per sentence — errors, natural alternatives, expression gaps — signals fed to code bookkeeping.",
      },
      drillObserver: {
        title: "Drill observer",
        desc: "Runs a drill template's own observer instructions after each answer in that drill — extra notes in the coach panel.",
      },
      explain: {
        title: "Reply Explanation",
        desc: "Explains on demand in your native language the structures, idioms, and usage that might trip you up.",
      },
      bilingual: {
        title: "Bilingual Reading",
        desc: "Rearranges a reply into interleaved target-language / native-language sentences for easier reading.",
      },
      translate: {
        title: "Word/Phrase Lookup",
        desc: "Explains selected words, phrases, or sentences in context.",
      },
    },
  },
  about: {
    eyebrow: "Local-first AI language tutor · macOS & Windows",
    mantra: "Converse. Correct. Remember. Repeat.",
    tagline:
      "Converloop is built for learners who want practice to compound: real conversation first, precise correction beside it, and a local learning memory that returns in future practice.",
    identityTitle: "What it is",
    identities: {
      chat: {
        title: "A chat app built for language learning",
        body: "Corrections, bilingual reading, explanation, selected-text analysis, and input help all live inside the conversation instead of pulling you into a separate lesson.",
      },
      learning: {
        title: "A learning app built around memory",
        body: "Every slip, win, and expression gap becomes a local signal that can shape later conversations, lessons, listening, and drills.",
      },
    },
    loopTitle: "What happens in one turn",
    loop: {
      input: {
        label: "You write or speak",
        body: "Type a sentence, speak it through STT, or ask for help when you are stuck.",
      },
      conversation: {
        label: "Conversation continues",
        body: "The conversation agent answers naturally first so the exchange keeps moving.",
      },
      tutor: {
        label: "Tutor explains",
        body: "The correction streams onto your exact span as it is generated: the fix, a natural rewrite, and an explanation in context.",
      },
      memory: {
        label: "Memory updates",
        body: "In the background each signal is tied to a stable knowledge point, and code records the evidence locally and brings due items back later.",
      },
    },
    principlesTitle: "Why it is built this way",
    principles: {
      local: {
        title: "Local-first by default",
        body: "Your profile, conversations, and learning data stay on this device. There is no cloud account or sync layer; you bring the model access you trust.",
      },
      conversation: {
        title: "Conversation stays primary",
        body: "The app answers your meaning before it teaches. Feedback supports the exchange instead of turning every turn into a test.",
      },
      accounting: {
        title: "The model observes, code keeps score",
        body: "AI proposes observations, but counts, mastery, and review timing are computed by code so progress remains inspectable.",
      },
      editable: {
        title: "Your learning record is open",
        body: "The learner profile is plain Markdown and progress lives in local SQLite, so the record is readable, editable, and portable.",
      },
    },
    featuresTitle: "What's inside",
    features: {
      chat: {
        title: "Conversation tools",
        body: "Topics, role-play, scenes, branching, slash help, bilingual replies, and on-demand explanations.",
      },
      memory: {
        title: "Correction and memory",
        body: "Inline correction, natural rewrites, expression gaps, evidence timelines, and due review selection.",
      },
      practice: {
        title: "Practice modes",
        body: "Focused lessons, scenario drills, weak-item quickfire, listening from past lines, and adaptive dictation.",
      },
      customize: {
        title: "Custom capabilities",
        body: "Observers, actions, reply transformers, custom drills, package import/export, and auditable agent jobs.",
      },
    },
    meta: "Built with Tauri and local SQLite. Free and open source under AGPL-3.0; model requests go only to the provider you configure.",
    websiteLink: "Website",
    githubLink: "GitHub",
    designLink: "Design notes",
    update: {
      check: "Check for updates",
      checking: "Checking...",
      upToDate: "You're on the latest version",
      available: "Version {version} is available",
      download: "Go to download",
      error: "Couldn't check for updates",
    },
  },
  design: {
    title: "Design notes",
    description:
      "This page explains agent responsibilities, storage boundaries, and customization principles. It helps you decide whether to edit a prompt, create a lesson, add an Observer, or directly edit learning data.",
    hotPathTitle: "Core mental model",
    hotPathIntro:
      "Each conversation turn is split into three jobs: natural reply, structured observation, and deterministic accounting. Fast parts stay on the hot path; heavy parts go to the background or are triggered on demand.",
    hotPath: {
      conversation: {
        title: "Conversation Agent",
        body: "Streams a reply immediately every turn. Reads the learner's MD profile and context; handles natural conversation without doing correction accounting.",
      },
      tutor: {
        title: "Tutor Agent",
        body: "Runs in parallel with conversation. Reads SQLite weak items; outputs structured corrections, mastery signals, and expression gaps.",
      },
      accounting: {
        title: "Code accounting",
        body: "The LLM only gives discrete observations; counts, confidence, and state changes are deterministically derived from signals by code and written to the database.",
      },
    },
    agentMatrixTitle: "Agent responsibilities",
    agentMatrixIntro:
      "When designing your own capabilities, first identify which entry point and timing it belongs to. Don't cram grading, conversation, accounting, and lesson planning into one prompt.",
    colAgent: "Agent",
    colTiming: "Timing",
    colReads: "Reads",
    colOutput: "Output",
    colWrites: "Writes",
    agentRow: {
      conversation: {
        timing: "Hot path every turn",
        reads: "MD profile + conversation history + review candidates",
        output: "Natural reply in target language",
      },
      tutor: {
        timing: "Hot path every turn",
        reads: "SQLite weak table + user input",
        output: "TutorAnalysis JSON",
      },
      maintainer: {
        timing: "Background, occasionally",
        reads: "Existing MD + SQLite aggregates + recent conversations",
        output: "Updated learner-profile.md",
        writes: "MD profile",
      },
      task: {
        timing: "When user creates a learning project or lesson",
        reads: "User goal + selected learning data scope",
        output: "Project plan / lesson reply",
      },
      explain: {
        timing: "When user taps the button",
        reads: "Clicked message + context + MD profile slice",
        output: "Explanation / bilingual reading",
        writes: "Turn on-demand results",
      },
    },
    storageTitle: "Storage design",
    storageIntro:
      "Intentionally split into structured facts and readable narrative. Users can understand and edit the data, but counts and state are kept consistent by code.",
    storage: {
      sqlite: {
        title: "SQLite is ground truth",
        body: "Stores mastery_item, mastery_event, conversation, turn, learning_agent, agent_job, and other structured records — queryable, sortable, recomputable.",
      },
      md: {
        title: "MD profile is the narrative layer",
        body: "Stores language-learning goals, practice preferences, current focus, strengths, avoided language moves, recent items, and expression gaps. It never stores a personal-life profile.",
      },
      layers: {
        title: "Neither layer replaces the other",
        body: "Using only MD loses reliable counts; using only SQLite loses qualitative context. So conversation reads MD, tutor reads SQLite, and the maintainer agent writes aggregates back to MD.",
      },
    },
    dataScopesTitle: "Readable data scopes",
    dataScopesIntro:
      'The "readable data" selected when creating a custom agent determines which learning context it can see. Narrower scopes are more stable; broader scopes suit comprehensive summaries.',
    dataScopesNote:
      "In addition, custom agents always see the current input and necessary recent context; these scopes are additional learning data injected.",
    scopeSource: "Source",
    scopeUse: "Use for",
    scopeCaution: "Note",
    scopeDetail: {
      profile: {
        source: "The learner's MD profile written by the maintainer agent.",
        use: "Best for letting capabilities know your practice preferences, language goals, and recent learning direction.",
        caution:
          "It's the narrative layer — not suitable for accurate counts or sorting.",
      },
      comfortable: {
        source: "Stable scaffold selected by code from SQLite mastered items.",
        use: "Best for letting a teacher reuse expressions you already know, connecting new content to existing capability.",
        caution:
          "Don't treat this as all learned content — only a small number of high-value candidates are included.",
      },
      weak_all: {
        source:
          "Vocab, grammar, collocations, error patterns, and expression gaps still unmastered in SQLite.",
        use: "Best for general observer agents, comprehensive review lessons, and capabilities that need targeted remediation.",
        caution:
          "The broadest scope — if a task only cares about grammar or expression gaps, prefer a narrower scope.",
      },
      weak_grammar: {
        source:
          "Recently missed or still-weak grammar and error patterns in SQLite.",
        use: "Best for grammar-focused lessons, error pattern summaries, and pre-interview language check-ups.",
        caution:
          "Does not include regular vocab or expression gaps — don't use it for full learning reports.",
      },
      expression_gaps: {
        source:
          '"Want to say but can\'t" identified by the Tutor from native/mixed input.',
        use: "Best for scenario expression training, reusable sentence pattern lessons, and real-intent rewriting.",
        caution:
          "This is intent-layer data — don't treat every gap as an expression the user has already learned.",
      },
      today_turns: {
        source:
          "Conversation, replies, and correction summaries from the last 24 hours or today.",
        use: "Best for end-of-day review, post-lesson summaries, and generating questions from just-practiced content.",
        caution: "Skews recent — doesn't represent long-term weak rankings.",
      },
      due_review: {
        source:
          "Review candidates selected by code based on weakness and time since last seen.",
        use: "Best for review lessons, warm-up exercises, and naturally inserting old knowledge into conversations.",
        caution:
          "This is a candidate list — agents should use it naturally, not recite it mechanically.",
      },
      proficiency: {
        source:
          "Difficulty calibration inferred by code from recent performance.",
        use: "Best for controlling question difficulty, speaking pace, explanation depth, and target-language ratio.",
        caution:
          "This is a coarse-grained reading — cannot substitute for specific mastery items.",
      },
    },
    customizationTitle: "What you can customize",
    customizationIntro:
      "When customizing capabilities, prefer the smallest entry point: append supplemental instructions before creating a new agent; create a lesson before editing the hot-path Tutor.",
    customization: {
      tune: {
        title: "Fine-tune built-in capabilities",
        body: "In the capabilities library, append supplemental instructions to built-in capabilities — e.g. make explanations shorter, or examples closer to your industry. Supplements don't replace the official base prompt.",
      },
      observer: {
        title: "Create a custom Observer",
        body: "Let it observe each turn from the sidelines and put results in the coach panel. Any learning-data change is shown for your confirmation before deterministic code applies it.",
      },
      lesson: {
        title: "Design a lesson",
        body: "A lesson is a teacher-style session, suitable for goals like interviews, business emails, or travel scenarios. It can read a specified learning data scope, but native-language questions in lessons won't be mistakenly counted by the regular Tutor.",
      },
    },
    checklistTitle: "Design checklist",
    checklistRules: {
      r0: "First clarify the entry point: every turn automatically, text selection, reply button, derive new conversation, or lesson.",
      r1: "Then define the read scope: profile, weak items, expression gaps, today's conversation, review candidates, or mastered items.",
      r2: "Output must be verifiable: coach panel annotation, structured proposal, lesson reply, or new conversation context.",
      r3: "Don't let agents directly change counts, keys, providers, or key settings; those are handled only by code and user-confirmed actions.",
      r4: "Reuse stable mastery_keys for the same class of learning problem, otherwise review and statistics get fragmented.",
    },
  },
};

export type Messages = typeof en;
