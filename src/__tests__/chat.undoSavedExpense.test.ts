import { beforeEach, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => ({ fetch: vi.fn(), remove: vi.fn(), message: vi.fn() }));
vi.mock('@/features/expenses/services/expensesService', () => ({ fetchExpenseById: m.fetch, deleteExpense: m.remove }));
vi.mock('@/features/chat/services/messagesService', () => ({ deleteMessage: m.message }));
import { undoSavedExpense } from '@/features/chat/services/undoSavedExpense';

const input = { userId: 'u', expenseId: 'e1', messageIds: ['card', 'text'] };
beforeEach(() => {
  m.fetch.mockReset().mockResolvedValue({ id: 'e1' });
  m.remove.mockReset().mockResolvedValue({ recurring: null });
  m.message.mockReset().mockResolvedValue(undefined);
});

it('deletes an expense whose month is not loaded', async () => {
  await undoSavedExpense(input);
  expect(m.remove).toHaveBeenCalledWith('u', { id: 'e1' });
  expect(m.message.mock.calls.map(([, id]) => id)).toEqual(['card', 'text']);
});
it('keeps the card when the expense could not be deleted', async () => {
  m.remove.mockRejectedValue(new Error('unavailable'));
  await expect(undoSavedExpense(input)).rejects.toThrow('unavailable');
  expect(m.message).not.toHaveBeenCalled();
});
it('keeps the card when the expense could not be read', async () => {
  m.fetch.mockRejectedValue(new Error('offline'));
  await expect(undoSavedExpense(input)).rejects.toThrow('offline');
  expect(m.message).not.toHaveBeenCalled();
});
it('clears the card of an expense that is already gone', async () => {
  m.fetch.mockRejectedValue(new Error('expense-not-found'));
  await undoSavedExpense(input);
  expect(m.remove).not.toHaveBeenCalled();
  expect(m.message).toHaveBeenCalledTimes(2);
});
it('joins a second tap to the first', async () => {
  await Promise.all([undoSavedExpense(input), undoSavedExpense(input)]);
  expect(m.remove).toHaveBeenCalledTimes(1);
});
