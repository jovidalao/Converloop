import { invoke } from "@tauri-apps/api/core";

export type ImportedMaterial =
  | {
      kind: "text";
      name: string;
      text: string;
    }
  | {
      kind: "image";
      name: string;
      previewUrl: string;
      text: "";
    };

const MAX_TEXT_CHARS = 24_000;

function truncate(text: string): string {
  const clean = text.replace(/\0/g, "").trim();
  return clean.length > MAX_TEXT_CHARS
    ? `${clean.slice(0, MAX_TEXT_CHARS)}\n\n[Material truncated by Converloop]`
    : clean;
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

export async function importLearningMaterial(
  file: File,
): Promise<ImportedMaterial> {
  if (file.type.startsWith("image/")) {
    return {
      kind: "image",
      name: file.name,
      previewUrl: URL.createObjectURL(file),
      text: "",
    };
  }
  if (
    file.type === "application/pdf" ||
    file.name.toLowerCase().endsWith(".pdf")
  ) {
    const text = await invoke<string>("extract_pdf_text", {
      contentBase64: arrayBufferToBase64(await file.arrayBuffer()),
    });
    return { kind: "text", name: file.name, text: truncate(text) };
  }
  return { kind: "text", name: file.name, text: truncate(await file.text()) };
}

export function materialProjectRequest(input: {
  material: ImportedMaterial;
  userTask: string;
}): string {
  const task = input.userTask.trim();
  if (input.material.kind === "image") {
    return `Create a real-task language learning project based on this desktop image/screenshot: ${input.material.name}.
The current provider interface cannot inspect image pixels, so use ONLY the learner's description below; do not invent image contents.

Learner description / task:
${task}`;
  }
  return `Create a real-task language learning project using this source material.
Design a baseline attempt, targeted practice, and a different-context transfer task. Ask the learner to summarize, explain, respond to, or mediate the material rather than merely reread it.

Material: ${input.material.name}
Learner task: ${task || "Help me understand and actively use this material in the target language."}

=== SOURCE MATERIAL ===
${input.material.text}`;
}
