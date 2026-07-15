import type { PersonaAgentDraft, PersonaAgentMeta } from "../db/persona-agents";

export function emptyPersonaDraft(): PersonaAgentDraft {
  return {
    name: "",
    icon: "🙂",
    description: "",
    prompt: "",
    accent: "",
    register: "casual",
    conversationPace: "balanced",
    edgeVoice: null,
    mimoVoice: null,
    speechRate: 0,
  };
}

export function personaDraftFromAgent(
  persona: PersonaAgentMeta,
): PersonaAgentDraft {
  return {
    name: persona.name,
    icon: persona.icon,
    description: persona.description,
    prompt: persona.prompt,
    accent: persona.accent,
    register: persona.register,
    conversationPace: persona.conversationPace,
    edgeVoice: persona.edgeVoice,
    mimoVoice: persona.mimoVoice,
    speechRate: persona.speechRate,
  };
}
