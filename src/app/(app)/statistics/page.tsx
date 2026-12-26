import { redirect } from 'next/navigation';

/** Statistics and analytics are one screen now; old links and bookmarks still work. */
export default function StatisticsPage() {
  redirect('/analytics');
}
