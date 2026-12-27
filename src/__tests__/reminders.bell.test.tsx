import { act, render } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ dispatch: vi.fn(), state: {} as Record<string, unknown>, permission: 'denied' }));
vi.mock('next/navigation', () => ({ useRouter: () => router }));
vi.mock('@/store/store', () => ({ useAppDispatch: () => mocks.dispatch, useAppSelector: (select: (s: unknown) => unknown) => select(mocks.state) }));
vi.mock('@/features/reminders/pushClient', () => ({
  refreshReminders: async () => {}, remindersOn: () => false, pushSupport: () => mocks.permission === 'denied' ? 'denied' : 'ready',
}));
const router = { push: vi.fn() };
import { useReminders } from '@/features/reminders/useReminders';
import { RemindersCard } from '@/features/reminders/RemindersCard';

function Shell() { useReminders(); return null; }
const bell = () => mocks.dispatch.mock.calls.map(([action]) => [action.payload.kind, action.payload.title, action.payload.text]);

beforeEach(() => {
  vi.useFakeTimers({ now: new Date(2026, 11, 30, 10) });
  localStorage.clear();
  mocks.dispatch.mockClear();
  mocks.state = {
    auth: { user: { id: 'alice' } }, ui: { language: 'ru' }, notifications: { storageKey: 'app_notifications_alice' },
    recurring: { status: 'ready', list: [{ id: 'rent', name: 'Аренда', amount: 100, currency: 'ILS', frequency: 'monthly',
      reminderDays: 0, isActive: true, nextDueDate: new Date(2026, 11, 31, 12).toISOString() }] },
  };
});
afterEach(() => vi.useRealTimers());

it('the bell reminds once a day, also in an app left open overnight', () => {
  const { unmount } = render(<Shell />);
  expect(bell()).toEqual([]);
  act(() => { vi.setSystemTime(new Date(2026, 11, 31, 8)); document.dispatchEvent(new Event('visibilitychange')); });
  expect(bell()).toEqual([['bills', 'Аренда', 'Сегодня · ₪\u202F100']]);
  unmount();
  render(<Shell />);
  expect(bell()).toHaveLength(1);
});

it('the settings card notices that notifications were allowed in the phone settings', () => {
  const { queryByRole, getByRole } = render(<RemindersCard uid="alice" />);
  expect(queryByRole('switch')).toBeNull();
  mocks.permission = 'default';
  act(() => { window.dispatchEvent(new Event('focus')); });
  expect(getByRole('switch')).not.toBeChecked();
});
