import { useCallback } from 'react';
import { useAppDispatch, useAppSelector } from '@/store/store';
import { useT } from '@/shared/hooks/useT';
import { clearAllMessages } from '@/features/chat/services/messagesService';
import { setMessages } from '@/features/chat/store/chatSlice';

/** Asks, then deletes the chat history. Resolves to true only when it is really gone. */
export function useClearChat() {
  const t = useT();
  const dispatch = useAppDispatch();
  const userId = useAppSelector((s) => s.auth.user?.id);

  return useCallback(async () => {
    if (!userId || !window.confirm(t('chat.confirmClearChat'))) return false;
    try {
      await clearAllMessages(userId);
      dispatch(setMessages([]));
      return true;
    } catch {
      window.alert(t('common.error'));
      return false;
    }
  }, [userId, dispatch, t]);
}
