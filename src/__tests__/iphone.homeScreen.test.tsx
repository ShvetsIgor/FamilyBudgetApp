/**
 * The app opened from the iPhone's Home Screen: other windows and the system's
 * own services go away without telling it, and nothing may stay locked for that.
 */
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => ({
  remindersOn: true, dispatch: vi.fn(), state: {} as Record<string, unknown>, path: '/home',
  signIn: vi.fn(), reauth: vi.fn(), signOut: vi.fn(async () => {}),
  user: { uid: 'u', email: 'a@b.c', getIdToken: async () => 'token' },
}));
vi.mock('next/navigation', () => ({ usePathname: () => m.path }));
vi.mock('@/store/store', () => ({ useAppDispatch: () => m.dispatch, useAppSelector: (select: (s: unknown) => unknown) => select(m.state) }));
vi.mock('@/features/auth/services/authService', () => ({ signInWithGoogle: m.signIn, hasPasswordProvider: () => false }));
vi.mock('@/shared/lib/firebase', () => ({ getFirebaseAuth: () => ({ currentUser: m.user }) }));
vi.mock('firebase/auth', () => ({ GoogleAuthProvider: class {}, EmailAuthProvider: {}, reauthenticateWithPopup: m.reauth, signOut: m.signOut }));

vi.mock('@/features/reminders/pushClient', () => ({ remindersOn: () => m.remindersOn }));

import { Composer } from '@/features/chat/components/Composer';
import { GoogleButton } from '@/features/auth/components/GoogleButton';
import { DeleteAccountSheet } from '@/features/account/DeleteAccountSheet';
import { ReminderBar } from '@/features/reminders/ReminderBar';
import { SaveFilesPrompt } from '@/shared/components/SaveFilesPrompt';
import { useHoldBackSwipe } from '@/shared/hooks/useHoldBackSwipe';
import { needsShareSheet } from '@/shared/utils/saveFiles';

const homeScreen = (value: boolean) => Object.defineProperty(navigator, 'standalone', { value, configurable: true });

beforeEach(() => {
  vi.useFakeTimers({ now: new Date(2026, 11, 28, 10) });
  vi.clearAllMocks();
  m.path = '/home';
  m.state = { ui: { language: 'ru', theme: 'mist', isDarkMode: false }, auth: { user: { id: 'u' } }, family: { family: null }, notifications: { items: [] } };
  homeScreen(true);
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); homeScreen(false); });

describe('voice input', () => {
  let last: Record<string, ((event?: unknown) => void) | null> & { abort: ReturnType<typeof vi.fn>; stop: ReturnType<typeof vi.fn> };
  beforeEach(() => {
    vi.stubGlobal('webkitSpeechRecognition', class { start = vi.fn(); stop = vi.fn(); abort = vi.fn(); constructor() { last = this as never; } });
    render(<Composer onSend={vi.fn()} />);
    fireEvent.click(mic());
  });
  const mic = () => screen.getByRole('button', { name: 'Голосовой ввод' });
  const wait = (ms: number) => act(() => { vi.advanceTimersByTime(ms); });
  const hear = (transcript: string) => act(() => { last.onresult!({ results: [[{ transcript }]] }); });

  it('gives up on a phone that listens and never answers, but not while it asks for permission', () => {
    wait(20_000);
    expect(screen.getByPlaceholderText('Слушаю…')).toBeInTheDocument();
    act(() => last.onstart!());
    wait(8_000);
    expect(last.abort).toHaveBeenCalled();
    expect(screen.queryByPlaceholderText('Слушаю…')).toBeNull();
    expect(screen.getByText(/микрофон на клавиатуре/)).toBeInTheDocument();
  });

  it('does not interrupt someone who speaks, and keeps the words that come after the tap that ends it', () => {
    act(() => last.onstart!());
    hear('кофе');
    wait(20_000);
    fireEvent.click(mic());
    expect(last.stop).toHaveBeenCalled();
    hear('кофе 20');
    act(() => last.onend!());
    expect(screen.getByDisplayValue('кофе 20')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Отправить' })).toBeInTheDocument();
  });

  it('a tap ends it without complaints, also on a phone that does not report the end', () => {
    fireEvent.click(mic());
    wait(1_500);
    expect(screen.queryByPlaceholderText('Слушаю…')).toBeNull();
    expect(screen.queryByText(/микрофон на клавиатуре/)).toBeNull();
  });
});

describe('the Google page closed without an answer', () => {
  it('leaves the sign-in button usable; the attempt it cancels says nothing', async () => {
    let cancel!: (error: Error) => void;
    m.signIn.mockReturnValueOnce(new Promise((_, reject) => { cancel = reject; })).mockReturnValueOnce(new Promise(() => {}));
    render(<GoogleButton />);
    const button = screen.getByRole('button');
    fireEvent.click(button);
    expect(button).toBeDisabled();
    act(() => { vi.advanceTimersByTime(4_000); });
    expect(button).toBeEnabled();
    fireEvent.click(button);
    await act(async () => { cancel(new Error('Firebase: Error (auth/cancelled-popup-request).')); });
    expect(button).toBeDisabled(); // the second attempt is still under way
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('waits for the answer in a browser, which does report it', () => {
    homeScreen(false);
    m.signIn.mockReturnValueOnce(new Promise(() => {}));
    render(<GoogleButton />);
    fireEvent.click(screen.getByRole('button'));
    act(() => { vi.advanceTimersByTime(60_000); });
    expect(screen.getByRole('button')).toBeDisabled();
  });

  it('lets the deletion sheet be closed, and a late confirmation deletes nothing', async () => {
    let confirm!: () => void;
    m.reauth.mockReturnValue(new Promise<void>((resolve) => { confirm = resolve; }));
    const request = vi.fn();
    vi.stubGlobal('fetch', request);
    const onClose = vi.fn();
    const { unmount } = render(<DeleteAccountSheet onClose={onClose} />);
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'УДАЛИТЬ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Удалить навсегда' }));
    expect(m.reauth).toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Закрыть' }));
    expect(onClose).toHaveBeenCalled();
    unmount();
    await act(async () => { confirm(); await vi.advanceTimersByTimeAsync(0); });
    expect(request).not.toHaveBeenCalled();
    expect(m.signOut).not.toHaveBeenCalled();
  });
});

