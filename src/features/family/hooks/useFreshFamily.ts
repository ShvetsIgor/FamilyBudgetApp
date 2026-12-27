import { useCallback, useEffect, useRef } from 'react';
import { useAppDispatch, useAppSelector, useAppStore } from '@/store/store';
import { useReturnCount } from '@/shared/hooks/useReturnCount';
import { fetchFamily, fetchFamilyMembers } from '../services/familyService';
import { setFamily, setFamilyBudget, setMembers } from '../store/familySlice';

/**
 * The family is read once per launch, but the limit may have been changed and
 * people may have joined or left since: read it again where it is shown.
 * Returns a way to drop the answer under way, so it cannot undo a limit saved
 * here in the meantime.
 */
export function useFreshFamily(): () => void {
  const dispatch = useAppDispatch();
  const appStore = useAppStore();
  const familyId = useAppSelector((s) => s.family.family?.id);
  const returns = useReturnCount(familyId !== undefined);
  const run = useRef(0);
  const drop = useCallback(() => { run.current += 1; }, []);

  useEffect(() => {
    if (!familyId) return;
    const mine = ++run.current;
    void (async () => {
      const family = await fetchFamily(familyId);
      if (!family || mine !== run.current) return;
      const allKnown = () => {
        const known = appStore.getState().family.members.map((m) => m.id);
        return known.length === family.memberIds.length && family.memberIds.every((id) => known.includes(id));
      };
      const members = allKnown() ? null : await fetchFamilyMembers(family.memberIds);
      if (mine !== run.current || appStore.getState().family.family?.id !== familyId) return;
      // At launch the app loads the members itself: an equal new list would make every screen read again
      if (!members || allKnown()) {
        dispatch(setFamilyBudget({ familyId, budget: family.budget ?? null }));
        return;
      }
      dispatch(setFamily(family));
      dispatch(setMembers(members));
    })().catch(() => { /* what was read at launch stays on screen */ });
    return drop;
  }, [familyId, returns, dispatch, appStore, drop]);

  return drop;
}
