# Persona Agents and Group Chat Implementation Plan

> **Normative correction (2026-07-17):** all relationship-memory storage,
> prompting, maintenance, UI and backup steps below are historical and MUST NOT
> be implemented, restored or used as product requirements. See
> `../specs/2026-07-17-language-learning-memory-design.md`. Persona identity,
> voice, fixed participants and group routing remain current.

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add persistent persona agents, fixed single/group conversation participants, named multi-agent messages, relationship memory, per-persona voices, and the complete settings/new-chat/group-chat UI.

**Architecture:** Add `persona_agent`, `conversation_participant`, and `chat_message` as the source of truth for persona identity and ordinary chat history. Keep `turn` as the learning-analysis envelope so Tutor, Coach, mastery evidence, drills, and lessons remain stable. Route explicit mentions in code, use one compact LLM routing call only for unmentioned group messages, and update every active group member's Markdown relationship memory in one background maintainer call.

**Tech Stack:** Tauri v2/Rust migrations and file commands, React 19, TypeScript 5.8, SQLite/Drizzle sqlite-proxy, Zod, Vitest, pnpm 11, Edge and MiMo TTS.

## Global Constraints

- Node.js 22 and pnpm 11; do not add dependencies.
- macOS and Windows are equal targets; persona memory paths must use Tauri `app_config_dir` and validated file IDs.
- Ordinary conversation first-token latency stays ahead of Tutor, title, summary, and memory maintenance work.
- Conversation Agent reads Markdown; Tutor Agent reads SQLite; code writes SQLite; maintainer Agent writes Markdown.
- LLM output never directly changes routing, counts, default settings, participants, watermarks, or provider configuration without code validation.
- Existing lesson/drill/capability semantics remain unchanged.
- Every user input runs Tutor at most once; every group turn produces at most one primary and one secondary persona reply.
- Explicit `@Name` routing skips the routing LLM.
- No image upload, dynamic group member addition, persona-specific provider/API key, cloud sync, Web, mobile, billing, or hosted model.

---

### Task 1: Persona schema, built-ins, CRUD, and default

**Files:**
- Modify: `src-tauri/src/lib.rs`
- Modify: `src/db/schema.ts`
- Modify: `src/db/schema.sync.test.ts`
- Create: `src/db/persona-agents.ts`
- Create: `src/db/persona-agents.test.ts`

**Interfaces:**
- Produces `PersonaAgentMeta`, `PersonaAgentDraft`, `BUILTIN_PERSONA_IDS`, `ensureBuiltInPersonaAgents()`, `listPersonaAgents()`, `getPersonaAgent(id)`, `createPersonaAgent(draft)`, `duplicatePersonaAgent(id)`, `updatePersonaAgent(id, patch)`, `setPersonaAgentEnabled(id, enabled)`, `deletePersonaAgent(id)`, `getDefaultPersonaAgentId()`, `setDefaultPersonaAgentId(id)`, and `resolveDefaultPersonaAgent()`.
- Persists the default in `app_state` key `persona.defaultAgentId`.

- [ ] **Step 1: Write failing schema and domain tests**

Add `personaAgent` to the schema sync table list and create tests with these exact expectations:

```ts
describe("persona agents", () => {
  it("defines stable built-in ids", () => {
    expect(BUILTIN_PERSONA_IDS).toEqual(["maya", "alex", "lina"]);
  });

  it("normalizes editable fields and speech rate", () => {
    expect(normalizePersonaDraft({
      name: " Maya ", icon: " 🌿 ", description: " warm ", prompt: " chat ",
      accent: "American English", register: "casual",
      conversationPace: "balanced", edgeVoice: "", mimoVoice: "Chloe",
      speechRate: 400,
    })).toMatchObject({ name: "Maya", icon: "🌿", speechRate: 100 });
  });

  it("rejects disabling or deleting the default persona", () => {
    expect(canDisablePersona({ id: "maya", builtIn: 1 }, "maya")).toBe(false);
    expect(canDeletePersona({ id: "custom", builtIn: 0 }, "custom")).toBe(false);
  });
});
```

- [ ] **Step 2: Run the focused tests and confirm failure**

Run: `pnpm test -- src/db/persona-agents.test.ts src/db/schema.sync.test.ts`  
Expected: FAIL because `personaAgent` and the persona module do not exist.

- [ ] **Step 3: Add migration 47 and Drizzle schema**

Create this table in a new immutable migration constant and register it as version 47:

