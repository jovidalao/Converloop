// Schema history, ported verbatim from the previous Rust native build.
//
// WARNING: versions 1-61 have shipped to user databases. Never renumber, reorder
// or edit an applied migration — always append a new version. The statements
// below are byte-for-byte the SQL those users already ran; the only thing that
// changed is which process executes them.

export interface Migration {
  version: number;
  description: string;
  sql: string;
}

// Counts/state belong to code, not LLMs.
const CREATE_MASTERY_ITEM = `CREATE TABLE IF NOT EXISTS mastery_item (
    id           TEXT PRIMARY KEY NOT NULL,
    type         TEXT NOT NULL,
    key          TEXT NOT NULL UNIQUE,
    label        TEXT NOT NULL,
    status       TEXT NOT NULL,
    seen_count   INTEGER NOT NULL DEFAULT 0,
    error_count  INTEGER NOT NULL DEFAULT 0,
    last_seen_at INTEGER NOT NULL,
    example      TEXT,
    notes        TEXT
);`;

// A learner's explicit scheduling choice is separate from evidence-derived
// status and counters.
const ADD_MASTERY_STATUS_OVERRIDE =
  "ALTER TABLE mastery_item ADD COLUMN status_override TEXT;";
const ADD_MASTERY_STATUS_OVERRIDE_AT =
  "ALTER TABLE mastery_item ADD COLUMN status_override_at INTEGER;";
const ADD_MASTERY_STATUS_OVERRIDE_REASON =
  "ALTER TABLE mastery_item ADD COLUMN status_override_reason TEXT;";

// Per-turn persistence: input, reply, and tutor analysis JSON.
const CREATE_TURN = `CREATE TABLE IF NOT EXISTS turn (
    id            TEXT PRIMARY KEY NOT NULL,
    created_at    INTEGER NOT NULL,
    user_input    TEXT NOT NULL,
    reply         TEXT NOT NULL,
    analysis_json TEXT
);`;

// Conversations for the sidebar. Conversation/tutor history is isolated by
// conversation_id while mastery/maintenance remain global.
const CREATE_CONVERSATION = `CREATE TABLE IF NOT EXISTS conversation (
    id         TEXT PRIMARY KEY NOT NULL,
    title      TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
);`;

const ADD_TURN_CONVERSATION_ID =
  "ALTER TABLE turn ADD COLUMN conversation_id TEXT;";

// Comprehension signals: how often the user clicks Explain / Bilingual Reading.
// SQLite can only add one column per ALTER, so this is split.
const ADD_TURN_EXPLAIN_COUNT =
  "ALTER TABLE turn ADD COLUMN explain_count INTEGER NOT NULL DEFAULT 0;";

const ADD_TURN_BILINGUAL_COUNT =
  "ALTER TABLE turn ADD COLUMN bilingual_count INTEGER NOT NULL DEFAULT 0;";

// Event log for each tutor observation signal.
const CREATE_MASTERY_EVENT = `CREATE TABLE IF NOT EXISTS mastery_event (
    id           TEXT PRIMARY KEY NOT NULL,
    created_at   INTEGER NOT NULL,
    turn_id      TEXT,
    key          TEXT NOT NULL,
    label        TEXT NOT NULL,
    type         TEXT NOT NULL,
    kind         TEXT NOT NULL,
    source       TEXT NOT NULL,
    evidence     TEXT,
    note         TEXT,
    payload_json TEXT
);`;

const CREATE_MASTERY_EVENT_KEY_INDEX =
  "CREATE INDEX IF NOT EXISTS mastery_event_key_created_idx ON mastery_event (key, created_at);";

const CREATE_MASTERY_EVENT_TURN_INDEX =
  "CREATE INDEX IF NOT EXISTS mastery_event_turn_idx ON mastery_event (turn_id);";

