import { describe, expect, it } from "vitest";
import { type ImportedMaterial, materialProjectRequest } from "./import";

describe("material project request", () => {
  it("grounds text projects in the supplied source and asks for transfer", () => {
    const material: ImportedMaterial = {
      kind: "text",
      name: "meeting-notes.md",
      text: "We decided to delay the launch.",
    };
    const prompt = materialProjectRequest({
      material,
      userTask: "Help me explain this decision to a client.",
    });
    expect(prompt).toContain("We decided to delay the launch.");
    expect(prompt).toContain("different-context transfer task");
  });

  it("does not claim image understanding and uses the learner description", () => {
    const material: ImportedMaterial = {
      kind: "image",
      name: "error-dialog.png",
      previewUrl: "blob:test",
      text: "",
    };
    const prompt = materialProjectRequest({
      material,
      userTask: "It shows a payment failure dialog.",
    });
    expect(prompt).toContain("cannot inspect image pixels");
    expect(prompt).toContain("payment failure dialog");
  });
});
