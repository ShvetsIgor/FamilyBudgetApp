import type { CategoryType } from '@/shared/types';
import { makeT } from '@/shared/utils/makeT';
import {
  CATEGORY_BLUEPRINTS,
  FOLDER_BLUEPRINTS,
  type CategoryBlueprint,
  type FolderBlueprint,
} from '../preset/categoryPresets';

function normalize(value: string): string {
  return value.trim().toLowerCase();
}

function folderCandidates(blueprint: FolderBlueprint): string[] {
  return [blueprint.name, blueprint.ru].filter((value): value is string => Boolean(value)).map(normalize);
}

function categoryCandidates(blueprint: CategoryBlueprint): string[] {
  return [blueprint.name, blueprint.ru].filter((value): value is string => Boolean(value)).map(normalize);
}

export interface LibrarySuggestion {
  id: string;
  label: string;
  icon: string;
  color: string;
}

export function getFolderLibraryBlueprints(type: CategoryType): readonly FolderBlueprint[] {
  return FOLDER_BLUEPRINTS.filter((folder) => (
    type === 'expense' ? folder.id !== 'income' : folder.id === 'income'
  ));
}

export function getCategoryLibraryBlueprints(type: CategoryType): readonly CategoryBlueprint[] {
  return CATEGORY_BLUEPRINTS.filter((category) => (
    type === 'expense' ? category.folderId !== 'income' : category.folderId === 'income'
  ));
}

export function folderBlueprintToSuggestion(blueprint: FolderBlueprint, language: string = 'ru'): LibrarySuggestion {
  return {
    id: blueprint.id,
    label: language === 'ru' ? blueprint.ru ?? blueprint.name : blueprint.name,
    icon: blueprint.icon,
    color: blueprint.color,
  };
}

export function categoryBlueprintToSuggestion(blueprint: CategoryBlueprint, language: string = 'ru'): LibrarySuggestion {
  return {
    id: blueprint.id,
    label: language === 'ru' ? blueprint.ru ?? blueprint.name : blueprint.name,
    icon: blueprint.icon,
    color: blueprint.color,
  };
}

export function findFolderBlueprint(
  type: CategoryType,
  match: { id?: string; name?: string },
): FolderBlueprint | undefined {
  const blueprints = getFolderLibraryBlueprints(type);
  if (match.id) {
    const byId = blueprints.find((folder) => folder.id === match.id);
    if (byId) return byId;
  }
  if (!match.name) return undefined;
  const query = normalize(match.name);
  return blueprints.find((folder) => folderCandidates(folder).includes(query));
}

export function findCategoryBlueprint(
  type: CategoryType,
  match: { id?: string; name?: string },
): CategoryBlueprint | undefined {
  const blueprints = getCategoryLibraryBlueprints(type);
  if (match.id) {
    const byId = blueprints.find((category) => category.id === match.id);
    if (byId) return byId;
  }
  if (!match.name) return undefined;
  const query = normalize(match.name);
  return blueprints.find((category) => categoryCandidates(category).includes(query));
}

/** The names a preset is stored under, whichever language the account was set up in. */
function hasStandardName(preset: FolderBlueprint | CategoryBlueprint, name: string): boolean {
  return [preset.name, preset.ru, makeT('ru').cat(preset.name)].some((value) => value && normalize(value) === normalize(name));
}

/**
 * The library category behind a stored one, whatever language it was named in:
 * «Продукты» of one account is «Groceries» of another. A renamed one is none.
 * Without its id a name counts only when it is not shared: «Страховка» is three.
 */
export function findStandardCategory(type: CategoryType, { id, name }: { id: string; name: string }): CategoryBlueprint | undefined {
  const named = getCategoryLibraryBlueprints(type).filter((category) => hasStandardName(category, name));
  return named.find((category) => category.id === id) ?? (named.length === 1 ? named[0] : undefined);
}

/**
 * The preset a new category or folder may be created as. A renamed one keeps
 * its preset id, so the freed standard name must make a new entry of its own:
 * taking the id would reopen the renamed one, or write over it if archived.
 */
export function unlessRenamed<T extends FolderBlueprint | CategoryBlueprint>(
  preset: T | undefined, existing: readonly { id: string; name: string }[],
): T | undefined {
  const holder = preset && existing.find((item) => item.id === preset.id);
  return !holder || hasStandardName(preset, holder.name) ? preset : undefined;
}
