# Compact Persona Selector Implementation Plan

**Goal:** Keep persona selection in one compact composer control immediately left of the model selector, with no other persistent persona UI consuming chat space.

**Architecture:** Move draft selection, group creation, and existing-conversation participant actions into a new `PersonaChatSelector` dropdown. The dropdown derives its compact label from the bound conversation participants (or draft selection), while group editing only appears inside the open menu. Remove the old conversation header, the new-chat persona block, and the always-visible group mention chips; typed `@` suggestions remain available.

**Tech Stack:** React, TypeScript, Radix dropdown menu, Vitest, Biome, Vite.

---

### Task 1: Lock compact display behavior

**Files:**
- Modify: `src/components/persona-chat-ui.test.ts`
- Modify: `src/components/persona-chat-ui.ts`

1. Add failing tests for single/group compact labels and non-duplicated recent/all persona sections.
2. Run the focused test and confirm the new expectations fail.
3. Implement the minimal pure helpers and rerun the focused test.

### Task 2: Build the compact selector

**Files:**
- Create: `src/components/PersonaChatSelector.tsx`
- Delete: `src/components/PersonaConversationHeader.tsx`

1. Render the current persona or group as a model-selector-sized trigger.
2. Support draft persona selection, recent/all lists, persona settings, and the transient 2–4 member group builder.
3. Preserve existing-conversation rules: switching persona starts a new conversation; group members can be muted or removed without changing history.

### Task 3: Remove persistent persona space

**Files:**
- Modify: `src/components/ChatView.tsx`
- Modify: `src/components/NewChatStartScreen.tsx`

1. Place `PersonaChatSelector` directly before the model selector in the composer footer.
2. Remove the top conversation persona header.
3. Remove the new-chat page persona block and embedded group page.
4. Remove always-visible `@Persona` chips while retaining typed `@` completion.

### Task 4: Verify and commit

1. Run focused persona UI tests.
2. Run formatting/static checks, the complete test suite, production build, and Rust checks where configured.
3. Review the diff and commit the finished change to `main`.

### Task 5: Remove per-message persona headers

**Files:**
- Modify: `src/components/chat/turns.tsx`
- Modify: `src/components/persona-selector-layout.test.ts`

1. Add a failing source-level regression test proving `PartnerReply` does not render `persona.icon` or `persona.name`, while still passing the persona speech profile to `SpeakButton`.
2. Run the focused layout test and confirm it fails on the current persona header.
3. Remove only the conditional persona identity row above the AI reply body; keep the `persona` prop for per-persona voice playback.
4. Run focused tests, static checks, the complete test suite, the production build, and Rust tests.
5. Commit the verified follow-up to `main`.