```sql
CREATE TABLE IF NOT EXISTS persona_agent (
  id TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL,
  icon TEXT NOT NULL,
  description TEXT NOT NULL,
  prompt TEXT NOT NULL,
  accent TEXT NOT NULL DEFAULT '',
  register TEXT NOT NULL DEFAULT 'casual',
  conversation_pace TEXT NOT NULL DEFAULT 'balanced',
  edge_voice TEXT,
  mimo_voice TEXT,
  speech_rate INTEGER NOT NULL DEFAULT 0,
  enabled INTEGER NOT NULL DEFAULT 1,
  built_in INTEGER NOT NULL DEFAULT 0,
  deleted_at INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  last_used_at INTEGER
);
```

Mirror every column with Drizzle, export select/insert types, and add the table to `schema.sync.test.ts`.

- [ ] **Step 4: Implement built-ins and code-owned invariants**

Use stable seeds:

```ts
export const BUILTIN_PERSONA_IDS = ["maya", "alex", "lina"] as const;
export const DEFAULT_PERSONA_ID = "maya";
export const DEFAULT_PERSONAS = [
  { id: "maya", name: "Maya", icon: "🌿", description: "Warm and natural; keeps everyday conversations flowing.", prompt: "Be a warm, attentive conversation partner who remembers ongoing threads and makes the learner feel at ease.", accent: "American English", register: "casual", conversationPace: "balanced" },
  { id: "alex", name: "Alex", icon: "⚡", description: "Curious and direct; enjoys follow-up questions and friendly debate.", prompt: "Be curious, energetic, and willing to challenge ideas kindly. Ask precise follow-up questions and invite friendly disagreement.", accent: "British English", register: "casual", conversationPace: "brisk" },
  { id: "lina", name: "Lina", icon: "🌙", description: "Patient and thoughtful; guides expression and cultural exchange.", prompt: "Be patient, calm, and gently guiding. Help the learner express nuanced ideas through natural cultural conversation.", accent: "Australian English", register: "neutral", conversationPace: "relaxed" },
] as const;
```

Seed only missing IDs. Enforce trimmed nonempty name/prompt, one visible icon token, speech rate `-50..100`, default validity, built-in non-deletion, soft deletion for custom personas, and default non-disable/non-delete in code.

- [ ] **Step 5: Run tests**

Run: `pnpm test -- src/db/persona-agents.test.ts src/db/schema.sync.test.ts`  
Expected: PASS.

- [ ] **Step 6: Commit the persona foundation**

```bash
git add src-tauri/src/lib.rs src/db/schema.ts src/db/schema.sync.test.ts src/db/persona-agents.ts src/db/persona-agents.test.ts
git commit -m "feat: add persistent persona agents"
```

### Task 2: Fixed participants and named message persistence

**Files:**
- Modify: `src-tauri/src/lib.rs`
- Modify: `src/db/schema.ts`
- Modify: `src/db/schema.sync.test.ts`
- Create: `src/db/persona-chat.ts`
- Create: `src/db/persona-chat.test.ts`
- Modify: `src/db/conversations.ts`
- Modify: `src/db/conversations.test.ts`
- Modify: `src/db/turns.ts`

**Interfaces:**
- Consumes persona IDs and records from Task 1.
- Produces `ConversationParticipantMeta`, `PersonaChatMessage`, `PersonaExchange`, `createPersonaConversation()`, `createGroupConversation()`, `listConversationParticipants()`, `setParticipantMuted()`, `leaveConversationParticipant()`, `copyConversationParticipants()`, `persistPersonaExchange()`, `loadPersonaExchanges()`, `getPersonaMessagesAfterTurn()`, `deletePersonaMessagesForTurns()`, and `namedPersonaTranscript()`.

- [ ] **Step 1: Write failing participant/message tests**

```ts
describe("persona chat rules", () => {
  const member = (id: string, position: number, patch: Partial<ConversationParticipantMeta> = {}): ConversationParticipantMeta => ({
    conversationId: "c", personaAgentId: id, position, muted: 0, leftAt: null,
    snapshotJson: "{}", memoryThroughMessageId: null, joinedAt: 1, ...patch,
  });
  const members = [member("maya", 0), member("alex", 1), member("lina", 2)];

  it("keeps muted members in memory but out of routing", () => {
    expect(memoryEligibleMembers([{ ...members[0], muted: 1 }, members[1]])).toHaveLength(2);
    expect(replyEligibleMembers([{ ...members[0], muted: 1 }, members[1]])).toEqual([members[1]]);
  });

  it("keeps stable message order inside an exchange", () => {
    const rows = buildExchangeMessages({ conversationId: "c", turnId: "t", userText: "Hi", displayText: null, primary: { personaId: "maya", text: "Hello" }, secondary: { personaId: "alex", text: "Hey" }, createdAt: 100 });
    expect(rows.map((r) => [r.senderType, r.personaAgentId, r.sortOrder])).toEqual([
      ["user", null, 1000], ["persona", "maya", 1001], ["persona", "alex", 1002],
    ]);
  });

  it("renders a named transcript", () => {
    const rows = buildExchangeMessages({ conversationId: "c", turnId: "t", userText: "Hi", displayText: null, primary: { personaId: "maya", text: "Hello" }, secondary: { personaId: "alex", text: "Hey" }, createdAt: 100 });
    expect(namedPersonaTranscript(rows, { maya: "Maya", alex: "Alex" })).toContain("Maya: Hello");
  });
});
```

