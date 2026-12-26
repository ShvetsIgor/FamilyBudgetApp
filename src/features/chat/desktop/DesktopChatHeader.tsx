'use client';
import { useT } from '@/shared/hooks/useT';
import { Search, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { StickerIcon } from '@/features/categories/components/CategoryIcon';
import { useChatTokens } from '@/features/chat/styles/useChatTokens';
import { CommandPalette } from './CommandPalette';
import { useClearChat } from '@/features/chat/hooks/useClearChat';

export function DesktopChatHeader() {
  const t = useT();
  const C = useChatTokens();
  const [cmdOpen, setCmdOpen] = useState(false);
  const handleClearChat = useClearChat();

  return (
    <>
      <div
        className="h-16 shrink-0 flex items-center gap-3.5 px-6 border-b border-border"
        style={{ background: C.bg }}
      >
        {/* Avatar */}
        <div
          className="h-10 w-10 rounded-xl flex items-center justify-center shrink-0"
          style={{ background: `radial-gradient(circle at 30% 30%, ${C.primaryTint}, ${C.primary}33)` }}
        >
          <StickerIcon icon="piggy" color={C.primary} className="h-7 w-7" />
        </div>

        {/* Title */}
        <div className="flex-1 min-w-0">
          <p className="text-[15px] font-black leading-tight" style={{ color: C.fg }}>
            {t('chat.desktop.personalBudget')}
          </p>
        </div>

        {/* Clear chat */}
        <button
          onClick={() => void handleClearChat()}
          className="h-9 w-9 rounded-xl flex items-center justify-center transition-colors hover:bg-black/5"
          style={{ color: C.sub }}
          title={t('chat.clearChat')}
          aria-label={t('chat.clearChat')}
        >
          <Trash2 className="h-[18px] w-[18px]" />
        </button>

        {/* Search */}
        <button
          onClick={() => setCmdOpen(true)}
          className="h-9 w-9 rounded-xl flex items-center justify-center transition-colors hover:bg-black/5"
          style={{ color: C.sub }}
          title={t('chat.desktop.searchShortcut')}
        >
          <Search className="h-[18px] w-[18px]" />
        </button>
      </div>

      {cmdOpen && <CommandPalette onClose={() => setCmdOpen(false)} />}
    </>
  );
}
