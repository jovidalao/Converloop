import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  buildAgentSharePackage,
  importAgentPackage,
  reviewAgentPackage,
} from "./agent-package";
import type { LearningAgentMeta } from "./db/learning-agents";

const mocks = vi.hoisted(() => ({
  createLearningAgent: vi.fn<(draft: unknown) => Promise<string>>(),
  listLearningAgentsFromPackage: vi.fn<() => Promise<unknown[]>>(),
  createLearningProject: vi.fn<() => Promise<string>>(),
  setLearningProjectLessons: vi.fn<() => Promise<void>>(),
}));

vi.mock("./db/learning-agents", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./db/learning-agents")>()),
  createLearningAgent: mocks.createLearningAgent,
  listLearningAgentsFromPackage: mocks.listLearningAgentsFromPackage,
}));

vi.mock("./db/learning-projects", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./db/learning-projects")>()),
  createLearningProject: mocks.createLearningProject,
  setLearningProjectLessons: mocks.setLearningProjectLessons,
}));

function lessonMeta(overrides: Partial<LearningAgentMeta>): LearningAgentMeta {
  return {
    id: "lesson-1",
    name: "Business email drill",
    description: "Practice email openings and closings.",
    prompt: "Teach business email phrasing through short exercises.",
    dataScopeJson: '["profile"]',
    dataScopes: ["profile"],
    kind: "lesson",
    hook: null,
    enabled: 1,
    icon: null,
    autoRun: 0,
    outputMode: "panel",
    transformerStage: "ai_reply",
    version: 1,
    allowedToolsJson: '["read_learning_data"]',
    allowedTools: ["read_learning_data"],
    writebackPolicy: "none",
    outputSchemaJson: null,
    outputSchema: null,
    packageMetaJson: null,
    packageMeta: null,
    sourceMd: null,
    builtIn: 0,
    createdAt: 0,
    updatedAt: 0,
    ...overrides,
  };
}