describe('files', () => {
  const file = new File(['{}'], 'copy.json', { type: 'application/json' });
  const canShare = (value?: () => boolean) => Object.defineProperty(navigator, 'canShare', { value, configurable: true });
  afterEach(() => canShare(undefined));

  it('go through the share sheet only where a download has no way back', () => {
    canShare(() => true);
    expect(needsShareSheet([file])).toBe(true);
    homeScreen(false);
    expect(needsShareSheet([file])).toBe(false);
    homeScreen(true);
    canShare(undefined);
    expect(needsShareSheet([file])).toBe(false);
  });

  it('stay ready when the share sheet was closed without saving', async () => {
    const share = vi.fn().mockRejectedValueOnce(new DOMException('', 'AbortError')).mockRejectedValueOnce(new DOMException('', 'InvalidStateError')).mockResolvedValueOnce(undefined);
    Object.defineProperty(navigator, 'share', { value: share, configurable: true });
    const onClose = vi.fn();
    render(<SaveFilesPrompt files={[file]} onClose={onClose} />);
    for (let i = 0; i < 2; i += 1) await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Сохранить' })); });
    expect(onClose).not.toHaveBeenCalled();
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Сохранить' })); });
    expect(share).toHaveBeenCalledWith({ files: [file] });
    expect(onClose).toHaveBeenCalled();
  });
});

describe('back from the background', () => {
  const back = () => act(() => { document.dispatchEvent(new Event('visibilitychange')); });
  const bills = { id: 'b', kind: 'bills', title: 'Аренда', text: '', read: false, createdAt: new Date(2026, 11, 28, 8).toISOString() };
  const payment = (nextDueDate: Date) => ({ list: [{ isActive: true, reminderDays: 1, nextDueDate: nextDueDate.toISOString() }] });
  beforeEach(() => { m.remindersOn = true; m.state = { ...m.state, recurring: payment(new Date(2026, 11, 29, 12)) }; });

  it('offers the reminder of today, which the phone may have opened the app for', () => {
    m.state = { ...m.state, notifications: { items: [bills] } };
    render(<ReminderBar />);
    expect(screen.queryByTestId('reminder-bar')).toBeNull();
    back();
    expect(screen.getByRole('link', { name: /Аренда/ })).toHaveAttribute('href', '/recurring');
  });

  it('says nothing once it is paid, or with reminders turned off', () => {
    m.state = { ...m.state, notifications: { items: [bills] }, recurring: payment(new Date(2027, 0, 29, 12)) };
    const { unmount } = render(<ReminderBar />);
    back();
    expect(screen.queryByTestId('reminder-bar')).toBeNull();
    unmount();
    m.remindersOn = false;
    m.state = { ...m.state, recurring: payment(new Date(2026, 11, 28, 12)) };
    render(<ReminderBar />);
    back();
    expect(screen.queryByTestId('reminder-bar')).toBeNull();
  });

  it('says nothing about an old one, nor on the payments screen itself', () => {
    m.state = { ...m.state, notifications: { items: [{ ...bills, createdAt: new Date(2026, 11, 27, 8).toISOString() }] } };
    const { unmount } = render(<ReminderBar />);
    back();
    expect(screen.queryByTestId('reminder-bar')).toBeNull();
    unmount();
    m.path = '/recurring';
    m.state = { ...m.state, notifications: { items: [bills] } };
    render(<ReminderBar />);
    back();
    expect(screen.queryByTestId('reminder-bar')).toBeNull();
    expect(m.dispatch).toHaveBeenCalledWith(expect.objectContaining({ payload: 'b' }));
  });
});

it('a sheet over a form holds the swipe from the edge, and only that one', () => {
  function Sheet({ open }: { open: boolean }) { useHoldBackSwipe(open); return null; }
  const touch = (x: number) => {
    const event = new Event('touchstart', { bubbles: true, cancelable: true });
    Object.defineProperty(event, 'touches', { value: [{ clientX: x }] });
    document.body.dispatchEvent(event);
    return event.defaultPrevented;
  };
  const { rerender } = render(<Sheet open />);
  expect(touch(5)).toBe(true);
  expect(touch(60)).toBe(false);
  rerender(<Sheet open={false} />);
  expect(touch(5)).toBe(false);
});