- [ ] **Step 2: Run the focused tests and confirm failure**

Run: `pnpm test -- src/db/persona-chat.test.ts src/db/schema.sync.test.ts`  
Expected: FAIL because participant/message tables and helpers do not exist.

- [ ] **Step 3: Add migrations 48–51 and Drizzle definitions**

Create `conversation_participant` and `chat_message`, their indexes, and a legacy backfill. Required columns:

```sql
CREATE TABLE IF NOT EXISTS conversation_participant (
  conversation_id TEXT NOT NULL,
  persona_agent_id TEXT NOT NULL,
  position INTEGER NOT NULL,
  muted INTEGER NOT NULL DEFAULT 0,
  left_at INTEGER,
  snapshot_json TEXT NOT NULL,
  memory_through_message_id TEXT,
  joined_at INTEGER NOT NULL,
  PRIMARY KEY (conversation_id, persona_agent_id)
);

CREATE TABLE IF NOT EXISTS chat_message (
  id TEXT PRIMARY KEY NOT NULL,
  conversation_id TEXT NOT NULL,
  turn_id TEXT,
  sender_type TEXT NOT NULL,
  persona_agent_id TEXT,
  content TEXT NOT NULL,
  display_text TEXT,
  exclude_from_context INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  sort_order INTEGER NOT NULL
);
```

Add indexes `(conversation_id, sort_order)`, `(turn_id)`, `(persona_agent_id, created_at)`. Backfill ordinary non-drill practice conversations with a Maya snapshot and two messages per existing turn using deterministic IDs `legacy-user-<turn.id>` / `legacy-persona-<turn.id>` and sort orders `created_at * 10` / `+1`.

- [ ] **Step 4: Implement participant and exchange stores**

`createPersonaConversation` must insert the conversation, snapshot each selected persona in order, reject fewer than one or more than four members, and require two members for `group: true`. `leaveConversationParticipant` rejects leaving the final active participant. Muted active participants stay in `memoryEligibleMembers`; left participants do not.

`persistPersonaExchange` writes the existing `turn` once with primary reply cached, then writes the named message rows. `loadPersonaExchanges` groups messages by `turnId` and attaches `parseTurnFeedback(turn.analysisJson)` without losing a secondary response.

- [ ] **Step 5: Make conversation lifecycle operate on persona rows**

Update `deleteConversation` and `truncateConversationFrom` to delete related messages and participants. Update derived conversation creation to call `copyConversationParticipants(parentId, childId)`. Keep lessons/drills on their current turn path. Make ordinary history functions prefer persona messages and fall back to turns when no message rows exist.

- [ ] **Step 6: Run focused and regression tests**

Run: `pnpm test -- src/db/persona-chat.test.ts src/db/conversations.test.ts src/db/turns.test.ts src/db/schema.sync.test.ts`  
Expected: PASS.

- [ ] **Step 7: Commit the chat model**

```bash
git add src-tauri/src/lib.rs src/db/schema.ts src/db/schema.sync.test.ts src/db/persona-chat.ts src/db/persona-chat.test.ts src/db/conversations.ts src/db/conversations.test.ts src/db/turns.ts
git commit -m "feat: persist persona participants and messages"
```

### Task 3: Markdown relationship memory and backup v2

**Files:**
- Create: `src-tauri/src/persona_memory.rs`
- Modify: `src-tauri/src/lib.rs`
- Create: `src/persona/memory.ts`
- Create: `src/persona/memory.test.ts`
- Create: `src/agents/persona-memory.ts`
- Create: `src/persona/memory-runner.ts`
- Create: `src/persona/memory-runner.test.ts`
- Modify: `src/lib/backup.ts`
- Create: `src/lib/backup-personas.test.ts`

**Interfaces:**
- Produces `readPersonaMemory(id)`, `writePersonaMemory(id, md)`, `deletePersonaMemory(id)`, `listPersonaMemoryIds()`, `defaultPersonaMemory()`, `personaMemorySlice()`, `runPersonaMemoryMaintainer()`, and `flushPersonaMemoriesSoon(conversationId?)`.
- Uses `conversation_participant.memoryThroughMessageId` as the code-owned watermark.

