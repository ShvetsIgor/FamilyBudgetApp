/** Without a connection a chat write must not hold the screen: Firestore settles it only later. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => ({ listen: vi.fn(), write: vi.fn(), set: vi.fn(), update: vi.fn() }));
vi.mock('@/shared/lib/firebase', () => ({ getDb: () => ({}) }));
vi.mock('firebase/firestore', () => {
  class Timestamp { toDate() { return new Date(); } static fromDate() { return new Timestamp(); } }
  return {
    Timestamp, collection: () => 'items', doc: (_col: unknown, id = 'new') => ({ id }), serverTimestamp: () => 'now',
    onSnapshot: m.listen, query: () => 'query', orderBy: () => 'order', limit: () => 'limit',
    setDoc: m.write, updateDoc: m.write, deleteDoc: m.write,
    writeBatch: () => ({ set: m.set, update: m.update, commit: m.write }),
  };
});
import { addListItems, addMessage, subscribeHistory, updateMessage } from '@/features/chat/services/messagesService';
import { cardsUnderTheirItems } from '@/features/chat/services/listOrder';
import type { SerializableChatMessage } from '@/shared/types/message';

const input = { userId: 'u', senderId: 'u', kind: 'user', text: 'coffee 20', status: 'pending' } as const;
beforeEach(() => { vi.clearAllMocks(); vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe('chat writes', () => {
  it('go on after a few seconds without an answer, and at once when offline', async () => {
    m.write.mockReturnValue(new Promise(() => {}));
    const done = vi.fn();
    void addMessage(input).then(done);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(done).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(4_000);
    expect(done).toHaveBeenCalledWith(expect.objectContaining({ id: 'new', text: 'coffee 20' }));

    vi.stubGlobal('navigator', { onLine: false });
    await expect(updateMessage('u', 'a', { status: 'failed' })).resolves.toBeUndefined();
  });
  it('still report a refusal', async () => {
    m.write.mockRejectedValue(new Error('permission-denied'));
    await expect(addMessage(input)).rejects.toThrow('permission-denied');
  });
  it('split a list in one step, in the written order', async () => {
    m.write.mockResolvedValue(undefined);
    const draft = { amount: 12, categoryId: 'food', confidence: 'high' as const, date: '2026-12-26', storeName: undefined };
    const items = await addListItems('u', 'list', 'Found 2', [{ text: 'bread · 12', parsed: draft }, { text: 'coffee · 18', parsed: draft }]);
    expect(items.map((item) => [item.id, item.text, item.derivedFrom])).toEqual([['list-1', 'bread · 12', 'list'], ['list-2', 'coffee · 18', 'list']]);
    expect(m.update).toHaveBeenCalledWith({ id: 'list' }, expect.objectContaining({ status: 'saved' }));
    expect(m.set.mock.calls.map(([ref]) => ref.id)).toEqual(['list-0', 'list-1', 'list-2']);
    // The day goes with each item: a retry must not book it on another one
    expect(m.set.mock.calls[1][1].parsed).toEqual({ amount: 12, categoryId: 'food', confidence: 'high', date: '2026-12-26' });
    expect(items[0].parsed?.date).toBe('2026-12-26');
    expect(m.write).toHaveBeenCalledTimes(1);
  });
});

it('a Firestore cut off from its storage is reported, not thrown into the screen', async () => {
  const down = () => { throw new Error('INTERNAL ASSERTION FAILED: Unexpected state'); };
  const onError = vi.fn();
  m.listen.mockImplementationOnce(down);
  const stop = subscribeHistory('u', 300, vi.fn(), onError);
  await Promise.resolve();
  expect(onError).toHaveBeenCalledTimes(1);
  expect(stop).not.toThrow();
  m.listen.mockReturnValueOnce(down);
  expect(subscribeHistory('u', 300, vi.fn(), onError)).not.toThrow();
});

it('a conversation shows each card under its purchase', () => {
  const message = (id: string, over: object) => ({ id, ...over }) as SerializableChatMessage;
  const card = (id: string, userMsgId: string) => message(id, { card: { kind: 'clarify', data: { userMsgId } } });
  const list = [message('a', {}), card('qa', 'a'), message('l1', { derivedFrom: 'l' }), message('l2', { derivedFrom: 'l' }), card('q1', 'l1'), card('q2', 'l2'), message('b', {})];
  expect(cardsUnderTheirItems(list).map((item) => item.id)).toEqual(['a', 'qa', 'l1', 'q1', 'l2', 'q2', 'b']);
});