// Target-language namespace for the learning ledger: replaces the global
// UNIQUE(key) constraint with UNIQUE(target_language, key). Existing rows get an
// empty sentinel that TypeScript claims once for the live target language.
const NAMESPACE_MASTERY_BY_TARGET_LANGUAGE = `
ALTER TABLE mastery_item RENAME TO mastery_item_v59;
ALTER TABLE mastery_event RENAME TO mastery_event_v59;

CREATE TABLE mastery_item (
    id                     TEXT PRIMARY KEY NOT NULL,
    target_language        TEXT NOT NULL DEFAULT '',
    type                   TEXT NOT NULL,
    key                    TEXT NOT NULL,
    label                  TEXT NOT NULL,
    status                 TEXT NOT NULL,
    status_override        TEXT,
    status_override_at     INTEGER,
    status_override_reason TEXT,
    seen_count             INTEGER NOT NULL DEFAULT 0,
    error_count            INTEGER NOT NULL DEFAULT 0,
    last_seen_at           INTEGER NOT NULL,
    last_retrieved_at      INTEGER,
    example                TEXT,
    notes                  TEXT
);

CREATE TABLE mastery_event (
    id              TEXT PRIMARY KEY NOT NULL,
    created_at      INTEGER NOT NULL,
    turn_id         TEXT,
    target_language TEXT NOT NULL DEFAULT '',
    key             TEXT NOT NULL,
    label           TEXT NOT NULL,
    type            TEXT NOT NULL,
    kind            TEXT NOT NULL,
    source          TEXT NOT NULL,
    evidence        TEXT,
    note            TEXT,
    payload_json    TEXT
);

INSERT INTO mastery_item (
    id, target_language, type, key, label, status,
    status_override, status_override_at, status_override_reason,
    seen_count, error_count, last_seen_at, last_retrieved_at, example, notes
)
SELECT
    id, '', type, key, label, status,
    status_override, status_override_at, status_override_reason,
    seen_count, error_count, last_seen_at, last_retrieved_at, example, notes
FROM mastery_item_v59;

INSERT INTO mastery_event (
    id, created_at, turn_id, target_language, key, label, type, kind,
    source, evidence, note, payload_json
)
SELECT
    id, created_at, turn_id, '',
    key, label, type, kind, source, evidence, note, payload_json
FROM mastery_event_v59;

DROP TABLE mastery_item_v59;
DROP TABLE mastery_event_v59;

CREATE UNIQUE INDEX mastery_item_language_key_idx
    ON mastery_item (target_language, key);
CREATE INDEX mastery_event_language_key_created_idx
    ON mastery_event (target_language, key, created_at);
CREATE INDEX mastery_event_turn_idx ON mastery_event (turn_id);
`;

// Stable language ownership for conversation production history.
const ADD_CONVERSATION_TARGET_LANGUAGE =
  "ALTER TABLE conversation ADD COLUMN target_language TEXT NOT NULL DEFAULT '';";

// Internal app continuity markers. Not user preferences, but they migrate with backups.
const CREATE_APP_STATE = `CREATE TABLE IF NOT EXISTS app_state (
    key        TEXT PRIMARY KEY NOT NULL,
    value      TEXT NOT NULL,
    updated_at INTEGER NOT NULL
);`;

// Customized learning agents. Built-ins live in the DB too so users can tune them.
const CREATE_LEARNING_AGENT = `CREATE TABLE IF NOT EXISTS learning_agent (
    id              TEXT PRIMARY KEY NOT NULL,
    name            TEXT NOT NULL,
    description     TEXT NOT NULL,
    prompt          TEXT NOT NULL,
    data_scope_json TEXT NOT NULL,
    built_in        INTEGER NOT NULL DEFAULT 0,
    created_at      INTEGER NOT NULL,
    updated_at      INTEGER NOT NULL
);`;

const ADD_CONVERSATION_KIND =
  "ALTER TABLE conversation ADD COLUMN kind TEXT NOT NULL DEFAULT 'practice';";

const ADD_CONVERSATION_LEARNING_AGENT_ID =
  "ALTER TABLE conversation ADD COLUMN learning_agent_id TEXT;";

// Rolling summary (automatic compression). Code maintains the fields; the LLM
// only writes summary text.
const ADD_CONVERSATION_SUMMARY =
  "ALTER TABLE conversation ADD COLUMN summary TEXT;";

const ADD_CONVERSATION_SUMMARY_THROUGH_ID =
  "ALTER TABLE conversation ADD COLUMN summary_through_id TEXT;";