- [ ] **Step 1: Write failing memory contract tests**

```ts
it("preserves user notes while accepting maintainer sections", () => {
  const before = `${defaultPersonaMemory()}\nRemember this exactly.`;
  const next = validatePersonaMemoryUpdate(before, `${defaultPersonaMemory().replace("## Shared context", "## Shared context\n- We discussed Hobart")}`);
  expect(sectionBody(next, "My notes")).toBe(sectionBody(before, "My notes"));
});

it("includes muted members and excludes left members", () => {
  const participant = (id: string, patch: Partial<ConversationParticipantMeta> = {}): ConversationParticipantMeta => ({
    conversationId: "c", personaAgentId: id, position: 0, muted: 0, leftAt: null,
    snapshotJson: "{}", memoryThroughMessageId: null, joinedAt: 1, ...patch,
  });
  expect(personaIdsForMemoryBatch([participant("maya", { muted: 1 }), participant("alex", { leftAt: 2 })])).toEqual(["maya"]);
});

it("does not advance watermarks after a failed write", async () => {
  const updateWatermark = vi.fn();
  const batch = [{ personaId: "maya", memoryMd: defaultPersonaMemory(), throughMessageId: "m1" }];
  await expect(applyMemoryBatch(batch, {
    write: async () => { throw new Error("disk"); },
    updateWatermark,
  })).rejects.toThrow("disk");
  expect(updateWatermark).not.toHaveBeenCalled();
});
```

- [ ] **Step 2: Run tests and confirm failure**

Run: `pnpm test -- src/persona/memory.test.ts src/persona/memory-runner.test.ts src/lib/backup-personas.test.ts`  
Expected: FAIL because the memory modules do not exist.

- [ ] **Step 3: Add safe atomic Rust file commands**

Create `persona-memories` under `app_config_dir`. Accept only IDs matching ASCII letters, numbers, `_`, and `-`; reject empty, `..`, separators, and IDs longer than 80 bytes. Read returns `Option<String>`. Write uses `<id>.md.tmp`, `sync_all`, and rename. Delete ignores NotFound. List returns sorted stems. Register all four commands in `lib.rs`.

- [ ] **Step 4: Implement memory format and one-call batch maintainer**

Use these exact sections: `Shared context`, `Ongoing threads`, `Preferences this persona noticed`, `My notes`. Limit the prompt slice to 2,500 characters and the stored document to 8,000 characters. The maintainer receives all eligible persona IDs, names, existing documents, and only messages after each watermark. Its Zod result is:

```ts
const PersonaMemoryBatchSchema = z.object({
  updates: z.array(z.object({ personaId: z.string(), memoryMd: z.string().max(8000) })),
});
```

Validate IDs against the requested batch, reject duplicates, preserve `My notes`, write every returned file, then advance only those participants' watermarks. Trigger after six unseen user messages, on conversation switch, and on app hide. Never await it on the reply path.

- [ ] **Step 5: Upgrade backup format**

Set backup version to 2, include `persona_agent`, `conversation_participant`, `chat_message`, and `personaMemories: Record<string,string>`. A v1 restore clears the new tables, restores old tables, ensures built-ins, runs the Maya backfill, and writes no persona memories. A v2 restore round-trips new rows and replaces the persona memory directory contents. Secrets remain excluded.

- [ ] **Step 6: Run tests**

Run: `pnpm test -- src/persona/memory.test.ts src/persona/memory-runner.test.ts src/lib/backup-personas.test.ts`  
Expected: PASS.

- [ ] **Step 7: Commit relationship memory and backup**

```bash
git add src-tauri/src/persona_memory.rs src-tauri/src/lib.rs src/persona src/agents/persona-memory.ts src/lib/backup.ts src/lib/backup-personas.test.ts
git commit -m "feat: add persona relationship memory"
```

### Task 4: Persona prompts, mention routing, and multi-agent orchestration

**Files:**
- Modify: `src/agents/conversation.ts`
- Create: `src/agents/persona-conversation.test.ts`
- Create: `src/agents/group-router.ts`
- Create: `src/agents/group-router.test.ts`
- Create: `src/orchestrator/persona-turn-runner.ts`
- Create: `src/orchestrator/persona-turn-runner.test.ts`
- Modify: `src/orchestrator/turn-runner.ts`
- Modify: `src/orchestrator/index.ts`
- Modify: `src/profile/summary-runner.ts`
- Modify: `src/agents/summarize.ts`