async function sha256Hex(input: string): Promise<string> {
  const bytes = new TextEncoder().encode(input);
  const digest = await globalThis.crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

beforeEach(() => {
  mocks.createLearningAgent.mockReset();
  mocks.listLearningAgentsFromPackage.mockReset();
  mocks.createLearningProject.mockReset();
  mocks.setLearningProjectLessons.mockReset();
  let agentSeq = 0;
  mocks.createLearningAgent.mockImplementation(async () => {
    agentSeq += 1;
    return `agent-${agentSeq}`;
  });
  mocks.listLearningAgentsFromPackage.mockResolvedValue([]);
  mocks.createLearningProject.mockResolvedValue("project-1");
  mocks.setLearningProjectLessons.mockResolvedValue();
});

describe("agent package", () => {
  it("validates and summarizes package permissions", () => {
    const raw = JSON.stringify({
      format: "lang-agent.agent-package",
      version: 1,
      agent: {
        name: "Interview observer",
        description: "Finds vague interview answers.",
        kind: "observer",
        hook: "conversation.observe",
        dataScopes: ["profile", "weak_all"],
        allowedTools: ["read_learning_data"],
        writebackPolicy: "propose_review_signals",
      },
      files: {
        "prompt.md": "Watch for vague answers and suggest concrete rewrites.",
        "schema.json": null,
        "examples.json": [],
      },
    });

    expect(reviewAgentPackage(raw)).toMatchObject({
      name: "Interview observer",
      kind: "observer",
      writes: "Can propose learning data write-backs (requires confirmation)",
    });
  });

  it("rejects unknown package permissions", () => {
    const raw = JSON.stringify({
      format: "lang-agent.agent-package",
      version: 1,
      agent: {
        name: "Bad agent",
        description: "Invalid package",
        kind: "observer",
        hook: "conversation.observe",
        dataScopes: ["profile"],
        allowedTools: ["write_provider_key"],
        writebackPolicy: "none",
      },
      files: {
        "prompt.md": "Do something.",
        "examples.json": [],
      },
    });

    expect(() => reviewAgentPackage(raw)).toThrow();
  });

  it("rejects lesson packages in the runtime agent package importer", () => {
    const raw = JSON.stringify({
      format: "lang-agent.agent-package",
      version: 1,
      agent: {
        name: "Lesson package",
        description: "Not imported from the ability library.",
        kind: "lesson",
        hook: null,
        dataScopes: ["weak_all"],
        allowedTools: ["read_learning_data"],
        writebackPolicy: "none",
      },
      files: {
        "prompt.md": "Run a lesson.",
        "examples.json": [],
      },
    });

    expect(() => reviewAgentPackage(raw)).toThrow();
  });

  it("validates and summarizes store-ready packages", () => {
    const raw = JSON.stringify({
      format: "converloop.package",
      version: 1,
      package: {
        id: "com.example.interview-b1",
        version: "0.1.0",
        name: "B1 Interview Pack",
        description: "Practice interview answers and follow-up lessons.",
        tags: ["interview", "b1"],
      },
      items: [
        {
          type: "skill",
          id: "answer-observer",
          kind: "observer",
          hook: "conversation.observe",
          name: "Answer observer",
          description: "Finds vague answers.",
          prompt: "Watch for vague answers and suggest concrete rewrites.",
          dataScopes: ["profile", "weak_all"],
          allowedTools: ["read_learning_data"],
          writebackPolicy: "propose_review_signals",
        },
        {
          type: "lesson",
          id: "star-lesson",
          name: "STAR answer drill",
          description: "Practice STAR answers.",
          prompt: "Teach STAR interview answers through short drills.",
          dataScopes: ["profile", "weak_all"],
          allowedTools: ["read_learning_data"],
          writebackPolicy: "none",
        },
        {
          type: "course",
          id: "interview-course",
          title: "Interview course",
          goal: "Prepare for frontend interviews.",
          planMarkdown: "## Plan\nPractice answers, follow-ups, and questions.",
          lessons: [
            {
              id: "follow-up-lesson",
              name: "Follow-up questions",
              description: "Practice concise follow-ups.",
              prompt: "Run a follow-up question lesson.",
              dataScopes: ["profile"],
              allowedTools: ["read_learning_data"],
              writebackPolicy: "none",
            },
          ],
        },
      ],
    });

    expect(reviewAgentPackage(raw)).toMatchObject({
      name: "B1 Interview Pack",
      kind: "package",
      itemSummary: "1 skill(s) · 2 lesson(s) · 1 course item(s)",
      writes: "Can propose learning data write-backs (requires confirmation)",
    });
  });

  it("exports agents with over-long display fields as importable packages", async () => {
    // The create/edit forms don't limit lengths, so exports must clamp to the schema's
    // limits — otherwise the app produces packages its own importer rejects.
    const agent = lessonMeta({
      name: `Business email drill ${"x".repeat(200)}`,
      description: "A very detailed description. ".repeat(30),
    });

    const raw = JSON.stringify(buildAgentSharePackage(agent), null, 2);
    expect(reviewAgentPackage(raw)).toMatchObject({ lessonCount: 1 });

    const result = await importAgentPackage(raw);
    expect(result.lessonCount).toBe(1);
    expect(result.skippedCount).toBe(0);
    expect(mocks.createLearningAgent).toHaveBeenCalledTimes(1);
  });

  it("round-trips prompt, scopes and policy through export → import", async () => {
    const agent = lessonMeta({
      prompt: "Teach STAR interview answers.\n\nUse short drills.",
      dataScopes: ["profile", "weak_all"],
      writebackPolicy: "propose_review_signals",
    });

    const raw = JSON.stringify(buildAgentSharePackage(agent), null, 2);
    await importAgentPackage(raw);

    expect(mocks.createLearningAgent).toHaveBeenCalledTimes(1);
    expect(mocks.createLearningAgent.mock.calls[0][0]).toMatchObject({
      name: agent.name,
      description: agent.description,
      prompt: agent.prompt,
      kind: "lesson",
      dataScopes: ["profile", "weak_all"],
      writebackPolicy: "propose_review_signals",
    });
  });

  it("skips re-importing an identical already-installed item", async () => {
    const raw = JSON.stringify(buildAgentSharePackage(lessonMeta({})), null, 2);
    const pkg = JSON.parse(raw) as {
      package: { id: string };
      items: { id: string }[];
    };
    const contentHash = await sha256Hex(raw);
    mocks.listLearningAgentsFromPackage.mockResolvedValue([
      lessonMeta({
        id: "installed-copy",
        packageMeta: {
          format: "converloop.package",
          packageId: pkg.package.id,
          packageVersion: "0.1.0",
          packageItemId: pkg.items[0].id,
          contentHash,
          installedAt: 1,
        },
      }),
    ]);

    const result = await importAgentPackage(raw);
    expect(result.skippedCount).toBe(1);
    expect(result.lessonCount).toBe(0);
    expect(mocks.createLearningAgent).not.toHaveBeenCalled();
  });

  it("still imports when the same item id carries different content", async () => {
    const raw = JSON.stringify(buildAgentSharePackage(lessonMeta({})), null, 2);
    const pkg = JSON.parse(raw) as {
      package: { id: string };
      items: { id: string }[];
    };
    mocks.listLearningAgentsFromPackage.mockResolvedValue([
      lessonMeta({
        id: "installed-copy",
        packageMeta: {
          format: "converloop.package",
          packageId: pkg.package.id,
          packageVersion: "0.1.0",
          packageItemId: pkg.items[0].id,
          contentHash: "different-hash",
          installedAt: 1,
        },
      }),
    ]);

    const result = await importAgentPackage(raw);
    expect(result.skippedCount).toBe(0);
    expect(result.lessonCount).toBe(1);
  });

  it("links imported course lessons to the created project", async () => {
    const raw = JSON.stringify({
      format: "converloop.package",
      version: 1,
      package: {
        id: "com.example.interview",
        version: "0.1.0",
        name: "Interview pack",
        description: "Interview course.",
      },
      items: [
        {
          type: "course",
          id: "interview-course",
          title: "Interview course",
          goal: "Prepare for interviews.",
          planMarkdown: "## Plan",
          lessons: [
            {
              id: "lesson-a",
              name: "Lesson A",
              description: "First lesson.",
              prompt: "Teach lesson A.",
            },
            {
              id: "lesson-b",
              name: "Lesson B",
              description: "Second lesson.",
              prompt: "Teach lesson B.",
            },
          ],
        },
      ],
    });

    const result = await importAgentPackage(raw);
    expect(result.courseCount).toBe(1);
    expect(result.lessonCount).toBe(2);
    expect(mocks.setLearningProjectLessons).toHaveBeenCalledWith("project-1", [
      "agent-1",
      "agent-2",
    ]);
  });

  it("keeps old store-ready packages import-compatible", () => {
    const raw = JSON.stringify({
      format: "lang-agent.package",
      version: 1,
      package: {
        id: "com.example.legacy",
        version: "0.1.0",
        name: "Legacy Pack",
        description: "Uses the pre-rename format id.",
      },
      items: [
        {
          type: "lesson",
          id: "legacy-lesson",
          name: "Legacy lesson",
          description: "Still imports.",
          prompt: "Teach a short lesson.",
          dataScopes: ["profile"],
          allowedTools: ["read_learning_data"],
          writebackPolicy: "none",
        },
      ],
    });

    expect(reviewAgentPackage(raw)).toMatchObject({
      name: "Legacy Pack",
      kind: "package",
      lessonCount: 1,
    });
  });
});
