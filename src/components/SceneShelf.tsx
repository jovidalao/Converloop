import { ArrowRightIcon, BookmarkIcon, XIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { getAppState, setAppState } from "../db/app-state";
import {
  SAVED_SCENES,
  type Scene,
  savedSceneIds,
  scenes,
} from "../drills/scenes";
import { useTranslation } from "../i18n";
import { Button } from "./ui/button";

export function SceneShelf({
  busy,
  onStart,
  recent,
  onResume,
}: {
  busy: boolean;
  onStart: (scene: Scene) => void;
  recent?: { id: string; title: string };
  onResume?: (id: string) => void;
}) {
  const { locale, t } = useTranslation();
  const lang = locale.startsWith("zh") ? "zh" : "en";
  const modal = useRef<HTMLDialogElement>(null);
  const [custom, setCustom] = useState({
    setting: "",
    you: "",
    partner: "",
    goal: "",
  });
  const [selected, select] = useState<Scene>();
  const [saved, setSaved] = useState<Set<string>>();
  const [failed, fail] = useState(false);
  const [saving, save] = useState(false);
  const [category, filter] = useState("daily");
  useEffect(() => {
    void getAppState(SAVED_SCENES)
      .then(savedSceneIds)
      .then(setSaved)
      .catch(() => fail(true));
  }, []);
  async function toggle(scene: Scene) {
    if (!saved || saving) return;
    const next = new Set(saved);
    if (next.has(scene.id)) next.delete(scene.id);
    else next.add(scene.id);
    save(true);
    try {
      await setAppState(SAVED_SCENES, JSON.stringify([...next]));
      setSaved(next);
      fail(false);
    } catch {
      fail(true);
    } finally {
      save(false);
    }
  }
  const categories = [
    "saved",
    "custom",
    "daily",
    "dining",
    "travel",
    "work",
    "campus",
    "social",
    "feelings",
    "life",
    "ideas",
  ] as const;
  const featured = [
    ...scenes.filter((s) => saved?.has(s.id)),
    ...["daily", "work", "travel"].flatMap((category) =>
      scenes.filter((scene) => scene.category === category).slice(0, 1),
    ),
  ];
  const shown = selected
    ? [selected]
    : scenes.filter((s) =>
        category === "saved" ? saved?.has(s.id) : s.category === category,
      );
  function tile(s: Scene, featuredTile = false) {
    return (
      <button
        type="button"
        key={s.id}
        disabled={busy}
        className="scene-tile"
        data-category={s.category}
        onClick={() => {
          select(s);
          if (!modal.current?.open) modal.current?.showModal();
        }}
      >
        <span className="text-2xl" aria-hidden>
          {s.emoji}
        </span>
        <span>{s.title[lang]}</span>
        {featuredTile && (
          <span className="text-ui-caption font-normal leading-relaxed opacity-75 line-clamp-3">
            {s.goal[lang]}
          </span>
        )}
      </button>
    );
  }
  return (
    <section className="flex flex-col gap-3">
      {recent && onResume && (
        <button
          type="button"
          disabled={busy}
          className="flex items-center gap-3 rounded-xl bg-muted/60 px-4 py-3 hover:bg-muted"
          onClick={() => onResume(recent.id)}
        >
          <span className="text-ui-muted">{t("scene.resume")}</span>
          <strong className="truncate">{recent.title}</strong>
          <ArrowRightIcon className="ml-auto size-4 shrink-0" />
        </button>
      )}
      <div className="flex items-center justify-between">
        <h2 className="font-semibold">{t("scene.library")}</h2>
        <Button
          variant="ghost"
          size="sm"
          onClick={() => {
            select(undefined);
            modal.current?.showModal();
          }}
        >
          {t("scene.all")} <ArrowRightIcon className="size-4" />
        </Button>
      </div>
      <div className="scene-grid">
        {[...new Set(featured)].slice(0, 3).map((s) => tile(s, true))}
      </div>
      <dialog
        className="scene-dialog"
        ref={modal}
        aria-label={t("scene.library")}
      >
        <div className="flex items-center gap-2 mb-4">
          {selected && (
            <Button variant="ghost" size="sm" onClick={() => select(undefined)}>
              {t("common.back")}
            </Button>
          )}
          <h2 className="font-semibold">{t("scene.library")}</h2>
          <Button
            className="ml-auto"
            variant="ghost"
            size="icon"
            aria-label={t("common.close")}
            onClick={() => modal.current?.close()}
          >
            <XIcon className="size-4" />
          </Button>
        </div>
        {failed && <p role="alert">{t("scene.saveError")}</p>}
        {selected ? (
          <div className="flex flex-col gap-4">
            <h3 className="text-xl font-semibold">
              {selected.emoji} {selected.title[lang]}
            </h3>
            <p>{selected.setting[lang]}</p>
            <dl className="grid grid-cols-[auto_1fr] gap-3">
              {(["you", "partner", "goal"] as const).map((key) => (
                <div key={key} className="contents">
                  <dt className="text-ui-muted">{t(`scene.${key}`)}</dt>
                  <dd>{selected[key][lang]}</dd>
                </div>
              ))}
            </dl>
            <div className="flex justify-between gap-3 mt-3">
              <Button
                variant="outline"
                disabled={!saved || saving}
                aria-pressed={saved?.has(selected.id) ?? false}
                onClick={() => void toggle(selected)}
              >
                <BookmarkIcon
                  className="size-4"
                  fill={saved?.has(selected.id) ? "currentColor" : "none"}
                />
                {t(saved?.has(selected.id) ? "scene.saved" : "scene.save")}
              </Button>
              <Button
                disabled={busy}
                onClick={() => {
                  modal.current?.close();
                  onStart(selected);
                }}
              >
                {t("scene.start")} <ArrowRightIcon className="size-4" />
              </Button>
            </div>
          </div>
        ) : (
          <>
            <div className="flex flex-wrap gap-1.5 mb-5">
              {categories.map((key) => (
                <Button
                  key={key}
                  size="sm"
                  variant={category === key ? "default" : "ghost"}
                  aria-pressed={category === key}
                  onClick={() => filter(key)}
                >
                  {key === "custom" ? t("book.custom") : t(`scene.${key}`)}
                </Button>
              ))}
            </div>
            {category === "custom" ? (
              <form
                className="grid gap-4"
                onSubmit={(event) => {
                  event.preventDefault();
                  if (Object.values(custom).some((v) => !v.trim())) return;
                  const both = (v: string) => ({ en: v.trim(), zh: v.trim() });
                  modal.current?.close();
                  onStart({
                    id: "custom",
                    category: "custom",
                    emoji: "🎭",
                    title: both(custom.setting.slice(0, 56)),
                    setting: both(custom.setting),
                    you: both(custom.you),
                    partner: both(custom.partner),
                    goal: both(custom.goal),
                  });
                }}
              >
                {(["setting", "you", "partner", "goal"] as const).map((key) => (
                  <label key={key} className="grid gap-1 text-ui-body">
                    {key === "setting" ? t("book.setting") : t(`scene.${key}`)}
                    <input
                      className="rounded-xl bg-muted p-3"
                      required
                      maxLength={300}
                      value={custom[key]}
                      onChange={(e) =>
                        setCustom({ ...custom, [key]: e.target.value })
                      }
                    />
                  </label>
                ))}
                <Button
                  type="submit"
                  disabled={
                    busy || Object.values(custom).some((v) => !v.trim())
                  }
                >
                  {t("scene.start")}
                </Button>
              </form>
            ) : (
              <div className="scene-grid">{shown.map((s) => tile(s))}</div>
            )}
            {category !== "custom" && !shown.length && (
              <p className="text-ui-muted">{t("scene.empty")}</p>
            )}
          </>
        )}
      </dialog>
    </section>
  );
}