const ADD_LEARNING_AGENT_VERSION =
  "ALTER TABLE learning_agent ADD COLUMN version INTEGER NOT NULL DEFAULT 1;";

const ADD_LEARNING_AGENT_ALLOWED_TOOLS_JSON =
  "ALTER TABLE learning_agent ADD COLUMN allowed_tools_json TEXT NOT NULL DEFAULT '[]';";

const ADD_LEARNING_AGENT_WRITEBACK_POLICY =
  "ALTER TABLE learning_agent ADD COLUMN writeback_policy TEXT NOT NULL DEFAULT 'none';";

const ADD_LEARNING_AGENT_OUTPUT_SCHEMA_JSON =
  "ALTER TABLE learning_agent ADD COLUMN output_schema_json TEXT;";

const ADD_LEARNING_AGENT_KIND =
  "ALTER TABLE learning_agent ADD COLUMN kind TEXT NOT NULL DEFAULT 'lesson';";

const ADD_LEARNING_AGENT_HOOK =
  "ALTER TABLE learning_agent ADD COLUMN hook TEXT;";

const ADD_LEARNING_AGENT_ENABLED =
  "ALTER TABLE learning_agent ADD COLUMN enabled INTEGER NOT NULL DEFAULT 1;";

const ADD_LEARNING_AGENT_PACKAGE_META_JSON =
  "ALTER TABLE learning_agent ADD COLUMN package_meta_json TEXT;";

// Prompt-macro turns: display_text is UI-only; normal turns keep it NULL.
const ADD_TURN_DISPLAY_TEXT = "ALTER TABLE turn ADD COLUMN display_text TEXT;";

// Turn provenance separates visible learner/app text from one-turn-only
// instructions, and invalidates summaries that may embed a hidden instruction.
const ADD_TURN_PROVENANCE = `
ALTER TABLE turn ADD COLUMN origin TEXT NOT NULL DEFAULT 'user_authored';
ALTER TABLE turn ADD COLUMN internal_instruction TEXT;

UPDATE turn
SET internal_instruction = user_input,
    user_input = display_text,
    origin = 'prompt_command'
WHERE display_text IS NOT NULL
  AND TRIM(display_text) <> '';

-- A pre-v59 rolling summary may already contain the formerly exposed expanded
-- command. Invalidate only affected conversations; the normal summarizer will
-- rebuild them from normalized visible history.
UPDATE conversation
SET summary = NULL,
    summary_through_id = NULL
WHERE EXISTS (
  SELECT 1
  FROM turn t
  WHERE t.conversation_id = conversation.id
    AND t.display_text IS NOT NULL
    AND TRIM(t.display_text) <> ''
);

UPDATE turn
SET origin = 'training_kickoff'
WHERE origin = 'user_authored'
  AND TRIM(user_input) = ''
  AND EXISTS (
    SELECT 1
    FROM conversation c
    WHERE c.id = turn.conversation_id
      AND (
        c.kind = 'learning_agent'
        OR c.agent_modifiers_json LIKE '%"drill"%'
        OR c.agent_modifiers_json LIKE '%"masteryLesson"%'
      )
  );

UPDATE turn
SET origin = 'system_action'
WHERE origin = 'user_authored'
  AND TRIM(user_input) = '';
`;

// History copied into an edit-created branch stays visible context, but is
// marked so statistics and profile maintenance do not count it twice.
const ADD_TURN_COPIED_FROM =
  "ALTER TABLE turn ADD COLUMN copied_from_turn_id TEXT;";

// Conversation context loading filters by conversation_id and sorts by time.
const CREATE_TURN_CONVERSATION_INDEX =
  "CREATE INDEX IF NOT EXISTS turn_conversation_created_idx ON turn (conversation_id, created_at);";

// Sidebar pinning: pinned conversations stay first. 0 = unpinned.
const ADD_CONVERSATION_PINNED =
  "ALTER TABLE conversation ADD COLUMN pinned INTEGER NOT NULL DEFAULT 0;";

// Learning project <-> lesson relation; progress is derived from both lists.
const ADD_LEARNING_PROJECT_LESSON_IDS =
  "ALTER TABLE learning_project ADD COLUMN lesson_agent_ids_json TEXT NOT NULL DEFAULT '[]';";
