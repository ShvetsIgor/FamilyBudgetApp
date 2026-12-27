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
}

const initialState: ExpensesState = {
  list: [],
  status: 'idle',
  hasMore: true,
  error: null,
  loadedMonths: [],
};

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
    },
    updateExpense(state, action: PayloadAction<SerializableExpense>) {
      const idx = state.list.findIndex((e) => e.id === action.payload.id);
      if (idx !== -1) state.list[idx] = action.payload;
    },
    removeExpense(state, action: PayloadAction<string>) {
      state.list = state.list.filter((e) => e.id !== action.payload);
    },
    mergeExpenses(state, action: PayloadAction<SerializableExpense[]>) {
      const existing = new Set(state.list.map((e) => e.id));
      const fresh = action.payload.filter((e) => !existing.has(e.id));
      state.list = [...action.payload, ...state.list.filter((e) => !action.payload.find((f) => f.id === e.id))];
      state.status = 'ready';
    },
    syncMonthExpenses(state, action: PayloadAction<MonthSync<SerializableExpense>>) {
      state.list = syncMonth(state.list, action.payload);
      if (action.payload.partial) return;
      if (!action.payload.otherMonth) state.status = 'ready';
      if (!state.loadedMonths.includes(action.payload.month)) state.loadedMonths.push(action.payload.month);
    },
    setMonthLoaded(state, action: PayloadAction<string>) {
      if (!state.loadedMonths.includes(action.payload)) state.loadedMonths.push(action.payload);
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

export const { setExpenses, prependExpense, updateExpense, removeExpense, mergeExpenses, syncMonthExpenses, setMonthLoaded, setStatus, setHasMore, remapExpenseCategories } =
  expensesSlice.actions;
export default expensesSlice.reducer;
