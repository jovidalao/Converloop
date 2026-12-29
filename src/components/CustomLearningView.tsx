import {
  ArrowRightIcon,
  BookOpenCheckIcon,
  CheckIcon,
  ClipboardCopyIcon,
  CopyPlusIcon,
  GraduationCapIcon,
  HistoryIcon,
  type LucideIcon,
  PencilIcon,
  PlusIcon,
  Trash2Icon,
} from "lucide-react";
import { type ReactNode, useCallback, useEffect, useState } from "react";
import { useTranslation } from "@/i18n";
import type { MasteryLessonTarget } from "@/lib/mastery-lesson";
import { useFocusTarget } from "@/lib/use-focus-target";
import {
  deleteLearningAgent,
  type LearningAgentDraft,
  type LearningAgentMeta,
  listLearningAgents,
  updateLearningAgent,
} from "../db/learning-agents";
import { ABILITY_GROUPS } from "../drills/abilities";
import { buildTrainingPackage } from "../drills/package";
import type { Scene } from "../drills/scenes";
import {
  createDrill,
  deleteDrill,
  duplicateDrill,
  getDrill,
  updateDrill,
} from "../drills/store";
import type { DrillDefinition, DrillSummary } from "../drills/types";
import { useConfirm } from "./confirm";
import { DrillDocumentDialog } from "./DrillDocumentDialog";
import { DrillIcon } from "./drill-icons";
import { LearningAgentEditDialog } from "./LearningAgentEditDialog";
import { lessonDisplay } from "./lesson-display";
import { SceneShelf } from "./SceneShelf";
import { formatRelativeTime } from "./Sidebar";
import { Button } from "./ui/button";

interface CustomLearningViewProps {
  /** Training modes (drills): built-ins + custom, already localized for display. */
  drills: DrillSummary[];
  /** The training conversation used last in the current language. */
  recent?: { id: string; title: string; updatedAt: number };
  onResume: (id: string) => void;
  /** Open a lesson's start page. */
  onStartLesson: (agentId: string) => void;
  onStartMasteryLesson: (target: MasteryLessonTarget) => void;
  /** A scene picked in search, shown once. */
  scenePreview: Scene | null;
  onScenePreviewed: () => void;
  /** Open a drill's start page. */
  onStartScene: (scene: Scene) => void;
  onStartDrill: (drill: DrillSummary) => void;
  /** Open the create / manage page (project generator, NL creation, import / export). */
  onOpenCreate: () => void;
  /** Refresh the app-level lesson list (command palette) after an edit / delete here. */
  onRefresh: () => Promise<void>;
  /** Refresh the app-level drill list after create / edit / duplicate / delete here. */
  onRefreshDrills: () => Promise<void>;
}

interface RowAction {
  label: string;
  icon: LucideIcon;
  onClick: () => void;
}

/** One practice to start, with its own actions beside it. */
function PracticeRow({
  icon,
  name,
  description,
  meta,
  onStart,
  actions = [],
}: {
  icon: ReactNode;
  name: string;
  description?: string;
  meta?: string;
  onStart: () => void;
  actions?: RowAction[];
}) {
  return (
    <div className="practice-row">
      <button type="button" className="practice-row-main" onClick={onStart}>
        {icon}
        <span className="min-w-0 flex-1">
          <span className="block truncate font-medium text-foreground">
            {name}
          </span>
          {description && (
            <span className="mt-0.5 line-clamp-2 text-ui-caption leading-relaxed text-ui-muted">
              {description}
            </span>
          )}
        </span>
        {meta && (
          <span className="shrink-0 text-ui-caption text-ui-muted">{meta}</span>
        )}
      </button>
      {actions.length > 0 && (
        <span className="practice-row-actions">
          {actions.map(({ label, icon: Icon, onClick }) => (
            <button
              key={label}
              type="button"
              className="rounded-md p-1.5 text-ui-muted hover:bg-accent hover:text-foreground"
              title={label}
              aria-label={label}
              onClick={onClick}
            >
              <Icon className="size-3.5" />
            </button>
          ))}
        </span>
      )}
    </div>
  );
}

