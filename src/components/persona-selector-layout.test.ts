import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

function source(path: string): string {
  return readFileSync(new URL(path, import.meta.url), "utf8");
}

describe("compact persona selector layout", () => {
  it("keeps the only chat persona control immediately before the model selector", () => {
    const chatView = source("./ChatView.tsx");
    const footer = chatView.slice(
      chatView.indexOf('className="flex min-h-11 items-end gap-2'),
    );

    expect(chatView.match(/<PersonaChatSelector/g)).toHaveLength(1);
    expect(footer.indexOf("<PersonaChatSelector")).toBeGreaterThanOrEqual(0);
    expect(footer.indexOf("<PersonaChatSelector")).toBeLessThan(
      footer.indexOf("<Select"),
    );
    expect(chatView).not.toContain("<PersonaConversationHeader");
  });

  it("does not reserve new-chat or composer rows for persona controls", () => {
    const chatView = source("./ChatView.tsx");
    const newChat = source("./NewChatStartScreen.tsx");

    expect(newChat).not.toContain("personaPicker");
    expect(newChat).not.toContain("groupPicking");
    expect(chatView).not.toContain("mentionPersonas.map");
  });

  it("does not render persona identity above every AI reply", () => {
    const turns = source("./chat/turns.tsx");
    const partnerReply = turns.slice(
      turns.indexOf("export const PartnerReply"),
      turns.indexOf("// One user turn"),
    );

    expect(partnerReply).not.toContain("{persona.icon}");
    expect(partnerReply).not.toContain("{persona.name}");
    expect(partnerReply).toContain("speechProfile={persona}");
  });
});
