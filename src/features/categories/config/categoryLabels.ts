/**
 * LAYER: runtime config — display label resolution.
 *
 * Responsibility: alias/display name resolution for UI rendering.
 * - Maps preset stable IDs → localized display names (en/ru).
 * - Used by UI components (CategoryRow, FolderSection) and resolveCategory.
 *
 * ── Architectural decision on label ownership ─────────────────────────────
 * CATEGORY_ALIAS_MAP is intentionally preset-derived, built once at module
 * initialization from FOLDER_BLUEPRINTS + CATEGORY_BLUEPRINTS.
 *
 * Rationale:
 * - Labels are immutable constants tied to stable preset IDs.
 * - Duplicating them as independent runtime config would mean two sources of
 *   truth for the same strings, with no runtime benefit.
 * - The map is computed once and never re-evaluated — no runtime coupling.
 * - The user's own category.name always wins (see categoryName): the map only
 *   supplies the translation of a name that was never changed.
 *
 * This is "preset-derived static runtime config" by intentional design.
 * ─────────────────────────────────────────────────────────────────────────
 *
 * NOT responsible for: library/onboarding config, seeding, blueprint data.
 */
import {
  FOLDER_BLUEPRINTS,
  CATEGORY_BLUEPRINTS,
} from '../preset/categoryPresets';
import { makeT } from '@/shared/utils/makeT';

/**
 * Flat map: preset stable slug → { name, ru }.
 * Built once at module load — no per-render cost.
 * Covers both folder IDs and category IDs stored in Firestore.
 */
export const CATEGORY_ALIAS_MAP: ReadonlyMap<string, { name: string; ru?: string }> = new Map([
  ...FOLDER_BLUEPRINTS.map((f) => [f.id, { name: f.name, ru: f.ru }] as const),
  ...CATEGORY_BLUEPRINTS.map((c) => [c.id, { name: c.name, ru: c.ru }] as const),
]);

/**
 * The built-in name of a preset id, whatever the user called it since. Only for
 * ids with no category behind them; anything else goes through categoryName.
 */
export function getPresetDisplayName(id: string, lang: string): string | null {
  const entry = CATEGORY_ALIAS_MAP.get(id);
  if (!entry) return null;
  return lang === 'ru' && entry.ru ? entry.ru : entry.name;
}

/**
 * What a category or folder is called: the user's own name, translated only
 * while it is still a standard one. The id says nothing here: a renamed preset
 * keeps its id, and naming it by that showed the old name.
 */
export function categoryName(
  item: { id: string; name: string } | null | undefined, lang: string, missingId?: string,
): string {
  const t = makeT(lang);
  if (!item) return (missingId && getPresetDisplayName(missingId, lang)) || t.cat('Other');
  const shown = t.cat(item.name);
  if (shown !== item.name) return shown;
  // Library names that the translation table lacks
  return CATEGORY_ALIAS_MAP.get(item.id)?.name === item.name ? getPresetDisplayName(item.id, lang)! : item.name;
}
