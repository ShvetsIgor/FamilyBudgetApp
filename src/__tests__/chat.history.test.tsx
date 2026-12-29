/** Earlier chat messages are read when asked for, and an answer from the device alone is not taken for all of them. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { Provider } from 'react-redux';
import type { SerializableChatMessage } from '@/shared/types/message';

type Answer = { messages: SerializableChatMessage[]; fromServer: boolean };
const m = vi.hoisted(() => ({ calls: [] as { limit: number; answer: (a: unknown) => void; fail: (e: Error) => void }[], unsubscribe: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock('@/features/chat/services/messagesService', () => ({
  subscribeMessages: vi.fn(),
  subscribeHistory: (_uid: string, limit: number, answer: (a: unknown) => void, fail: (e: Error) => void) => {
    m.calls.push({ limit, answer, fail });
    return m.unsubscribe;
  },
}));

import { store } from '@/store/store';
import { setUser } from '@/features/auth/store/authSlice';
import { setMessages } from '@/features/chat/store/chatSlice';
import { setOffline, setLanguage } from '@/features/ui/store/uiSlice';
import ChatHistoryPage from '@/app/(app)/account/history/page';

/** The newest `count` of a conversation of 350, oldest first */
const newest = (count: number) => Array.from({ length: Math.min(count, 350) }, (_, i) => {
  const n = 350 - Math.min(count, 350) + i + 1;
  return { id: `m${n}`, userId: 'u', senderId: 'u', kind: 'user', status: 'saved', text: `message ${n}`,
    createdAt: new Date(Date.UTC(2026, 0, 1, 12) + n * 60_000).toISOString() } as SerializableChatMessage;
});
const answer = (value: Answer) => act(() => m.calls.at(-1)!.answer(value));
const open = (count: number) => {
  store.dispatch(setMessages(newest(count)));
  render(<Provider store={store}><ChatHistoryPage /></Provider>);
};
const button = () => screen.queryByRole('button', { name: 'Show earlier' });

beforeEach(() => {
  m.calls = [];
  store.dispatch(setLanguage('en'));
  store.dispatch(setUser({ id: 'u', name: 'A', email: 'a@x.com', currency: 'ILS', language: 'en', theme: 'mist', accountType: 'personal' } as never));
});
afterEach(() => { cleanup(); window.history.replaceState(null, '', '/'); store.dispatch(setOffline(false)); });

describe('chat history', () => {
  it('offers nothing when the whole conversation is already here', () => {
    open(40);
    expect(screen.getByText('message 350')).toBeTruthy();
    expect(button()).toBeNull();
  });

  it('goes back step by step to the first message', () => {
    open(100);
    expect(screen.queryByText('message 250')).toBeNull();
    fireEvent.click(button()!);
    expect(m.calls.map((call) => call.limit)).toEqual([300]);
    expect(button()).toBeNull();
    answer({ messages: newest(300), fromServer: true });
    expect(screen.getByText('message 51')).toBeTruthy();
    fireEvent.click(button()!);
    answer({ messages: newest(500), fromServer: true });
    expect(screen.getByText('message 1')).toBeTruthy();
    expect(button()).toBeNull();
    // The store keeps only its own window: open questions are looked for there
    expect(store.getState().chat.messages).toHaveLength(100);
  });

  it('shows what the device holds while waiting, never less than before', () => {
    open(100);
    fireEvent.click(button()!);
    act(() => { store.dispatch(setOffline(true)); });
    expect(screen.getByText(/No connection/)).toBeTruthy();
    answer({ messages: newest(150), fromServer: false });
    expect(screen.getByText('message 201')).toBeTruthy();
    answer({ messages: newest(20), fromServer: false });
    expect(screen.getByText('message 201')).toBeTruthy();
    expect(screen.getByText(/No connection/)).toBeTruthy();
    answer({ messages: newest(300), fromServer: true });
    expect(screen.queryByText(/No connection/)).toBeNull();
    expect(button()).toBeTruthy();
  });

  it('a connection lost after a complete answer promises nothing', () => {
    open(100);
    fireEvent.click(button()!);
    answer({ messages: newest(300), fromServer: true });
    fireEvent.click(button()!);
    answer({ messages: newest(500), fromServer: true });
    act(() => { store.dispatch(setOffline(true)); });
    answer({ messages: newest(500), fromServer: false });
    expect(screen.queryByText(/No connection/)).toBeNull();
    expect(button()).toBeNull();
  });

  it('keeps one button while loading, which cannot be pressed twice', () => {
    open(100);
    const pressed = button()!;
    pressed.focus();
    fireEvent.click(pressed);
    fireEvent.click(pressed);
    expect(m.calls).toHaveLength(1);
    answer({ messages: newest(300), fromServer: true });
    expect(button()).toBe(pressed);
    expect(document.activeElement).toBe(pressed);
  });

  it('the way back from a card shows as many messages as before', () => {
    window.history.replaceState(null, '', '/account/history?show=300&at=m60');
    open(100);
    expect(m.calls.map((call) => call.limit)).toEqual([300]);
    window.history.replaceState(null, '', '/account/history?show=abc');
    cleanup();
    open(100);
    expect(m.calls).toHaveLength(1);
  });

  it('a refusal is said and the same step can be repeated', () => {
    open(100);
    fireEvent.click(button()!);
    act(() => m.calls[0].fail(new Error('permission-denied')));
    expect(screen.getByText(/Couldn’t load/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(m.calls.map((call) => call.limit)).toEqual([300, 300]);
    answer({ messages: newest(300), fromServer: true });
    expect(screen.queryByText(/Couldn’t load/)).toBeNull();
    expect(screen.getByText('message 51')).toBeTruthy();
  });
});
