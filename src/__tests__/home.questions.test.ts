import { describe, it, expect } from 'vitest';
import type { SerializableChatMessage } from '@/shared/types/message';
import { latestNotice, openQuestions, QUESTION_MAX_AGE_MS } from '@/features/home/openQuestions';

const NOW = Date.parse('2026-12-27T12:00:00Z');
let clock = 0;
const msg = (id: string, over: Partial<SerializableChatMessage>): SerializableChatMessage => ({
  id, userId: 'u', senderId: 'u', kind: 'user', text: id, status: 'clarifying',
  createdAt: new Date(NOW - 50_000 + (clock += 10)).toISOString(), ...over,
});
const user = (id: string, over: Partial<SerializableChatMessage> = {}) => msg(id, over);
const clarify = (id: string, userMsgId: string, over: Partial<SerializableChatMessage> = {}) =>
  msg(id, { kind: 'bot', senderId: 'bot', card: { kind: 'clarify', data: { userMsgId, amount: 5, chips: [] } }, ...over });
const ids = (messages: SerializableChatMessage[], now = NOW) => openQuestions(messages, now).map((q) => q.id);

describe('openQuestions', () => {
  it('asks about the newest message first and keeps a list in its own order', () => {
    expect(ids([
      user('old'), clarify('q-old', 'old'),
      user('list', { status: 'saved' }),
      user('a', { derivedFrom: 'list' }), clarify('qa', 'a'),
      user('b', { derivedFrom: 'list' }), clarify('qb', 'b'),
    ])).toEqual(['qa', 'qb', 'q-old']);
  });
  it.each(['saved', 'undone'] as const)('drops a card whose message is %s', (status) => {
    expect(ids([user('a', { status }), clarify('qa', 'a')])).toEqual([]);
  });
  it('keeps a question across a restart, but not for ever', () => {
    const messages = [user('a'), clarify('qa', 'a')];
    expect(ids(messages, NOW + QUESTION_MAX_AGE_MS - 60_000)).toEqual(['qa']);
    expect(ids(messages, NOW + QUESTION_MAX_AGE_MS)).toEqual([]);
  });
  it('replaces the card of an unconfirmed save with one retry', () => {
    const messages = [user('a', { status: 'failed', saveAttempt: { categoryId: 'c', startedAt: '' } }), clarify('qa', 'a')];
    expect(openQuestions(messages, NOW)).toMatchObject([{ kind: 'retry', id: 'a', action: 'retry_save' }]);
  });
  it('offers a retry for a message that never got a reply', () => {
    const messages = [user('a', { status: 'pending' })];
    expect(ids(messages)).toEqual([]);
    expect(openQuestions(messages, NOW + 60_000)).toMatchObject([{ kind: 'retry', action: 'retry_parse' }]);
  });
  it('drops first-run setup once it is done', () => {
    const starter = (resolved?: object) => msg('s', { kind: 'bot', card: { kind: 'starter', data: { pendingText: 'coffee 20', userMsgId: 'a', ...resolved } } });
    expect(ids([user('a'), starter()])).toEqual(['s']);
    expect(ids([user('a'), starter({ resolved: { count: 8 } })])).toEqual([]);
  });
});

const bot = (over: Partial<SerializableChatMessage> = {}) => msg('b', { kind: 'bot', text: 'Try <b>coffee 65</b>', ...over });

