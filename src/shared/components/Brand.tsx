import Image from 'next/image';
import { cn } from '@/shared/utils/cn';

/** The app's mark and name, the same in the phone header and the desktop sidebar. */
export function Brand({ className }: { className?: string }) {
  return (
    <span className={cn('flex items-center gap-2', className)}>
      <Image src="/logo-mark.svg" alt="" width={32} height={32} priority className="h-8 w-8" />
      <span className="font-extrabold leading-none tracking-tight">
        <span className="text-primary">family</span>
        <span className="text-foreground/40">.</span>
        <span className="text-foreground">budget</span>
      </span>
    </span>
  );
}
