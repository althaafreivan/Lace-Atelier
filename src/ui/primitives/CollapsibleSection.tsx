import { useState, type ReactNode } from 'react';
import { ChevronRight } from 'lucide-react';

export interface CollapsibleSectionProps {
  title: string;
  defaultOpen?: boolean;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  rightSlot?: ReactNode;
  children: ReactNode;
}

export function CollapsibleSection({
  title,
  defaultOpen = true,
  open: controlledOpen,
  onOpenChange,
  rightSlot,
  children,
}: CollapsibleSectionProps) {
  const [uncontrolledOpen, setUncontrolledOpen] = useState(defaultOpen);
  const isOpen = controlledOpen !== undefined ? controlledOpen : uncontrolledOpen;

  const toggle = () => {
    const next = !isOpen;
    if (controlledOpen === undefined) {
      setUncontrolledOpen(next);
    }
    onOpenChange?.(next);
  };

  return (
    <section style={{ borderTop: '1px solid var(--border-subtle)' }}>
      <div className="flex h-[30px] items-center justify-between px-3">
        <button
          type="button"
          onClick={toggle}
          aria-expanded={isOpen}
          style={{ color: 'var(--text-secondary)' }}
          className="ui-control flex min-w-0 flex-1 items-center gap-1.5 py-1 text-left text-[11px] font-medium hover:text-[var(--text-primary)]"
        >
          <ChevronRight
            size={12}
            strokeWidth={1.75}
            style={{
              transform: isOpen ? 'rotate(90deg)' : 'rotate(0deg)',
            }}
            className="ui-section-chevron shrink-0"
          />
          <span className="truncate">{title}</span>
        </button>
        {rightSlot ? <div className="ml-2 shrink-0">{rightSlot}</div> : null}
      </div>

      <div
        style={{
          gridTemplateRows: isOpen ? '1fr' : '0fr',
        }}
        className="ui-section-grid"
      >
        <div className="overflow-hidden">
          <div className="flex flex-col gap-2 px-3 pb-3">{children}</div>
        </div>
      </div>
    </section>
  );
}