const ADD_LEARNING_PROJECT_COMPLETED_LESSON_IDS =
  "ALTER TABLE learning_project ADD COLUMN completed_lesson_ids_json TEXT NOT NULL DEFAULT '[]';";

// Clean up the legacy dictation aggregate item, which could only accumulate errors.
const DELETE_LEGACY_DICTATION_MASTERY =
  "DELETE FROM mastery_item WHERE key LIKE 'dictation:%';";

// Drill rows live in learning_agent with kind="drill"; source_md is the truth.
const ADD_LEARNING_AGENT_SOURCE_MD =
  "ALTER TABLE learning_agent ADD COLUMN source_md TEXT;";

// kind="reply_transformer" rows: icon, auto-run, and output destination.
const ADD_LEARNING_AGENT_ICON =
  "ALTER TABLE learning_agent ADD COLUMN icon TEXT;";
const ADD_LEARNING_AGENT_AUTO_RUN =
  "ALTER TABLE learning_agent ADD COLUMN auto_run INTEGER NOT NULL DEFAULT 0;";
const ADD_LEARNING_AGENT_OUTPUT_MODE =
  "ALTER TABLE learning_agent ADD COLUMN output_mode TEXT;";

// Intervention stage (ai_reply button vs user_message button). NULL means ai_reply.
const ADD_LEARNING_AGENT_TRANSFORMER_STAGE =
  "ALTER TABLE learning_agent ADD COLUMN transformer_stage TEXT;";

// Remove the retired pronunciation-scoring capability and read-aloud drill data.
// Migration 45 has shipped: keep this SQL stable and add cleanup as a new version.
const DELETE_PRONUNCIATION_SCORING_DATA = `DELETE FROM turn_annotation WHERE agent_id = 'builtin:pronunciation';
DELETE FROM agent_job WHERE input_json = '{"agentId":"builtin:pronunciation"}';
DELETE FROM mastery_event WHERE key LIKE 'shadowing:%';
DELETE FROM mastery_item WHERE key LIKE 'shadowing:%';
DELETE FROM learning_agent WHERE id = 'builtin:drill:shadowing';
UPDATE conversation
SET agent_modifiers_json = NULL
WHERE agent_modifiers_json LIKE '%"shadowing"%'
   OR agent_modifiers_json LIKE '%"say-visible"%';`;

const DELETE_RETIRED_READ_ALOUD_DRILLS =
  "DELETE FROM learning_agent WHERE kind = 'drill' AND source_md LIKE '%say-visible%';";

const CREATE_AGENT_JOB = `CREATE TABLE IF NOT EXISTS agent_job (
    id          TEXT PRIMARY KEY NOT NULL,
    kind        TEXT NOT NULL,
    status      TEXT NOT NULL,
    input_json  TEXT,
    output_json TEXT,
    error       TEXT,
    source      TEXT NOT NULL,
    created_at  INTEGER NOT NULL,
    updated_at  INTEGER NOT NULL,
    started_at  INTEGER,
    finished_at INTEGER
);`;

const ADD_AGENT_JOB_TURN_ID = "ALTER TABLE agent_job ADD COLUMN turn_id TEXT;";

const ADD_CONVERSATION_PARENT_ID =
  "ALTER TABLE conversation ADD COLUMN parent_conversation_id TEXT;";
const ADD_CONVERSATION_BRANCH_SOURCE_TURN_ID =
  "ALTER TABLE conversation ADD COLUMN branch_source_turn_id TEXT;";
const ADD_CONVERSATION_BRANCH_KIND =
  "ALTER TABLE conversation ADD COLUMN branch_kind TEXT;";
const ADD_CONVERSATION_AGENT_MODIFIERS_JSON =
  "ALTER TABLE conversation ADD COLUMN agent_modifiers_json TEXT;";

const CREATE_LEARNING_PROJECT = `CREATE TABLE IF NOT EXISTS learning_project (
    id             TEXT PRIMARY KEY NOT NULL,
    title          TEXT NOT NULL,
    goal           TEXT NOT NULL,
    status         TEXT NOT NULL DEFAULT 'active',
    plan_md        TEXT NOT NULL DEFAULT '',
    notes_md       TEXT NOT NULL DEFAULT '',
    source_prompt  TEXT,
    task_plan_json TEXT,
    created_at     INTEGER NOT NULL,
    updated_at     INTEGER NOT NULL
);`;