// Training center: carry on, start from a scene, train one ability, or use your own material.
export function CustomLearningView({
  drills,
  recent,
  onResume,
  onStartLesson,
  onStartMasteryLesson,
  onStartScene,
  scenePreview,
  onScenePreviewed,
  onStartDrill,
  onOpenCreate,
  onRefresh,
  onRefreshDrills,
}: CustomLearningViewProps) {
  const { locale, t } = useTranslation();
  const confirm = useConfirm();
  const focusTarget = useFocusTarget();
  const [lessons, setLessons] = useState<LearningAgentMeta[]>([]);
  const [editingId, setEditingId] = useState<string | null>(null);
  // Drill dialogs: "create" opens the blank document dialog; editing holds the loaded custom drill.
  const [creatingDrill, setCreatingDrill] = useState(false);
  const [editingDrill, setEditingDrill] = useState<{
    id: string;
    sourceMd: string;
  } | null>(null);
  // Card id whose document was just copied — flips that card's export icon to a check for a moment.
  const [exportedDrillId, setExportedDrillId] = useState<string | null>(null);

  const reload = useCallback(() => listLearningAgents().then(setLessons), []);

  useEffect(() => {
    void reload();
  }, [reload]);

  const editing = lessons.find((l) => l.id === editingId) ?? null;

  async function saveLesson(id: string, patch: Partial<LearningAgentDraft>) {
    await updateLearningAgent(id, patch);
    await reload();
    await onRefresh();
    setEditingId(null);
  }

  async function saveNewDrill(sourceMd: string, def: DrillDefinition) {
    await createDrill(sourceMd, def);
    await onRefreshDrills();
    setCreatingDrill(false);
  }

  async function saveDrillEdit(sourceMd: string, def: DrillDefinition) {
    if (!editingDrill) return;
    await updateDrill(editingDrill.id, sourceMd, def);
    await onRefreshDrills();
    setEditingDrill(null);
  }

  async function duplicateDrillById(id: string) {
    const record = await getDrill(id);
    if (!record) return;
    await duplicateDrill(record);
    await onRefreshDrills();
  }

  async function exportDrill(id: string) {
    const record = await getDrill(id);
    if (!record) return;
    await navigator.clipboard.writeText(buildTrainingPackage(record));
    setExportedDrillId(id);
    window.setTimeout(
      () => setExportedDrillId((cur) => (cur === id ? null : cur)),
      2500,
    );
  }

  async function openDrillEditor(id: string) {
    const record = await getDrill(id);
    if (!record) return;
    setEditingDrill({ id: record.id, sourceMd: record.sourceMd });
  }

  async function removeDrill(drill: DrillSummary) {
    if (drill.builtIn) return;
    if (
      !(await confirm({
        title: t("customLearning.deleteDrillTitle", { name: drill.name }),
        description: t("customLearning.deleteDrillDescription"),
      }))
    )
      return;
    await deleteDrill(drill.id);
    await onRefreshDrills();
  }

  async function removeLesson(lesson: LearningAgentMeta) {
    if (lesson.builtIn) return;
    if (
      !(await confirm({
        title: t("sidebar.deleteLessonTitle", { name: lesson.name }),
        description: t("sidebar.deleteLessonDescription"),
      }))
    )
      return;
    await deleteLearningAgent(lesson.id);
    await reload();
    await onRefresh();
  }

  function drillRow(drill: DrillSummary) {
    const copy: RowAction = {
      label: t("customLearning.exportDrill"),
      icon: exportedDrillId === drill.id ? CheckIcon : ClipboardCopyIcon,
      onClick: () => void exportDrill(drill.id),
    };
    return (
      <PracticeRow
        key={drill.id}
        icon={<DrillIcon name={drill.icon} className="size-4 shrink-0" />}
        name={drill.name}
        description={drill.description}
        onStart={() => onStartDrill(drill)}
        actions={
          drill.builtIn
            ? [
                {
                  label: t("customLearning.duplicateDrill"),
                  icon: CopyPlusIcon,
                  onClick: () => void duplicateDrillById(drill.id),
                },
                copy,
              ]
            : [
                {
                  label: t("common.edit"),
                  icon: PencilIcon,
                  onClick: () => void openDrillEditor(drill.id),
                },
                copy,
                {
                  label: t("common.delete"),
                  icon: Trash2Icon,
                  onClick: () => void removeDrill(drill),
                },
              ]
        }
      />
    );
  }

  function lessonRow(lesson: LearningAgentMeta) {
    const display = lessonDisplay(lesson, t);
    return (
      <PracticeRow
        key={lesson.id}
        icon={<BookOpenCheckIcon className="size-4 shrink-0" />}
        name={display.name}
        description={display.description}
        onStart={() => onStartLesson(lesson.id)}
        actions={
          lesson.builtIn
            ? []
            : [
                {
                  label: t("common.edit"),
                  icon: PencilIcon,
                  onClick: () => setEditingId(lesson.id),
                },
                {
                  label: t("common.delete"),
                  icon: Trash2Icon,
                  onClick: () => void removeLesson(lesson),
                },
              ]
        }
      />
    );
  }

  const row = (id: string) => {
    const drill = drills.find((d) => d.id === id);
    const lesson = lessons.find((l) => l.id === id);
    return drill ? drillRow(drill) : lesson ? lessonRow(lesson) : null;
  };
  // Anything without an ability, including a built-in added later, still shows up here.
  const filed = new Set<string>(ABILITY_GROUPS.flatMap((group) => group.ids));
  const mine = [
    ...drills.filter((d) => !filed.has(d.id)).map(drillRow),
    ...lessons.filter((l) => !filed.has(l.id)).map(lessonRow),
  ];

  return (
    <div className="flex h-full flex-col overflow-y-auto px-6 pt-3 pb-10">
      <div className="mx-auto flex w-full max-w-4xl flex-col gap-8">
        {(recent || focusTarget) && (
          <section>
            <h2 className="mb-1.5 font-semibold">
              {t("customLearning.continue")}
            </h2>
            <div>
              {recent && (
                <PracticeRow
                  icon={<HistoryIcon className="size-4 shrink-0" />}
                  name={recent.title}
                  meta={formatRelativeTime(recent.updatedAt, locale)}
                  onStart={() => onResume(recent.id)}
                />
              )}
              {focusTarget && (
                <PracticeRow
                  icon={<GraduationCapIcon className="size-4 shrink-0" />}
                  name={t("customLearning.again", { name: focusTarget.label })}
                  description={focusTarget.example}
                  onStart={() => onStartMasteryLesson(focusTarget)}
                />
              )}
            </div>
          </section>
        )}

        <SceneShelf
          busy={false}
          onStart={onStartScene}
          preview={scenePreview}
          onPreviewed={onScenePreviewed}
        />

        <section>
          <h2 className="mb-3 font-semibold">
            {t("customLearning.abilities")}
          </h2>
          <div className="grid gap-x-8 gap-y-6 sm:grid-cols-2">
            {ABILITY_GROUPS.map((group) => (
              <div key={group.key}>
                <h3 className="mb-1 text-ui-caption font-medium text-ui-muted">
                  {t(`customLearning.${group.key}`)}
                </h3>
                <div>{group.ids.map(row)}</div>
              </div>
            ))}
          </div>
        </section>

        <section>
          <div className="mb-1.5 flex items-center gap-1">
            <h2 className="mr-auto font-semibold">
              {t("customLearning.mine")}
            </h2>
            <Button
              variant="ghost"
              size="sm"
              className="text-ui-muted"
              onClick={() => setCreatingDrill(true)}
            >
              <PlusIcon size={15} />
              {t("customLearning.newDrill")}
            </Button>
            <Button
              variant="ghost"
              size="sm"
              className="-mr-2 text-ui-muted"
              onClick={onOpenCreate}
            >
              {t("customLearning.manage")}
              <ArrowRightIcon size={15} />
            </Button>
          </div>
          {mine.length > 0 ? (
            <div className="grid gap-x-8 sm:grid-cols-2">{mine}</div>
          ) : (
            <p className="m-0 text-ui-body text-ui-muted">
              {t("customLearning.empty")}
            </p>
          )}
        </section>
      </div>

      {editing && (
        <LearningAgentEditDialog
          agent={editing}
          onSave={(patch) => void saveLesson(editing.id, patch)}
          onCancel={() => setEditingId(null)}
        />
      )}
      {creatingDrill && (
        <DrillDocumentDialog
          mode="create"
          onSave={saveNewDrill}
          onCancel={() => setCreatingDrill(false)}
        />
      )}
      {editingDrill && (
        <DrillDocumentDialog
          mode="edit"
          initialMd={editingDrill.sourceMd}
          onSave={saveDrillEdit}
          onCancel={() => setEditingDrill(null)}
        />
      )}
    </div>
  );
}
