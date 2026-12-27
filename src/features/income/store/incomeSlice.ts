import { createSlice, PayloadAction } from '@reduxjs/toolkit';
import type { SerializableIncome } from '@/shared/types';
import { syncMonth, type MonthSync } from '@/shared/utils/syncMonth';

interface IncomeState {
  list: SerializableIncome[];
  status: 'idle' | 'loading' | 'ready' | 'error';
}

const initialState: IncomeState = { list: [], status: 'idle' };

const incomeSlice = createSlice({
  name: 'income',
  initialState,
  reducers: {
    setIncome(state, action: PayloadAction<SerializableIncome[]>) {
      state.list = action.payload;
      state.status = 'ready';
    },
    prependIncome(state, action: PayloadAction<SerializableIncome>) {
      state.list = [action.payload, ...state.list.filter(item => item.id !== action.payload.id)];
    },
    updateIncome(state, action: PayloadAction<SerializableIncome>) {
      const idx = state.list.findIndex((i) => i.id === action.payload.id);
      if (idx !== -1) state.list[idx] = action.payload;
    },
    removeIncome(state, action: PayloadAction<string>) {
      state.list = state.list.filter((i) => i.id !== action.payload);
    },
    syncMonthIncome(state, action: PayloadAction<MonthSync<SerializableIncome>>) {
      state.list = syncMonth(state.list, action.payload);
      if (!action.payload.otherMonth && !action.payload.partial) state.status = 'ready';
    },
    setIncomeStatus(state, action: PayloadAction<IncomeState['status']>) {
      state.status = action.payload;
    },
  },
});

export const { setIncome, prependIncome, updateIncome, removeIncome, syncMonthIncome, setIncomeStatus } = incomeSlice.actions;
export default incomeSlice.reducer;