**Interfaces:**
- Produces `parsePersonaMentions(text, participants)`, `stripPersonaMentions(text, mentions)`, `routeGroupTurn()`, `buildPersonaConversationMessages()`, and `runPersonaTurn()`.
- `runTurn()` delegates ordinary conversations with participants to `runPersonaTurn()` while lessons/drills keep their existing paths.

- [ ] **Step 1: Write failing routing and prompt tests**

```ts
const members = [
  { id: "maya", name: "Maya", description: "Warm", muted: false, leftAt: null, position: 0, lastSpokeAt: 1 },
  { id: "alex", name: "Alex", description: "Curious", muted: false, leftAt: null, position: 1, lastSpokeAt: 2 },
  { id: "lina", name: "Lina", description: "Patient", muted: false, leftAt: null, position: 2, lastSpokeAt: null },
];
const provider = { complete: vi.fn() } as unknown as ModelProvider;
const history: PersonaChatMessage[] = [];

it("routes one explicit mention without a model call", async () => {
  const route = await routeGroupTurn("@Maya what do you think?", members, history, provider);
  expect(route).toEqual({ primaryId: "maya", secondaryId: null, source: "mention" });
  expect(provider.complete).not.toHaveBeenCalled();
});

it("uses first two explicit mentions in text order", () => {
  expect(parsePersonaMentions("@Lina and @Alex", members).map((x) => x.id)).toEqual(["lina", "alex"]);
});

it("strips mentions only from tutor input", () => {
  expect(stripPersonaMentions("@Maya I went there", [members[0]])).toBe("I went there");
});

it("injects only the answering persona memory", () => {
  const messages = buildPersonaConversationMessages({
    nativeLanguage: "Chinese", targetLanguage: "English", level: "B1",
    persona: { id: "maya", name: "Maya", description: "Warm", prompt: "Be kind", accent: "American English", register: "casual", conversationPace: "balanced" },
    personaMemory: "MAYA MEMORY", learnerProfile: "", recentTranscript: "Alex: ALEX MEMORY",
    userInput: "Hello", group: true,
  });
  expect(JSON.stringify(messages)).toContain("MAYA MEMORY");
  expect(JSON.stringify(messages)).not.toContain("ALEX MEMORY");
});
```

- [ ] **Step 2: Run tests and confirm failure**

Run: `pnpm test -- src/agents/group-router.test.ts src/agents/persona-conversation.test.ts src/orchestrator/persona-turn-runner.test.ts`  
Expected: FAIL because routing/orchestration modules do not exist.

- [ ] **Step 3: Implement code-first routing**

Match only active, unmuted participants. Escape names before building a case-insensitive Unicode regex. One mention selects only primary; two select primary and secondary. If a typed name resolves only to muted/left participants, throw a typed `UnavailableMentionError`.

For unmentioned input, send at most six named messages and 4,000 characters plus `{id,name,description,lastSpokeAt}` to a low-temperature structured call. Validate distinct eligible IDs. Fallback primary is the eligible member with the oldest `lastSpokeAt`, then participant position; fallback secondary is null.

- [ ] **Step 4: Compose persona prompts efficiently**

Extend the existing stable conversation rules with a bounded identity system block:

```text
=== YOUR PERSONA ===
You are {name}. {description}
{prompt}
Accent: {accent}; register: {register}; conversational pace: {conversationPace}.
Never speak as another participant and never prefix your reply with your own name.

=== YOUR RELATIONSHIP MEMORY ===
{personaMemory}
```

Single chats retain real user/assistant history. Group chats use the named transcript plus current user message. Secondary prompts include the primary reply and require a concise, genuinely distinct contribution; they may return an empty sentinel `[[SKIP]]`, which code treats as no secondary message.

- [ ] **Step 5: Implement `runPersonaTurn`**

Load participants, route before the persona model call, start Tutor once with mention-stripped input, stream primary, persist `turn` plus user/primary messages, then optionally generate and append secondary. A secondary error calls `onSecondaryError` but preserves the successful turn. Dispatch relationship memory maintenance after persistence. Keep summary/title/Tutor behavior asynchronous as today.

- [ ] **Step 6: Make summary use named messages**

For ordinary persona conversations, summarize named message history and store the last folded `turnId` in the existing watermark. Include secondary messages. Lessons/drills keep the turn formatter.

- [ ] **Step 7: Run tests and commit**

Run: `pnpm test -- src/agents/group-router.test.ts src/agents/persona-conversation.test.ts src/orchestrator/persona-turn-runner.test.ts src/agents/conversation.test.ts`  
Expected: PASS.