const CREATE_TURN_ANNOTATION = `CREATE TABLE IF NOT EXISTS turn_annotation (
    id           TEXT PRIMARY KEY NOT NULL,
    turn_id      TEXT NOT NULL,
    agent_id     TEXT NOT NULL,
    title        TEXT NOT NULL,
    body_md      TEXT NOT NULL,
    payload_json TEXT,
    created_at   INTEGER NOT NULL
);`;

const CREATE_MEMORY_PROPOSAL = `CREATE TABLE IF NOT EXISTS memory_proposal (
    id              TEXT PRIMARY KEY NOT NULL,
    created_at      INTEGER NOT NULL,
    updated_at      INTEGER NOT NULL,
    status          TEXT NOT NULL,
    agent_id        TEXT NOT NULL,
    turn_id         TEXT,
    summary         TEXT NOT NULL,
    operations_json TEXT NOT NULL,
    result_json     TEXT
);`;

const CREATE_CAN_DO_GOAL = `CREATE TABLE IF NOT EXISTS can_do_goal (
    id              TEXT PRIMARY KEY NOT NULL,
    project_id      TEXT,
    title           TEXT NOT NULL,
    description     TEXT NOT NULL,
    baseline_task   TEXT NOT NULL,
    transfer_task   TEXT NOT NULL,
    status          TEXT NOT NULL DEFAULT 'active',
    evidence_json   TEXT NOT NULL DEFAULT '[]',
    created_at      INTEGER NOT NULL,
    updated_at      INTEGER NOT NULL
);`;

// Off-profile /btw turns: persisted and shown, but skipped when building context.
const ADD_TURN_EXCLUDE_FROM_CONTEXT =
  "ALTER TABLE turn ADD COLUMN exclude_from_context INTEGER NOT NULL DEFAULT 0;";

// Last ACTIVE-RETRIEVAL time, distinct from last_seen_at which also moves on
// passive exposure. Nullable: an exposure-only row has never been retrieved.
const ADD_MASTERY_ITEM_LAST_RETRIEVED_AT =
  "ALTER TABLE mastery_item ADD COLUMN last_retrieved_at INTEGER;";

// Backfill the retrieval anchor from the permanent evidence log.
const BACKFILL_MASTERY_ITEM_LAST_RETRIEVED_AT = `UPDATE mastery_item
SET last_retrieved_at = (
    SELECT MAX(created_at)
    FROM mastery_event
    WHERE mastery_event.key = mastery_item.key
      AND mastery_event.kind IN ('correct', 'error', 'gap')
)
WHERE last_retrieved_at IS NULL;`;

// Legacy persona-chat schema (migrations 47-51). The persona feature has since
// been removed, but these migrations shipped to user databases, so the SQL must
// stay stable.
const CREATE_PERSONA_AGENT = `CREATE TABLE IF NOT EXISTS persona_agent (
    id                TEXT PRIMARY KEY NOT NULL,
    name              TEXT NOT NULL,
    icon              TEXT NOT NULL,
    description       TEXT NOT NULL,
    prompt            TEXT NOT NULL,
    accent            TEXT NOT NULL DEFAULT '',
    register          TEXT NOT NULL DEFAULT 'casual',
    conversation_pace TEXT NOT NULL DEFAULT 'balanced',
    edge_voice        TEXT,
    mimo_voice        TEXT,
    speech_rate       INTEGER NOT NULL DEFAULT 0,
    enabled           INTEGER NOT NULL DEFAULT 1,
    built_in          INTEGER NOT NULL DEFAULT 0,
    deleted_at        INTEGER,
    created_at        INTEGER NOT NULL,
    updated_at        INTEGER NOT NULL,
    last_used_at      INTEGER
);`;

const CREATE_CONVERSATION_PARTICIPANT = `CREATE TABLE IF NOT EXISTS conversation_participant (
    conversation_id           TEXT NOT NULL,
    persona_agent_id          TEXT NOT NULL,
    position                  INTEGER NOT NULL,
    muted                     INTEGER NOT NULL DEFAULT 0,
    left_at                   INTEGER,
    snapshot_json             TEXT NOT NULL,
    memory_through_message_id TEXT,
    joined_at                 INTEGER NOT NULL,
    PRIMARY KEY (conversation_id, persona_agent_id)
);`;