describe('a message nobody answered', () => {
  const lost = user('taxi', { status: 'pending', createdAt: new Date(NOW - 600_000).toISOString() });
  const digest = msg('d', { kind: 'bot', card: { kind: 'morning', data: {} } });
  const siri = msg('s', { kind: 'bot', card: { kind: 'saved', data: {} } });
  it('is not hidden by a digest, a Siri entry or the reply to a later message', () => {
    expect(ids([lost, digest])).toEqual(['taxi']);
    expect(ids([lost, siri])).toEqual(['taxi']);
    expect(ids([lost, user('coffee'), clarify('q', 'coffee')])).toEqual(['q', 'taxi']);
  });
  it('is offered again when setup was finished but the parse never answered', () => {
    const setup = msg('s', { kind: 'bot', card: { kind: 'starter', data: { pendingText: 'taxi', userMsgId: 'taxi', resolved: { count: 8 } } } });
    expect(openQuestions([lost, setup], NOW)).toMatchObject([{ kind: 'retry', id: 'taxi' }]);
  });
  it('keeps every purchase of an interrupted list', () => {
    const item = (id: string) => user(id, { status: 'pending', derivedFrom: 'list', createdAt: lost.createdAt });
    expect(ids([user('list', { status: 'saved' }), bot(), item('l1'), item('l2'), clarify('q1', 'l1')])).toEqual(['q1', 'l2']);
    expect(ids([user('list', { status: 'saved' }), item('l1'), item('l2'), bot()])).toEqual(['l1', 'l2']);
  });
  it('says that a photo was not read', () => {
    const photo = { ...lost, receipt: true };
    expect(openQuestions([photo], NOW)).toMatchObject([{ kind: 'refused', id: 'taxi' }]);
    expect(openQuestions([{ ...photo, createdAt: new Date(NOW - 5_000).toISOString() }], NOW)).toEqual([]);
  });
});

describe('a message answered with words only', () => {
  it('stays open, so leaving the screen cannot hide that nothing was recorded', () => {
    expect(openQuestions([user('a'), bot()], NOW)).toMatchObject([{ kind: 'refused', id: 'a', reply: { id: 'b' } }]);
    expect(ids([user('a'), bot(), msg('d', { kind: 'bot', card: { kind: 'morning', data: {} } })])).toEqual(['a']);
  });
  it('is replaced by the next thing the user writes, and × closes it', () => {
    expect(ids([user('a'), bot(), user('b', { status: 'saved' })])).toEqual([]);
    expect(ids([user('a', { status: 'undone' }), bot()])).toEqual([]);
  });
  it('is not a message that got a card, or a list with its introduction', () => {
    expect(ids([user('a'), clarify('q', 'a')])).toEqual(['q']);
    expect(ids([user('list', { status: 'saved' }), bot(), user('x', { derivedFrom: 'list' }), clarify('qx', 'x')])).toEqual(['qx']);
  });
  it('is not hidden behind, or taken for, the words that answered another message', () => {
    // Written offline, read after a later message had its words: its own card is the answer
    expect(ids([user('a'), user('b'), bot({ replyTo: 'a' }), clarify('q', 'b')])).toEqual(['q']);
    expect(ids([user('a'), user('b'), bot(), clarify('q', 'b')])).toEqual(['q']);
    expect(openQuestions([user('b'), bot({ replyTo: 'b' })], NOW)).toMatchObject([{ kind: 'refused', id: 'b' }]);
  });
  it('counts what came after a finished setup', () => {
    const setup = msg('s', { kind: 'bot', card: { kind: 'starter', data: { pendingText: 'a', userMsgId: 'a', resolved: { count: 8 } } } });
    expect(ids([user('a'), setup, bot()])).toEqual(['a']);
  });
});

describe('latestNotice', () => {
  const none = new Set<string>();
  it('shows plain words', () => {
    expect(latestNotice([user('coffee'), bot()], none)).toEqual({ id: 'b', text: 'Try coffee 65' });
  });
  it('is not about what was already there, or cards', () => {
    expect(latestNotice([user('a'), bot()], new Set(['b']))).toBeNull();
    expect(latestNotice([user('a'), bot()], null)).toBeNull();
    expect(latestNotice([user('a'), bot(), clarify('q', 'a')], none)).toBeNull();
  });
  it('is not hidden by a digest that arrives after it', () => {
    expect(latestNotice([user('a'), bot(), msg('d', { kind: 'bot', card: { kind: 'morning', data: {} } })], none)?.id).toBe('b');
  });
});
