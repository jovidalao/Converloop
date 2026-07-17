// Lightweight sanity check for learner-profile.md (pure logic, testable).
// Any failing check → discard the new result and keep the old MD.

export const REQUIRED_SECTIONS = [
  "## Learning goals",
  "## Practice preferences",
  "## Working on",
  "## Comfortable with",
  "## Avoids / rarely attempts",
  "## Recently introduced",
  "## Expression gaps",
] as const;

const LEGACY_LEARNING_SECTION: Record<string, string[]> = {
  "Learning goals": ["Learning goals"],
  "Practice preferences": ["Practice preferences", "AI preferences"],
  "Working on": ["Working on", "Current focus"],
  "Comfortable with": ["Comfortable with", "Strengths"],
  "Avoids / rarely attempts": ["Avoids / rarely attempts"],
  "Recently introduced": ["Recently introduced"],
  "Expression gaps": ["Expression gaps"],
};

function escapeRegex(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function extractSectionBlock(md: string, title: string): string {
  const match = new RegExp(`^##\\s+${escapeRegex(title)}\\s*$`, "m").exec(md);
  if (!match) return "";
  const start = match.index;
  const rest = md.slice(start + match[0].length);
  const next = /^##\s+.+?\s*$/m.exec(rest);
  return next
    ? md.slice(start, start + match[0].length + next.index)
    : md.slice(start);
}

function sectionBody(md: string, title: string): string {
  return extractSectionBlock(md, title)
    .replace(/^##\s+.+?\s*$/m, "")
    .trim();
}

/** Convert current and legacy profiles to the privacy-safe learning-only shape. */
export function learningOnlyProfile(
  md: string,
  fallbackHeader = "# Learner Profile",
): string {
  const header =
    md
      .split("\n")
      .map((line) => line.trim())
      .find((line) => /^#\s+Learner Profile\b/i.test(line)) ?? fallbackHeader;
  const blocks = REQUIRED_SECTIONS.map((required) => {
    const title = required.replace(/^##\s+/, "");
    const aliases = LEGACY_LEARNING_SECTION[title] ?? [title];
    const body = aliases
      .map((alias) => sectionBody(md, alias))
      .find((value) => value.length > 0);
    return `${required}\n${body ?? ""}`.trimEnd();
  });
  return `${header}\n\n${blocks.join("\n\n")}\n`;
}

function replaceOrInsertSection(
  md: string,
  title: string,
  block: string,
  beforeTitle?: string,
): string {
  const current = extractSectionBlock(md, title);
  if (current) return md.replace(current, block);
  if (beforeTitle) {
    const before = extractSectionBlock(md, beforeTitle);
    if (before) return md.replace(before, `${block}${before}`);
  }
  return `${md.trimEnd()}\n\n${block}`;
}

/** LLMs often silently adjust user-customized sections; before writing, forcibly restore the old blocks to prevent the full update from being rejected by sanity. */
export function applyPreservedUserSections(
  oldMd: string,
  newMd: string,
): string {
  let next = newMd;
  for (const title of ["Learning goals", "Practice preferences"]) {
    const preserved = extractSectionBlock(oldMd, title);
    if (!preserved) continue;
    next = replaceOrInsertSection(next, title, preserved, "Working on");
  }
  return next;
}

/** @deprecated Use applyPreservedUserSections. */
export function applyPreservedMyNotes(oldMd: string, newMd: string): string {
  return applyPreservedUserSections(oldMd, newMd);
}

export interface SanityResult {
  ok: boolean;
  reason?: string;
}

// The full profile goes into the conversation prompt every turn. If the maintainer agent ignores the "≤6 bullets per section" rule and inflates it,
// that directly raises latency and cost on the hot path. A hard length cap is the backstop: a normal 7-section profile is well below this limit;
// hitting the cap means the agent ran wild — discard the result and keep the old profile.
const MAX_PROFILE_CHARS = 8000;

export function sanityCheck(oldMd: string, newMd: string): SanityResult {
  for (const header of REQUIRED_SECTIONS) {
    if (!newMd.includes(header)) {
      return { ok: false, reason: `Missing required section: ${header}` };
    }
  }
  const actualSections = [...newMd.matchAll(/^##\s+(.+?)\s*$/gm)].map(
    (match) => `## ${match[1]}`,
  );
  if (
    actualSections.length !== REQUIRED_SECTIONS.length ||
    actualSections.some(
      (section, index) => section !== REQUIRED_SECTIONS[index],
    )
  ) {
    return {
      ok: false,
      reason: "Profile contains unknown or reordered sections",
    };
  }
  for (const title of ["Learning goals", "Practice preferences"]) {
    const oldBlock = extractSectionBlock(oldMd, title);
    if (oldBlock && extractSectionBlock(newMd, title) !== oldBlock) {
      return {
        ok: false,
        reason: `## ${title} was modified (must be preserved verbatim)`,
      };
    }
  }
  if (oldMd.length > 0 && newMd.length < oldMd.length * 0.3) {
    return {
      ok: false,
      reason: "Abnormal length collapse (content may have been lost)",
    };
  }
  if (newMd.length > MAX_PROFILE_CHARS) {
    return {
      ok: false,
      reason: `Profile too long (${newMd.length} chars, limit ${MAX_PROFILE_CHARS}) — agent may not have controlled bullet count`,
    };
  }
  return { ok: true };
}