const CREATE_CHAT_MESSAGE = `CREATE TABLE IF NOT EXISTS chat_message (
    id                   TEXT PRIMARY KEY NOT NULL,
    conversation_id      TEXT NOT NULL,
    turn_id              TEXT,
    sender_type          TEXT NOT NULL,
    persona_agent_id     TEXT,
    content              TEXT NOT NULL,
    display_text         TEXT,
    exclude_from_context INTEGER NOT NULL DEFAULT 0,
    created_at           INTEGER NOT NULL,
    sort_order           INTEGER NOT NULL
);`;

const CREATE_PERSONA_CHAT_INDEXES = `CREATE INDEX IF NOT EXISTS conversation_participant_persona_idx
    ON conversation_participant (persona_agent_id, conversation_id);
CREATE INDEX IF NOT EXISTS chat_message_conversation_sort_idx
    ON chat_message (conversation_id, sort_order);
CREATE INDEX IF NOT EXISTS chat_message_turn_idx
    ON chat_message (turn_id);
CREATE INDEX IF NOT EXISTS chat_message_persona_created_idx
    ON chat_message (persona_agent_id, created_at);`;

// Backfill only ordinary practice conversations; drill conversations keep their
// dedicated turn-based mechanics.
const BACKFILL_PERSONA_CHAT = `
INSERT OR IGNORE INTO conversation_participant (
    conversation_id, persona_agent_id, position, muted, left_at,
    snapshot_json, memory_through_message_id, joined_at
)
SELECT
    c.id,
    'maya',
    0,
    0,
    NULL,
    '{"id":"maya","name":"Maya","icon":"🌿","description":"Warm and natural; keeps everyday conversations flowing.","prompt":"Be a warm, attentive conversation partner who remembers ongoing threads and makes the learner feel at ease.","accent":"American English","register":"casual","conversationPace":"balanced","edgeVoice":"en-US-EmmaMultilingualNeural","mimoVoice":"Chloe","speechRate":0}',
    NULL,
    c.created_at
FROM conversation c
WHERE c.kind = 'practice'
  AND (
    c.agent_modifiers_json IS NULL
    OR (
      c.agent_modifiers_json NOT LIKE '%"drill"%'
      AND c.agent_modifiers_json NOT LIKE '%"quickfire"%'
      AND c.agent_modifiers_json NOT LIKE '%"dictation"%'
      AND c.agent_modifiers_json NOT LIKE '%"reviewDrill"%'
    )
  );

INSERT OR IGNORE INTO chat_message (
    id, conversation_id, turn_id, sender_type, persona_agent_id, content,
    display_text, exclude_from_context, created_at, sort_order
)
SELECT
    'legacy-user-' || t.id,
    t.conversation_id,
    t.id,
    'user',
    NULL,
    t.user_input,
    t.display_text,
    t.exclude_from_context,
    t.created_at,
    t.created_at * 10
FROM turn t
WHERE EXISTS (
    SELECT 1 FROM conversation_participant cp
    WHERE cp.conversation_id = t.conversation_id
      AND cp.persona_agent_id = 'maya'
);

INSERT OR IGNORE INTO chat_message (
    id, conversation_id, turn_id, sender_type, persona_agent_id, content,
    display_text, exclude_from_context, created_at, sort_order
)
SELECT
    'legacy-persona-' || t.id,
    t.conversation_id,
    t.id,
    'persona',
    'maya',
    t.reply,
    NULL,
    t.exclude_from_context,
    t.created_at,
    t.created_at * 10 + 1
FROM turn t
WHERE EXISTS (
    SELECT 1 FROM conversation_participant cp
    WHERE cp.conversation_id = t.conversation_id
      AND cp.persona_agent_id = 'maya'
);
`;

