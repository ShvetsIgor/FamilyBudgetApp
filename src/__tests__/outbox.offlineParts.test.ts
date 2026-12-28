import { describe, expect, it, vi } from 'vitest';
import { createScreenHandler, screenFor } from '@/app/offlineScreens';
import { knownIdsOf, syncMonth } from '@/shared/utils/syncMonth';
import { openQuestions, waitingMessages } from '@/features/home/openQuestions';
import type { SerializableChatMessage } from '@/shared/types/message';

describe('screens kept for opening without a connection', () => {
  it('finds a static screen and the copy for any entry', () => {
    expect(screenFor('/home')).toEqual({ path: '/home' });
    expect(screenFor('/expenses/new/')).toEqual({ path: '/expenses/new' });
    expect(screenFor('/expenses/chat-aB_9')).toEqual({ path: '/expenses/offline-any-id', id: 'chat-aB_9' });
    expect(screenFor('/income/x1/edit')).toEqual({ path: '/income/offline-any-id/edit', id: 'x1' });
  });
  it('lets nothing but a plain id into the page', () => {
    expect(screenFor('/expenses/%22%3Cscript')).toBeNull();
    expect(screenFor('/expenses/a/b')).toBeNull();
    expect(screenFor('/expenses/')).toEqual({ path: '/expenses' });
    expect(screenFor('/api/chat/parse-expense')).toBeNull();
  });
});

it('the start address leads on at once, without waiting for a silent network', async () => {
  const fetching = vi.spyOn(globalThis, 'fetch').mockReturnValue(new Promise(() => {}));
  const request = { mode: 'navigate', url: `${self.location.origin}/`, headers: new Headers() } as unknown as Request;
  const event = { waitUntil: vi.fn(), preloadResponse: Promise.resolve(undefined) } as unknown as ExtendableEvent;
  const response = await createScreenHandler('v')({ request, event });
  expect(response.status).toBe(302);
  expect(response.headers.get('location')).toBe(`${self.location.origin}/home`);
  expect(fetching).not.toHaveBeenCalled();
  fetching.mockRestore();
});

it('a month read from the server does not take a waiting entry for a deleted one', () => {
  const entry = (id: string, pending?: string) => ({ id, date: '2026-12-27T10:00:00.000Z', updatedAt: '2026-12-27T10:00:00.000Z', pending });
  const result = syncMonth([entry('a'), entry('b', 'waiting')], { month: '2026-12', list: [], knownIds: ['a', 'b'] }, []);
  expect(result.map((e) => e.id)).toEqual(['b']);
});

it('a message waiting for the connection asks nothing yet, and is given up after a week', () => {
  const now = Date.parse('2026-12-27T12:00:00.000Z');
  const message = (id: string, createdAt: string) => ({ id, userId: 'u', senderId: 'u', kind: 'user', text: 'кофе 20', status: 'waiting', createdAt }) as SerializableChatMessage;
  const messages = [message('old', '2026-12-10T12:00:00.000Z'), message('new', '2026-12-27T11:00:00.000Z')];
  expect(openQuestions(messages, now)).toEqual([]);
  expect(waitingMessages(messages, now).map((m) => m.id)).toEqual(['new']);
});

it('an entry sent while the month was being read does not vanish with the answer', () => {
  const entry = (id: string, pending?: string) => ({ id, date: '2026-12-27T10:00:00.000Z', updatedAt: '2026-12-27T10:00:00.000Z', pending });
  const knownIds = knownIdsOf([entry('a'), entry('b', 'waiting')]);
  const result = syncMonth([entry('a'), entry('b')], { month: '2026-12', list: [entry('a')], knownIds }, []);
  expect(result.map((e) => e.id).sort()).toEqual(['a', 'b']);
});
