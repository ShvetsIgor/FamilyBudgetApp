import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, it, expect } from 'vitest';
import en from '@/messages/en.json';
import ru from '@/messages/ru.json';

// A key missing from a catalog is shown to the user as «home.addExpense».
function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const file = path.join(dir, entry.name);
    if (entry.isDirectory()) return entry.name === '__tests__' ? [] : sources(file);
    return /\.tsx?$/.test(entry.name) ? [file] : [];
  });
}
const used = new Map<string, string>();
for (const file of sources(path.resolve(__dirname, '..'))) {
  for (const [, key] of readFileSync(file, 'utf8').matchAll(/\bt\(\s*'(\w+(?:\.\w+)+)'/g)) used.set(key, path.basename(file));
}
const has = (catalog: object, key: string) => typeof key.split('.')
  .reduce<unknown>((node, part) => (node as Record<string, unknown> | undefined)?.[part], catalog) === 'string';

describe('message catalogs', () => {
  it.each([['en', en], ['ru', ru]])('%s has every key the code asks for', (_, catalog) => {
    expect(used.size).toBeGreaterThan(500);
    expect([...used].filter(([key]) => !has(catalog, key)).map(([key, file]) => `${key} (${file})`)).toEqual([]);
  });
});
