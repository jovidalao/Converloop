import {
  CopyIcon,
  PlusIcon,
  SaveIcon,
  StarIcon,
  Trash2Icon,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "@/i18n";
import { cn } from "@/lib/utils";
import {
  canDeletePersona,
  canDisablePersona,
  createPersonaAgent,
  deletePersonaAgent,
  duplicatePersonaAgent,
  ensureBuiltInPersonaAgents,
  getDefaultPersonaAgentId,
  listPersonaAgents,
  type PersonaAgentDraft,
  type PersonaAgentMeta,
  setDefaultPersonaAgentId,
  setPersonaAgentEnabled,
  updatePersonaAgent,
} from "../db/persona-agents";
import {
  defaultPersonaMemory,
  readPersonaMemory,
  writeUserPersonaMemory,
} from "../persona/memory";
import { EDGE_VOICES, MIMO_VOICES } from "../tts/config";
import { useConfirm } from "./confirm";
import { emptyPersonaDraft, personaDraftFromAgent } from "./persona-agent-form";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "./ui/select";
import { Switch } from "./ui/switch";
import { Textarea } from "./ui/textarea";

const GLOBAL_VOICE = "__global__";

function Field({
  label,
  children,
  className,
}: {
  label: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex min-w-0 flex-col gap-2", className)}>
      <span className="text-ui-meta font-medium text-ui-muted">{label}</span>
      {children}
    </div>
  );
}

export function PersonaAgentsSettings() {
  const { t } = useTranslation();
  const confirm = useConfirm();
  const [agents, setAgents] = useState<PersonaAgentMeta[]>([]);
  const [defaultId, setDefaultId] = useState("maya");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [draft, setDraft] = useState<PersonaAgentDraft>(emptyPersonaDraft);
  const [memory, setMemory] = useState(defaultPersonaMemory);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<string | null>(null);

  const selected = useMemo(
    () => agents.find((agent) => agent.id === selectedId) ?? null,
    [agents, selectedId],
  );

  async function reload(preferredId?: string) {
    await ensureBuiltInPersonaAgents();
    const [rows, nextDefault] = await Promise.all([
      listPersonaAgents({ includeDisabled: true }),
      getDefaultPersonaAgentId(),
    ]);
    setAgents(rows);
    setDefaultId(nextDefault);
    const nextId =
      preferredId && rows.some((row) => row.id === preferredId)
        ? preferredId
        : rows.some((row) => row.id === selectedId)
          ? selectedId
          : (rows[0]?.id ?? null);
    setSelectedId(nextId);
  }

  // biome-ignore lint/correctness/useExhaustiveDependencies: this is the one-time initial database load
  useEffect(() => {
    void reload().catch((error) =>
      setStatus(error instanceof Error ? error.message : String(error)),
    );
  }, []);

  useEffect(() => {
    if (creating) return;
    if (!selected) return;
    setDraft(personaDraftFromAgent(selected));
    setStatus(null);
    void readPersonaMemory(selected.id)
      .then(setMemory)
      .catch((error) =>
        setStatus(error instanceof Error ? error.message : String(error)),
      );
  }, [creating, selected]);

  function patch<K extends keyof PersonaAgentDraft>(
    key: K,
    value: PersonaAgentDraft[K],
  ) {
    setDraft((current) => ({ ...current, [key]: value }));
  }

  function startCreate() {
    setCreating(true);
    setSelectedId(null);
    setDraft(emptyPersonaDraft());
    setMemory(defaultPersonaMemory());
    setStatus(null);
  }

  async function save() {
    setBusy(true);
    setStatus(null);
    try {
      let id = selected?.id;
      if (creating) id = await createPersonaAgent(draft);
      else if (id) await updatePersonaAgent(id, draft);
      if (!id) return;
      await writeUserPersonaMemory(id, memory);
      setCreating(false);
      await reload(id);
      setStatus(t("settings.personas.saved"));
    } catch (error) {
      setStatus(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  }

  async function duplicate() {
    if (!selected) return;
    setBusy(true);
    try {
      const id = await duplicatePersonaAgent(selected.id);
      setCreating(false);
      await reload(id);
      setStatus(t("settings.personas.duplicated"));
    } catch (error) {
      setStatus(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  }

  async function makeDefault() {
    if (!selected) return;
    setBusy(true);
    try {
      if (selected.enabled !== 1) {
        await setPersonaAgentEnabled(selected.id, true);
      }
      await setDefaultPersonaAgentId(selected.id);
      await reload(selected.id);
      setStatus(t("settings.personas.defaultUpdated"));
    } catch (error) {
      setStatus(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  }

  async function toggleEnabled(enabled: boolean) {
    if (!selected) return;
    setBusy(true);
    try {
      await setPersonaAgentEnabled(selected.id, enabled);
      await reload(selected.id);
    } catch (error) {
      setStatus(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!selected) return;
    if (
      !(await confirm({
        title: t("settings.personas.deleteTitle", { name: selected.name }),
        description: t("settings.personas.deleteDescription"),
      }))
    )
      return;
    setBusy(true);
    try {
      await deletePersonaAgent(selected.id);
      setSelectedId(null);
      await reload();
      setStatus(t("settings.personas.deleted"));
    } catch (error) {
      setStatus(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  }

  const valid =
    draft.name.trim() &&
    draft.icon.trim() &&
    draft.description.trim() &&
    draft.prompt.trim();

  return (
    <section className="space-y-6">
      <div className="flex items-start justify-between gap-4 border-b border-border/70 pb-5">
        <div className="space-y-2">
          <h2 className="mt-0 text-ui-title font-semibold tracking-tight">
            {t("settings.personas.title")}
          </h2>
          <p className="m-0 max-w-2xl text-ui-body leading-relaxed text-ui-muted">
            {t("settings.personas.description")}
          </p>
        </div>
        <Button onClick={startCreate} disabled={busy}>
          <PlusIcon className="size-4" />
          {t("settings.personas.create")}
        </Button>
      </div>

      <div className="grid min-h-[36rem] gap-5 md:grid-cols-[15rem_minmax(0,1fr)]">
        <div className="space-y-1 rounded-xl border border-border/70 bg-muted/20 p-2">
          {agents.map((agent) => (
            <button
              key={agent.id}
              type="button"
              className={cn(
                "flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left transition-colors hover:bg-accent",
                selectedId === agent.id && !creating && "bg-accent",
                agent.enabled !== 1 && "opacity-55",
              )}
              onClick={() => {
                setCreating(false);
                setSelectedId(agent.id);
              }}
            >
              <span className="text-xl" aria-hidden>
                {agent.icon}
              </span>
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-1.5 truncate text-ui-body font-medium">
                  {agent.name}
                  {agent.id === defaultId && (
                    <span className="rounded-full bg-primary/10 px-1.5 py-0.5 text-[10px] text-primary">
                      {t("settings.personas.defaultBadge")}
                    </span>
                  )}
                </span>
                <span className="block truncate text-ui-caption text-ui-muted">
                  {agent.description}
                </span>
              </span>
            </button>
          ))}
        </div>

        {(creating || selected) && (
          <div className="min-w-0 space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="text-ui-subtitle font-semibold">
                  {creating
                    ? t("settings.personas.newTitle")
                    : `${selected?.icon} ${selected?.name}`}
                </div>
                {!creating && selected && (
                  <div className="mt-1 text-ui-caption text-ui-muted">
                    {selected.builtIn === 1
                      ? t("settings.personas.builtIn")
                      : t("settings.personas.custom")}
                  </div>
                )}
              </div>
              {!creating && selected && (
                <div className="flex flex-wrap items-center gap-2">
                  {selected.id !== defaultId && (
                    <Button variant="secondary" size="sm" onClick={makeDefault}>
                      <StarIcon className="size-3.5" />
                      {t("settings.personas.setDefault")}
                    </Button>
                  )}
                  <Button variant="secondary" size="sm" onClick={duplicate}>
                    <CopyIcon className="size-3.5" />
                    {t("common.copy")}
                  </Button>
                  {canDeletePersona(selected, defaultId) && (
                    <Button variant="ghost" size="sm" onClick={remove}>
                      <Trash2Icon className="size-3.5" />
                      {t("common.delete")}
                    </Button>
                  )}
                </div>
              )}
            </div>

            {!creating && selected && (
              <div className="flex items-center justify-between border-y border-border/70 py-3">
                <div>
                  <div className="text-ui-body font-medium">
                    {t("settings.personas.available")}
                  </div>
                  <div className="text-ui-caption text-ui-muted">
                    {t("settings.personas.availableHint")}
                  </div>
                </div>
                <Switch
                  checked={selected.enabled === 1}
                  disabled={!canDisablePersona(selected, defaultId) || busy}
                  onCheckedChange={(value) => void toggleEnabled(value)}
                />
              </div>
            )}

            <div className="grid gap-4 sm:grid-cols-[6rem_minmax(0,1fr)]">
              <Field label={t("settings.personas.icon")}>
                <Input
                  value={draft.icon}
                  maxLength={12}
                  onChange={(event) => patch("icon", event.target.value)}
                />
              </Field>
              <Field label={t("settings.personas.name")}>
                <Input
                  value={draft.name}
                  onChange={(event) => patch("name", event.target.value)}
                />
              </Field>
            </div>
            <Field label={t("settings.personas.introduction")}>
              <Input
                value={draft.description}
                onChange={(event) => patch("description", event.target.value)}
              />
            </Field>
            <Field label={t("settings.personas.prompt")}>
              <Textarea
                rows={5}
                className="resize-y leading-relaxed"
                value={draft.prompt}
                onChange={(event) => patch("prompt", event.target.value)}
              />
            </Field>

            <div className="grid gap-4 sm:grid-cols-3">
              <Field label={t("settings.personas.accent")}>
                <Input
                  value={draft.accent}
                  onChange={(event) => patch("accent", event.target.value)}
                />
              </Field>
              <Field label={t("settings.personas.register")}>
                <Select
                  value={draft.register}
                  onValueChange={(value) =>
                    patch("register", value as PersonaAgentDraft["register"])
                  }
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="casual">
                      {t("settings.personas.casual")}
                    </SelectItem>
                    <SelectItem value="neutral">
                      {t("settings.personas.neutral")}
                    </SelectItem>
                    <SelectItem value="formal">
                      {t("settings.personas.formal")}
                    </SelectItem>
                  </SelectContent>
                </Select>
              </Field>
              <Field label={t("settings.personas.pace")}>
                <Select
                  value={draft.conversationPace}
                  onValueChange={(value) =>
                    patch(
                      "conversationPace",
                      value as PersonaAgentDraft["conversationPace"],
                    )
                  }
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="relaxed">
                      {t("settings.personas.relaxed")}
                    </SelectItem>
                    <SelectItem value="balanced">
                      {t("settings.personas.balanced")}
                    </SelectItem>
                    <SelectItem value="brisk">
                      {t("settings.personas.brisk")}
                    </SelectItem>
                  </SelectContent>
                </Select>
              </Field>
            </div>

            <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_8rem]">
              <Field label={t("settings.personas.edgeVoice")}>
                <Select
                  value={draft.edgeVoice ?? GLOBAL_VOICE}
                  onValueChange={(value) =>
                    patch("edgeVoice", value === GLOBAL_VOICE ? null : value)
                  }
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={GLOBAL_VOICE}>
                      {t("settings.personas.globalVoice")}
                    </SelectItem>
                    {EDGE_VOICES.filter((voice) => voice.id !== "auto").map(
                      (voice) => (
                        <SelectItem key={voice.id} value={voice.id}>
                          {voice.label}
                        </SelectItem>
                      ),
                    )}
                  </SelectContent>
                </Select>
              </Field>
              <Field label={t("settings.personas.mimoVoice")}>
                <Select
                  value={draft.mimoVoice ?? GLOBAL_VOICE}
                  onValueChange={(value) =>
                    patch("mimoVoice", value === GLOBAL_VOICE ? null : value)
                  }
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={GLOBAL_VOICE}>
                      {t("settings.personas.globalVoice")}
                    </SelectItem>
                    {MIMO_VOICES.map((voice) => (
                      <SelectItem key={voice.id} value={voice.id}>
                        {voice.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
              <Field label={t("settings.personas.speechRate")}>
                <Input
                  type="number"
                  min={-50}
                  max={100}
                  value={draft.speechRate}
                  onChange={(event) =>
                    patch("speechRate", Number(event.target.value))
                  }
                />
              </Field>
            </div>

            <Field label={t("settings.personas.memory")}>
              <p className="m-0 text-ui-caption leading-relaxed text-ui-muted">
                {t("settings.personas.memoryHint")}
              </p>
              <Textarea
                rows={12}
                className="resize-y font-mono text-ui-caption leading-relaxed"
                value={memory}
                onChange={(event) => setMemory(event.target.value)}
              />
            </Field>

            <div className="flex items-center gap-3 border-t border-border/70 pt-4">
              <Button disabled={busy || !valid} onClick={() => void save()}>
                <SaveIcon className="size-4" />
                {busy ? t("common.loading") : t("common.save")}
              </Button>
              {creating && (
                <Button
                  variant="ghost"
                  onClick={() => {
                    setCreating(false);
                    void reload();
                  }}
                >
                  {t("common.cancel")}
                </Button>
              )}
              {status && (
                <span className="text-ui-body text-ui-muted" role="status">
                  {status}
                </span>
              )}
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