```bash
git add src/agents/conversation.ts src/agents/persona-conversation.test.ts src/agents/group-router.ts src/agents/group-router.test.ts src/orchestrator/persona-turn-runner.ts src/orchestrator/persona-turn-runner.test.ts src/orchestrator/turn-runner.ts src/orchestrator/index.ts src/profile/summary-runner.ts src/agents/summarize.ts
git commit -m "feat: orchestrate persona and group replies"
```

### Task 5: Per-persona voices and named listening items

**Files:**
- Modify: `src/tts/config.ts`
- Modify: `src/tts/config.test.ts`
- Modify: `src/tts/speak.ts`
- Modify: `src/tts/listening.ts`
- Modify: `src/tts/listening.test.ts`
- Modify: `src/components/SpeakButton.tsx`
- Modify: `src/components/chat/turns.tsx`

**Interfaces:**
- Produces `PersonaVoiceOverride`, `resolvePersonaTtsConfig(base, override)`, and `speechRateLabel(rate)`.
- `speakText(text, { personaVoice })` applies active-provider overrides; listening items carry optional `personaAgentId` and `personaVoice`.

- [ ] **Step 1: Write failing voice resolution tests**

```ts
const edgeBase = {
  ttsProvider: "edge", baseUrl: "https://example.test", model: "m", voice: "Chloe",
  stylePrompt: "Natural", edgeVoice: "auto", edgeRate: "+0%", edgePitch: "+0Hz",
  autoSpeak: true, autoSpeakNatural: false, autoSpeakIntervalSeconds: 3,
} as const;
const mimoBase = { ...edgeBase, ttsProvider: "mimo" } as const;

it("uses the active provider persona override and inherits missing fields", () => {
  expect(resolvePersonaTtsConfig(edgeBase, { edgeVoice: "en-GB-RyanNeural", mimoVoice: "Milo", speechRate: 20 })).toMatchObject({ edgeVoice: "en-GB-RyanNeural", edgeRate: "+20%" });
  expect(resolvePersonaTtsConfig(mimoBase, { edgeVoice: null, mimoVoice: "Milo", speechRate: -15 })).toMatchObject({ voice: "Milo" });
  expect(resolvePersonaTtsConfig(edgeBase, null)).toEqual(edgeBase);
});
```

- [ ] **Step 2: Run tests and confirm failure**

Run: `pnpm test -- src/tts/config.test.ts src/tts/listening.test.ts`  
Expected: FAIL because persona voice resolution is missing.

- [ ] **Step 3: Implement provider-specific resolution**

For Edge, persona rate becomes a clamped signed percent and persona voice overrides `edgeVoice`. For MiMo, persona voice overrides `voice`; append `Speaking pace: N% relative to normal.` to `stylePrompt` only when rate is nonzero. Include the resolved values in the existing cache key.

- [ ] **Step 4: Pass sender voice through chat and listening**

Add optional sender metadata to `PartnerReply` and `SpeakButton`. Build listening items from every persona message in an exchange, preserving sender ID and voice. Drill/lesson fallback continues using `turn.partnerText` and global voice.

- [ ] **Step 5: Run tests and commit**

Run: `pnpm test -- src/tts/config.test.ts src/tts/listening.test.ts src/tts/cache.test.ts`  
Expected: PASS.

```bash
git add src/tts/config.ts src/tts/config.test.ts src/tts/speak.ts src/tts/listening.ts src/tts/listening.test.ts src/components/SpeakButton.tsx src/components/chat/turns.tsx
git commit -m "feat: apply persona voices to chat"
```

### Task 6: Persona management settings and relationship memory editor

**Files:**
- Create: `src/components/PersonaAgentsView.tsx`
- Create: `src/components/PersonaAgentEditDialog.tsx`
- Create: `src/components/PersonaMemoryDialog.tsx`
- Create: `src/components/persona-form.test.ts`
- Modify: `src/components/Sidebar.tsx`
- Modify: `src/App.tsx`
- Modify: `src/i18n/en.ts`
- Modify: `src/i18n/zh.ts`

**Interfaces:**
- Adds `MainView` value `settings-personas` and a settings sidebar entry.
- `PersonaAgentsView` accepts `onChanged?: () => void` and owns CRUD/default/memory actions through Task 1/3 stores.

- [ ] **Step 1: Write failing pure form tests**

