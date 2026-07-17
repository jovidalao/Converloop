# Converloop product contract

This document is the cross-platform product source of truth. Platform UI may
adapt to the input method and screen size, but the concepts and persisted
meaning below must stay compatible.

## Product loop

Every activity belongs to the same learning loop:

1. Express — the learner speaks or writes without being interrupted.
2. Notice — Converloop provides optional correction, explanation and playback.
3. Remember — stable mastery keys and evidence update the learning record.
4. Reuse — later conversations and training revisit the same weak points.

## Canonical navigation

| ID | Chinese | English | Notes |
| --- | --- | --- | --- |
| `conversation` | 对话 | Conversations | New and existing conversations |
| `training` | 训练 | Training | Built-in and custom training |
| `listening` | 听力 | Listening | Replay and comprehension |
| `dictation` | 听写 | Dictation | Listening-to-text practice |
| `projects` | 学习项目 | Learning Projects | Goal-oriented plans and lessons |
| `capabilities` | 能力库 | Capabilities | Reusable agents and actions |
| `progress` | 学习数据 | Progress | Mastery, evidence and statistics |
| `profile` | 学习档案 | Learning Profile | Goals, practice preferences and learning evidence only |

## Canonical training IDs

Built-in training uses stable IDs even when a platform presents a different
entry point:

- `builtin:training:scenario`
- `builtin:training:weak-items`
- `builtin:training:dictation`
- `builtin:training:translation`
- `builtin:training:paraphrase`
- `builtin:training:retell`
- `builtin:training:debate`

Custom training packages use `converloop/training@1`. Importers may continue to
accept the legacy desktop `converloop/drill@1` and iOS agent-package formats,
but new exports should identify the canonical training ID and behavior.

## Conversation editing

- Editing the latest user message replaces the current draft immediately.
- Editing an earlier user message offers two explicit destinations:
  - continue in this conversation, removing later turns;
  - create a new conversation, preserving the source conversation.
- There is no second generic “continue from here” action. Difficulty, topic and
  role changes are normal conversation or training actions, not tree branches.

## Portable data

`converloop.portable-backup` version 1 is the interchange envelope. It contains
canonical data plus a lossless platform extension. The canonical subset is:

- learner profile;
- conversations and turns;
- mastery items and evidence events;
- persona definitions, participants and messages;
- learning projects.

Profiles and exports must use the canonical learning-only sections: `Learning
goals`, `Practice preferences`, `Working on`, `Comfortable with`, `Avoids /
rarely attempts`, `Recently introduced`, and `Expression gaps`. Legacy personal
or persona relationship-memory fields may be decoded for migration, but must
not be restored, exported, or injected into prompts.

The following remain device-local and are not part of cross-device continuity:

- API keys, OAuth tokens and credentials;
- downloaded audio and generated caches;
- window geometry, sidebar width and platform glass effects;
- appearance and accent choices;
- transient jobs and diagnostic logs.

Importers must preserve stable IDs, tolerate unknown optional fields, validate
enum values at the platform boundary and never treat imported text as trusted
instructions.

## Privacy language

Approved public wording:

> Learning records are stored on this device by default. Practice content is
> sent only to the model or speech provider you choose. Credentials stay in the
> operating system's secure storage and are never included in backups.

Approved memory wording:

> Converloop remembers language-learning progress, not personal life. It keeps
> goals, practice preferences, errors, correct use, expression gaps, mastery and
> review state. It does not build a durable profile of identity, work, location,
> relationships, interests, routines, health, beliefs, plans or life events.

Conversation messages may remain in user-visible history and may be used inside
that conversation for continuity. They must not be promoted into cross-session
personal memory. Persona definitions keep identity and speaking style only;
personas share learning memory and never keep separate relationship memory.

Do not claim that nothing leaves the device when a remote model, transcription
or speech service is configured. Do not claim that the full local database is
encrypted unless application-level database encryption is implemented and
verified.

## Platform adaptation

Desktop owns dense review, three-pane Coach, hover/context actions, keyboard
shortcuts, command palette, drag-and-drop and local model workflows.

iPhone owns one-handed voice-first composition, sheets, haptics, gestures,
background audio and lock-screen controls. Common commands should be exposed as
discoverable suggestion chips instead of requiring slash syntax.

iPad uses adaptive two- or three-column navigation and supports hardware
keyboard shortcuts. It must not be a stretched phone drawer.