export const MIGRATIONS: Migration[] = [
  { version: 1, description: "create_mastery_item", sql: CREATE_MASTERY_ITEM },
  { version: 2, description: "create_turn", sql: CREATE_TURN },
  { version: 3, description: "create_conversation", sql: CREATE_CONVERSATION },
  {
    version: 4,
    description: "add_turn_conversation_id",
    sql: ADD_TURN_CONVERSATION_ID,
  },
  {
    version: 5,
    description: "add_turn_explain_count",
    sql: ADD_TURN_EXPLAIN_COUNT,
  },
  {
    version: 6,
    description: "add_turn_bilingual_count",
    sql: ADD_TURN_BILINGUAL_COUNT,
  },
  {
    version: 7,
    description: "create_mastery_event",
    sql: CREATE_MASTERY_EVENT,
  },
  {
    version: 8,
    description: "create_mastery_event_key_index",
    sql: CREATE_MASTERY_EVENT_KEY_INDEX,
  },
  {
    version: 9,
    description: "create_mastery_event_turn_index",
    sql: CREATE_MASTERY_EVENT_TURN_INDEX,
  },
  { version: 10, description: "create_app_state", sql: CREATE_APP_STATE },
  {
    version: 11,
    description: "create_learning_agent",
    sql: CREATE_LEARNING_AGENT,
  },
  {
    version: 12,
    description: "add_conversation_kind",
    sql: ADD_CONVERSATION_KIND,
  },
  {
    version: 13,
    description: "add_conversation_learning_agent_id",
    sql: ADD_CONVERSATION_LEARNING_AGENT_ID,
  },
  {
    version: 14,
    description: "add_conversation_summary",
    sql: ADD_CONVERSATION_SUMMARY,
  },
  {
    version: 15,
    description: "add_conversation_summary_through_id",
    sql: ADD_CONVERSATION_SUMMARY_THROUGH_ID,
  },
  {
    version: 16,
    description: "add_learning_agent_version",
    sql: ADD_LEARNING_AGENT_VERSION,
  },
  {
    version: 17,
    description: "add_learning_agent_allowed_tools_json",
    sql: ADD_LEARNING_AGENT_ALLOWED_TOOLS_JSON,
  },
  {
    version: 18,
    description: "add_learning_agent_writeback_policy",
    sql: ADD_LEARNING_AGENT_WRITEBACK_POLICY,
  },
  {
    version: 19,
    description: "add_learning_agent_output_schema_json",
    sql: ADD_LEARNING_AGENT_OUTPUT_SCHEMA_JSON,
  },
  { version: 20, description: "create_agent_job", sql: CREATE_AGENT_JOB },
  {
    version: 21,
    description: "create_learning_project",
    sql: CREATE_LEARNING_PROJECT,
  },
  {
    version: 22,
    description: "add_agent_job_turn_id",
    sql: ADD_AGENT_JOB_TURN_ID,
  },
  {
    version: 23,
    description: "add_conversation_parent_id",
    sql: ADD_CONVERSATION_PARENT_ID,
  },
  {
    version: 24,
    description: "add_conversation_branch_source_turn_id",
    sql: ADD_CONVERSATION_BRANCH_SOURCE_TURN_ID,
  },
  {
    version: 25,
    description: "add_conversation_branch_kind",
    sql: ADD_CONVERSATION_BRANCH_KIND,
  },
  {
    version: 26,
    description: "add_conversation_agent_modifiers_json",
    sql: ADD_CONVERSATION_AGENT_MODIFIERS_JSON,
  },
  {
    version: 27,
    description: "add_learning_agent_kind",
    sql: ADD_LEARNING_AGENT_KIND,
  },
  {
    version: 28,
    description: "add_learning_agent_hook",
    sql: ADD_LEARNING_AGENT_HOOK,
  },
  {
    version: 29,
    description: "add_learning_agent_enabled",
    sql: ADD_LEARNING_AGENT_ENABLED,
  },
  {
    version: 30,
    description: "create_turn_annotation",
    sql: CREATE_TURN_ANNOTATION,
  },
  {
    version: 31,
    description: "create_memory_proposal",
    sql: CREATE_MEMORY_PROPOSAL,
  },
  {
    version: 32,
    description: "add_turn_exclude_from_context",
    sql: ADD_TURN_EXCLUDE_FROM_CONTEXT,
  },
  {
    version: 33,
    description: "add_learning_agent_package_meta_json",
    sql: ADD_LEARNING_AGENT_PACKAGE_META_JSON,
  },
  {
    version: 34,
    description: "add_turn_display_text",
    sql: ADD_TURN_DISPLAY_TEXT,
  },
  {
    version: 35,
    description: "create_turn_conversation_index",
    sql: CREATE_TURN_CONVERSATION_INDEX,
  },
  {
    version: 36,
    description: "add_conversation_pinned",
    sql: ADD_CONVERSATION_PINNED,
  },
  {
    version: 37,
    description: "add_learning_project_lesson_ids",
    sql: ADD_LEARNING_PROJECT_LESSON_IDS,
  },
  {
    version: 38,
    description: "add_learning_project_completed_lesson_ids",
    sql: ADD_LEARNING_PROJECT_COMPLETED_LESSON_IDS,
  },
  {
    version: 39,
    description: "delete_legacy_dictation_mastery",
    sql: DELETE_LEGACY_DICTATION_MASTERY,
  },
  {
    version: 40,
    description: "add_learning_agent_source_md",
    sql: ADD_LEARNING_AGENT_SOURCE_MD,
  },
  {
    version: 41,
    description: "add_learning_agent_icon",
    sql: ADD_LEARNING_AGENT_ICON,
  },
  {
    version: 42,
    description: "add_learning_agent_auto_run",
    sql: ADD_LEARNING_AGENT_AUTO_RUN,
  },
  {
    version: 43,
    description: "add_learning_agent_output_mode",
    sql: ADD_LEARNING_AGENT_OUTPUT_MODE,
  },
  {
    version: 44,
    description: "add_learning_agent_transformer_stage",
    sql: ADD_LEARNING_AGENT_TRANSFORMER_STAGE,
  },
  {
    version: 45,
    description: "delete_pronunciation_scoring_data",
    sql: DELETE_PRONUNCIATION_SCORING_DATA,
  },
  {
    version: 46,
    description: "delete_retired_read_aloud_drills",
    sql: DELETE_RETIRED_READ_ALOUD_DRILLS,
  },
  {
    version: 47,
    description: "create_persona_agent",
    sql: CREATE_PERSONA_AGENT,
  },
  {
    version: 48,
    description: "create_conversation_participant",
    sql: CREATE_CONVERSATION_PARTICIPANT,
  },
  { version: 49, description: "create_chat_message", sql: CREATE_CHAT_MESSAGE },
  {
    version: 50,
    description: "create_persona_chat_indexes",
    sql: CREATE_PERSONA_CHAT_INDEXES,
  },
  {
    version: 51,
    description: "backfill_persona_chat",
    sql: BACKFILL_PERSONA_CHAT,
  },
  {
    version: 52,
    description: "add_turn_copied_from",
    sql: ADD_TURN_COPIED_FROM,
  },
  {
    version: 53,
    description: "add_mastery_status_override",
    sql: ADD_MASTERY_STATUS_OVERRIDE,
  },
  {
    version: 54,
    description: "add_mastery_status_override_at",
    sql: ADD_MASTERY_STATUS_OVERRIDE_AT,
  },
  {
    version: 55,
    description: "add_mastery_status_override_reason",
    sql: ADD_MASTERY_STATUS_OVERRIDE_REASON,
  },
  {
    version: 56,
    description: "add_mastery_item_last_retrieved_at",
    sql: ADD_MASTERY_ITEM_LAST_RETRIEVED_AT,
  },
  {
    version: 57,
    description: "backfill_mastery_item_last_retrieved_at",
    sql: BACKFILL_MASTERY_ITEM_LAST_RETRIEVED_AT,
  },
  { version: 58, description: "create_can_do_goal", sql: CREATE_CAN_DO_GOAL },
  { version: 59, description: "add_turn_provenance", sql: ADD_TURN_PROVENANCE },
  {
    version: 60,
    description: "namespace_mastery_by_target_language",
    sql: NAMESPACE_MASTERY_BY_TARGET_LANGUAGE,
  },
  {
    version: 61,
    description: "add_conversation_target_language",
    sql: ADD_CONVERSATION_TARGET_LANGUAGE,
  },
];