```ts
const validDraft: PersonaAgentDraft = {
  name: "Maya", icon: "🌿", description: "Warm", prompt: "Be kind",
  accent: "American English", register: "casual", conversationPace: "balanced",
  edgeVoice: null, mimoVoice: null, speechRate: 0,
};
const maya = { id: "maya", ...validDraft, enabled: 1, builtIn: 1, deletedAt: null, createdAt: 1, updatedAt: 1, lastUsedAt: null } satisfies PersonaAgentMeta;

it("requires name, icon, description, and prompt", () => {
  expect(validatePersonaForm({ ...validDraft, name: "" })).toEqual({ field: "name", key: "required" });
});

it("maps a duplicate into a non-built-in enabled draft", () => {
  expect(draftForDuplicate(maya)).toMatchObject({ name: "Maya copy", enabled: true, builtIn: false });
});
```

- [ ] **Step 2: Run test and confirm failure**

Run: `pnpm test -- src/components/persona-form.test.ts`  
Expected: FAIL because persona form helpers/components do not exist.

- [ ] **Step 3: Build the settings page**

Render rows with icon, name, description, enabled switch, default badge, and menu actions. Enforce code-returned capability flags rather than hiding invariant errors only in UI. Editor fields are name, emoji icon, description, prompt, accent, register (`casual|neutral|formal`), conversation pace (`relaxed|balanced|brisk`), Edge voice/inherit, MiMo voice/inherit, and speech rate `-50..100`.

Memory editor loads the Markdown, provides reset-to-template only after confirmation, saves atomically, and explains shared learning memory versus relationship memory.

- [ ] **Step 4: Add navigation and bilingual copy**

Add `settings-personas` to `MainView`, `isSettingsView`, topbar titles, Sidebar with `UsersRoundIcon`, and `App` rendering. Add matching English/Chinese keys for all states, validation, confirmation, and default restrictions. Do not reuse the ambiguous capabilities “Agent” strings.

- [ ] **Step 5: Run tests and commit**

Run: `pnpm test -- src/components/persona-form.test.ts src/i18n/index.test.ts`  
Expected: PASS.

```bash
git add src/components/PersonaAgentsView.tsx src/components/PersonaAgentEditDialog.tsx src/components/PersonaMemoryDialog.tsx src/components/persona-form.test.ts src/components/Sidebar.tsx src/App.tsx src/i18n/en.ts src/i18n/zh.ts
git commit -m "feat: manage persona agents in settings"
```

### Task 7: New-chat selector, group creation, header, mentions, and named bubbles

**Files:**
- Create: `src/components/PersonaPicker.tsx`
- Create: `src/components/GroupChatStartScreen.tsx`
- Create: `src/components/ConversationPersonaHeader.tsx`
- Create: `src/components/PersonaMentionMenu.tsx`
- Create: `src/components/persona-chat-ui.test.ts`
- Modify: `src/components/NewChatStartScreen.tsx`
- Modify: `src/components/ChatView.tsx`
- Modify: `src/components/chat/turns.tsx`
- Modify: `src/App.tsx`
- Modify: `src/components/Sidebar.tsx`
- Modify: `src/i18n/en.ts`
- Modify: `src/i18n/zh.ts`

**Interfaces:**
- Draft state carries `personaIds: string[]` and `draftKind: "chat" | "group" | "drill" | "learning_agent"`.
- `ChatView` receives `draftPersonaIds`, `onDraftPersonaChange`, `onOpenPersonaSettings`, `onStartGroupDraft`, and `onCreateGroupDraft`.
- Named partner messages pass `{ personaId, name, icon, voice }` into `PartnerReply`.

- [ ] **Step 1: Write failing selector/group/mention tests**

```ts
const maya = { id: "maya", name: "Maya", enabled: 1, deletedAt: null, lastUsedAt: 3 };
const alex = { id: "alex", name: "Alex", enabled: 1, deletedAt: null, lastUsedAt: 4 };
const lina = { id: "lina", name: "Lina", enabled: 1, deletedAt: null, lastUsedAt: null };
const all = [maya, alex, lina];
const members = [
  { id: "maya", name: "Maya", muted: 0, leftAt: null },
  { id: "alex", name: "Alex", muted: 0, leftAt: null },
];

it("orders recent enabled personas before the remaining enabled list", () => {
  expect(personaPickerSections(all, ["alex", "maya"])).toEqual({ recent: [alex, maya], all: [lina] });
});

it("accepts two through four unique group members", () => {
  expect(validateGroupMembers(["maya"])).toBe("tooFew");
  expect(validateGroupMembers(["maya", "alex"])).toBe(null);
  expect(validateGroupMembers(["maya", "alex", "lina", "x", "y"])).toBe("tooMany");
});

it("offers only active non-left group members after @", () => {
  expect(mentionSuggestions("hello @m", 8, members).map((x) => x.id)).toEqual(["maya"]);
});
```

- [ ] **Step 2: Run test and confirm failure**

Run: `pnpm test -- src/components/persona-chat-ui.test.ts`  
Expected: FAIL because the UI helpers do not exist.

