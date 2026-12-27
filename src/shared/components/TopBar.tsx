'use client';

import { usePathname, useRouter } from 'next/navigation';
import { Sun, Moon, WifiOff, RefreshCw, Plus, Bell } from 'lucide-react';
import { useAppSelector, useAppDispatch } from '@/store/store';
import { SearchField } from '@/features/search/SearchField';
import { setDarkMode, setEntrySearch } from '@/features/ui/store/uiSlice';
import { openQuickAdd } from '@/features/quickadd/store/quickAddSlice';
import { useT } from '@/shared/hooks/useT';

const PAGE_TITLE_KEYS: Record<string, string> = {
  '/home': 'nav.overview',
  '/expenses': 'nav.transactions',
  '/budget': 'nav.budget',
  '/income': 'nav.income',
  '/analytics': 'nav.reports',
  '/categories': 'nav.categories',
  '/savings': 'nav.savings',
  '/recurring': 'nav.recurring',
  '/account': 'nav.settings',
};

function getPageTitleKey(pathname: string): string {
  for (const [prefix, key] of Object.entries(PAGE_TITLE_KEYS)) {
    if (pathname === prefix || pathname.startsWith(prefix + '/')) return key;
  }
  return 'nav.overview';
}

interface TopBarProps {
  onBell: () => void;
}

export function TopBar({ onBell }: TopBarProps) {
  const dispatch = useAppDispatch();
  const pathname = usePathname();
  const router = useRouter();
  const { isDarkMode, isOffline, isSyncing } = useAppSelector((s) => s.ui);
  const user = useAppSelector((s) => s.auth.user);
  const t = useT();

  const isHome = pathname === '/home';
  const isEntryList = pathname === '/expenses' || pathname === '/income';
  const firstName = user?.name?.split(' ')[0] || '';

  const title = isHome && firstName
    ? `${t('topbar.greeting').replace('{name}', firstName)} ✨`
    : t(getPageTitleKey(pathname));

  return (
    <header className="hidden lg:flex h-16 shrink-0 items-center gap-4 border-b border-border bg-background/95 backdrop-blur-sm px-6">
      {/* Title */}
      <h1 className="text-lg font-bold text-foreground shrink-0 min-w-[160px]">{title}</h1>

      {isEntryList && <SearchField className="max-w-[360px] flex-1" />}

      <div className="ml-auto flex items-center gap-2">
        {isOffline && (
          <div className="flex items-center gap-1.5 rounded-full bg-muted px-3 py-1">
            <WifiOff className="h-3.5 w-3.5 text-muted-foreground" />
            <span className="text-xs text-muted-foreground">{t('common.offline')}</span>
          </div>
        )}
        {isSyncing && !isOffline && (
          <RefreshCw className="h-4 w-4 animate-spin text-muted-foreground" />
        )}

        <button
          onClick={onBell}
          className="rounded-full p-2.5 transition-colors hover:bg-muted text-muted-foreground relative"
          aria-label={t('notifications.title')}
        >
          <Bell className="h-5 w-5" />
        </button>

        <button
          onClick={() => dispatch(setDarkMode(!isDarkMode))}
          className="rounded-full p-2 transition-colors hover:bg-muted text-muted-foreground"
          aria-label="Toggle dark mode"
        >
          {isDarkMode ? <Sun className="h-5 w-5" /> : <Moon className="h-5 w-5" />}
        </button>

        <button
          onClick={() => { router.push('/expenses'); dispatch(setEntrySearch('')); dispatch(openQuickAdd({ tab: 'expense' })); }}
          className="flex items-center gap-2 rounded-xl bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground hover:bg-primary/90 active:scale-[0.98] transition-all shadow-sm shadow-primary/30"
        >
          <Plus className="h-4 w-4" />
          {t('topbar.addTransaction')}
        </button>
      </div>
    </header>
  );
}
