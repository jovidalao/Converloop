import { SparklesIcon } from "lucide-react";
import type { TFunction } from "@/i18n";
import { useTranslation } from "@/i18n";
import type {
  PreferenceScope,
  ProfilePreferences,
} from "../profile/preferences";
import { Button } from "./ui/button";
import { Textarea } from "./ui/textarea";

const PREFERENCE_SCOPES: PreferenceScope[] = [
  "global",
  "conversation",
  "tutor",
  "learning",
  "reading",
];

function preferenceScopeLabel(
  scope: PreferenceScope,
  t: ReturnType<typeof useTranslation>["t"],
): string {
  return t(`profile.preferenceScope.${scope}` as Parameters<TFunction>[0]);
}

// Free-form "tell the AI how to behave" panel: a single natural-language box that
// an AI classifier routes into per-module scopes, plus manual fine-tuning per
// module. Presentational only — state/persistence live in the host (ProfileView
// or the Settings → Conversation settings section).
export function PreferencesPanel({
  preferences,
  smartDraft,
  smartBusy,
  variant = "card",
  onSmartDraftChange,
  onSmartApply,
  onScopeChange,
  onScopeBlur,
}: {
  preferences: ProfilePreferences;
  smartDraft: string;
  smartBusy: boolean;
  variant?: "card" | "plain";
  onSmartDraftChange: (value: string) => void;
  onSmartApply: () => void;
  onScopeChange: (scope: PreferenceScope, value: string) => void;
  onScopeBlur: () => void;
}) {
  const { t } = useTranslation();
  return (
    <section
      className={variant === "card" ? "rounded-xl bg-muted/15 p-5" : undefined}
    >
      <div className="mb-5 flex items-start gap-3">
        <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary">
          <SparklesIcon size={15} />
        </span>
        <div className="min-w-0">
          <h3 className="m-0 text-ui-subtitle font-semibold tracking-tight">
            {t("profile.aiCustomTitle")}
          </h3>
          <p className="m-0 mt-1 max-w-2xl text-ui-body leading-relaxed text-ui-muted">
            {t("profile.aiCustomDesc")}
          </p>
          <span className="mt-1.5 block text-ui-caption text-primary">
            {t("profile.aiPreferenceBadge")}
          </span>
        </div>
      </div>

      <div className="overflow-hidden rounded-xl bg-muted/25 transition-colors focus-within:bg-muted/35">
        <Textarea
          aria-label={t("profile.aiCustomAriaLabel")}
          className="min-h-28 resize-y rounded-none border-0 bg-transparent px-4 pt-3.5 pb-2 text-ui-body leading-relaxed shadow-none focus-visible:border-transparent focus-visible:ring-0"
          value={smartDraft}
          onChange={(e) => onSmartDraftChange(e.target.value)}
          placeholder={t("profile.smartDraftPlaceholder")}
        />
        <div className="flex justify-end px-3 pb-3">
          <Button
            type="button"
            onClick={onSmartApply}
            disabled={smartBusy || !smartDraft.trim()}
            size="sm"
            className="rounded-full px-3.5 shadow-none"
          >
            <SparklesIcon size={15} />
            {smartBusy
              ? t("profile.aiClassifying")
              : t("profile.aiClassifySave")}
          </Button>
        </div>
      </div>

      <details className="group mt-5">
        <summary className="cursor-pointer text-ui-body font-medium text-ui-muted transition-colors hover:text-foreground">
          {t("profile.finetuneByModule")}
        </summary>
        <div className="mt-3 divide-y divide-border/50">
          {PREFERENCE_SCOPES.map((scope) => (
            <div key={scope} className="py-3 first:pt-1">
              <span className="text-ui-caption font-medium text-ui-muted">
                {preferenceScopeLabel(scope, t)}
              </span>
              <Textarea
                aria-label={preferenceScopeLabel(scope, t)}
                className="mt-1 min-h-16 resize-y rounded-lg border-0 bg-transparent px-2 py-2 text-ui-body leading-relaxed shadow-none transition-colors hover:bg-muted/20 focus-visible:border-transparent focus-visible:bg-muted/30 focus-visible:ring-0"
                value={preferences[scope]}
                onChange={(e) => onScopeChange(scope, e.target.value)}
                onBlur={onScopeBlur}
                placeholder={t(
                  `profile.pref${scope.charAt(0).toUpperCase()}${scope.slice(1)}Placeholder` as Parameters<TFunction>[0],
                )}
              />
            </div>
          ))}
        </div>
      </details>
    </section>
  );
}
