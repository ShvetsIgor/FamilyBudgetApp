import { createSlice, PayloadAction } from '@reduxjs/toolkit';
import type { SerializableExpense } from '@/shared/types';
import { syncMonth, type MonthSync } from '@/shared/utils/syncMonth';

interface ExpensesState {
  list: SerializableExpense[];
  status: 'idle' | 'loading' | 'ready' | 'error';
  hasMore: boolean;
  error: string | null;
  /** Months read in full this session: their totals can be shown at once */
  loadedMonths: string[];
  /** Those of them the server answered for: a month from this device's cache may lack entries */
  completeMonths: string[];
  /** Deleted here this session. The device's cache, and the server until it hears of it, still return them */
  deletedIds: string[];
}

const initialState: ExpensesState = {
  list: [],
  status: 'idle',
  hasMore: true,
  error: null,
  loadedMonths: [],
  completeMonths: [],
  deletedIds: [],
};

function noteMonth(state: ExpensesState, month: string, complete: boolean) {
  if (!state.loadedMonths.includes(month)) state.loadedMonths.push(month);
  if (complete && !state.completeMonths.includes(month)) state.completeMonths.push(month);
}

const expensesSlice = createSlice({
  name: 'expenses',
  initialState,
  reducers: {
    setExpenses(state, action: PayloadAction<SerializableExpense[]>) {
      state.list = action.payload;
      state.status = 'ready';
    },
    prependExpense(state, action: PayloadAction<SerializableExpense>) {
      state.list = [action.payload, ...state.list.filter(item => item.id !== action.payload.id)];
      state.deletedIds = state.deletedIds.filter((id) => id !== action.payload.id);
    },
    updateExpense(state, action: PayloadAction<SerializableExpense>) {
      const idx = state.list.findIndex((e) => e.id === action.payload.id);
      if (idx !== -1) state.list[idx] = action.payload;
    },
    removeExpense(state, action: PayloadAction<string>) {
      state.list = state.list.filter((e) => e.id !== action.payload);
      state.deletedIds.push(action.payload);
    },
    /** Not on the server any more: taken off the list, but not deleted here */
    forgetExpenses(state, action: PayloadAction<string[]>) {
      state.list = state.list.filter((e) => !action.payload.includes(e.id));
    },
    mergeExpenses(state, action: PayloadAction<SerializableExpense[]>) {
      // An entry still being sent is newer here than whatever the read found
      const pending = new Set(state.list.filter((e) => e.pending).map((e) => e.id));
      const incoming = action.payload.filter((e) => !pending.has(e.id));
      const ids = new Set(incoming.map((e) => e.id));
      state.list = [...incoming, ...state.list.filter((e) => !ids.has(e.id))];
      state.status = 'ready';
    },
    /** Only entries still in the list: one deleted meanwhile must not return */
    markExpensesSecret(state, action: PayloadAction<string[]>) {
      const ids = new Set(action.payload);
      state.list.forEach((e) => { if (ids.has(e.id)) e.privacy = 'secret'; });
    },
    syncMonthExpenses(state, action: PayloadAction<MonthSync<SerializableExpense>>) {
      state.list = syncMonth(state.list, action.payload, state.deletedIds);
      if (action.payload.partial) return;
      if (!action.payload.otherMonth) state.status = 'ready';
      noteMonth(state, action.payload.month, true);
    },
    setMonthLoaded(state, action: PayloadAction<{ month: string; complete: boolean }>) {
      noteMonth(state, action.payload.month, action.payload.complete);
    },
    setStatus(state, action: PayloadAction<ExpensesState['status']>) {
      state.status = action.payload;
    },
    setHasMore(state, action: PayloadAction<boolean>) {
      state.hasMore = action.payload;
    },
    remapExpenseCategories(state, action: PayloadAction<Record<string, string>>) {
      const map = action.payload;
      state.list = state.list.map((e) => ({
        ...e,
        categoryId: map[e.categoryId] ?? e.categoryId,
      }));
    },
  },
});

export const { setExpenses, prependExpense, updateExpense, removeExpense, forgetExpenses, mergeExpenses, markExpensesSecret, syncMonthExpenses, setMonthLoaded, setStatus, setHasMore, remapExpenseCategories } =
  expensesSlice.actions;
export default expensesSlice.reducer;