- [ ] **Step 3: Add draft persona selection and group creator**

On opening a plain new-chat draft, load `resolveDefaultPersonaAgent()` and set one selected ID. Show `[icon] name ▾` above the current start-page content. Picker has recent, all, New persona, and Start group chat. Changing selection does not materialize a conversation.

Group start screen selects 2–4 enabled personas, optional title, and materializes immediately through `createGroupConversation`; empty title becomes joined member names. No member-add UI exists after creation.

- [ ] **Step 4: Add fixed conversation header and member controls**

Single header shows icon/name and a picker whose other rows say “Start a new conversation with {name}”. Group header shows overlapping icons and group title; popover lists descriptions plus mute/unmute and leave. Prevent leaving the final active participant. Muted members remain visually present with a muted badge.

- [ ] **Step 5: Render named exchanges and mention menu**

Refactor only the ordinary-persona branch of `ChatView` to render one user bubble followed by `exchange.personaMessages`. Keep lesson/drill rendering on the current `ChatTurn` path. Show icon/name before each persona response. Insert selected mention text with a trailing space; exclude muted/left members from suggestions.

Wire streaming primary and delayed secondary bubbles, sequential auto-speak with each sender voice, nonblocking secondary errors, stop behavior, one Tutor analysis on the user bubble, and latest-reply shortcuts targeting the latest persona message.

- [ ] **Step 6: Preserve edit, regenerate, branch, summary, and auto-title semantics**

Editing from a user exchange truncates its turn and all associated messages. Regenerating a primary reply keeps its persona, deletes the old secondary, and reruns optional secondary selection. Group custom names are never overwritten by auto-title. Derived conversations inherit participants. Existing single conversation header creates a new draft when another persona is selected.

- [ ] **Step 7: Run UI and regression tests**

Run: `pnpm test -- src/components/persona-chat-ui.test.ts src/components/selectable-context.test.ts src/runtime/derive-conversation.test.ts src/i18n/index.test.ts`  
Expected: PASS.

- [ ] **Step 8: Commit the complete user flow**

```bash
git add src/components/PersonaPicker.tsx src/components/GroupChatStartScreen.tsx src/components/ConversationPersonaHeader.tsx src/components/PersonaMentionMenu.tsx src/components/persona-chat-ui.test.ts src/components/NewChatStartScreen.tsx src/components/ChatView.tsx src/components/chat/turns.tsx src/App.tsx src/components/Sidebar.tsx src/i18n/en.ts src/i18n/zh.ts
git commit -m "feat: add persona chat and group chat UI"
```

### Task 8: Backup compatibility, listening integration, documentation, and full verification

**Files:**
- Modify: `README.md`
- Modify: `README.zh-CN.md`
- Modify: `docs/design.md`
- Modify: `src/tts/listening.ts`
- Modify: `src/components/ListeningView.tsx`
- Modify: `src/components/DictationReviewView.tsx`
- Modify: any files revealed by TypeScript/Biome/test failures, only when directly caused by the feature

**Interfaces:**
- No new public interface; closes every compatibility and documentation requirement from the design.

- [ ] **Step 1: Add end-to-end invariant tests that were not covered by focused tasks**

Add regression cases proving: v1 restore synthesizes Maya messages; v2 restore round-trips memories; a secondary persona line enters listening with its voice; deleted personas remain renderable through participant snapshots; drills and lessons still use the legacy turn path.

- [ ] **Step 2: Run the complete frontend test suite**

Run: `pnpm test`  
Expected: all Vitest tests PASS.

- [ ] **Step 3: Run static checks and production build**

Run: `pnpm check`  
Expected: Biome and `tsc --noEmit` PASS.

Run: `pnpm build`  
Expected: TypeScript build and Vite production build PASS.

- [ ] **Step 4: Run Rust verification**

Run: `cargo check --manifest-path src-tauri/Cargo.toml`  
Expected: PASS with persona memory commands and migrations registered.

- [ ] **Step 5: Update long-lived documentation**

README feature lists describe selectable personas, fixed single chats, 2–4 member group chats, mentions, relationship memory, and per-persona voices. `docs/design.md` records the lasting principle: global learning memory is shared, persona relationship memory is isolated Markdown, and conversation participants never mutate into different identities.

- [ ] **Step 6: Re-run final verification after docs and fixes**

Run: `pnpm test && pnpm check && pnpm build && cargo check --manifest-path src-tauri/Cargo.toml`  
Expected: every command exits 0.

- [ ] **Step 7: Commit the verified integration**

```bash
git add -A
git commit -m "feat: complete persona agents and group chat"
```
