import { createSlice, type PayloadAction } from '@reduxjs/toolkit';
import { setExpenses } from '@/features/expenses/store/expensesSlice';

export interface SearchState {
  /** Whether the entries of ALL months are in the store; `failed` = only what this device holds */
  history: 'idle' | 'loading' | 'ready' | 'failed';
  /** Which read is under way: one overtaken by a wipe must not bring the entries back */
  run: number;
  /** When the last complete read ended, ms */
  readAt: number;
  /** How many results were asked for; kept while one of them is open. Applies to `query` only */
  shown: { query: string; expense?: number; income?: number };
}

const initialState: SearchState = { history: 'idle', run: 0, readAt: 0, shown: { query: '' } };

const searchSlice = createSlice({
  name: 'search',
  initialState,
  reducers: {
    historyReadStarted(state) {
      state.history = 'loading';
      state.run += 1;
    },
    historyReadEnded(state, action: PayloadAction<{ readAt: number | null }>) {
      state.history = action.payload.readAt === null ? 'failed' : 'ready';
      if (action.payload.readAt !== null) state.readAt = action.payload.readAt;
    },
    resultsShown(state, action: PayloadAction<{ query: string; kind: 'expense' | 'income'; limit: number }>) {
      const { query, kind, limit } = action.payload;
      state.shown = { ...(state.shown.query === query ? state.shown : { query }), [kind]: limit };
    },
  },
  extraReducers: (builder) => {
    // The whole list was replaced («delete all entries»)
    builder.addCase(setExpenses, (state) => ({ ...initialState, run: state.run + 1 }));
  },
});

export const { historyReadStarted, historyReadEnded, resultsShown } = searchSlice.actions;
export default searchSlice.reducer;
