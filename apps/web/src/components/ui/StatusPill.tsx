import type { BookstoreStatus } from '@hkb/shared';
import { BOOKSTORE_STATUS_LABELS } from '@hkb/shared';

const TONE_CLASSES: Record<BookstoreStatus, string> = {
  OPEN: 'border-[#5f735f] bg-[#e5eadf] text-[#31452f]',
  TEMPORARILY_CLOSED: 'border-[#a37b3e] bg-[#f1e5cf] text-[#6a4a1c]',
  MOVED: 'border-[#a37b3e] bg-[#f1e5cf] text-[#6a4a1c]',
  PERMANENTLY_CLOSED: 'border-line bg-paper-deep text-ink-soft',
  UNKNOWN: 'border-line bg-cream text-ink-soft',
};

export function StatusPill({ status }: { status: BookstoreStatus }) {
  return (
    <span
      className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-medium tracking-[0.08em] ${TONE_CLASSES[status]}`}
    >
      <span aria-hidden="true" className="size-1.5 rounded-full bg-current opacity-70" />
      {BOOKSTORE_STATUS_LABELS[status]}
    </span>
  );
}
