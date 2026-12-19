import { memo, useEffect } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useAppStore } from '../../store/useAppStore';

const TOAST_DISMISS_MS = 1800;

export const FloatingToast = memo(function FloatingToast() {
  const { toast, clearToast } = useAppStore(
    useShallow((s) => ({
      toast: s.toast,
      clearToast: s.clearToast,
    })),
  );

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => {
      clearToast();
    }, TOAST_DISMISS_MS);
    return () => clearTimeout(timer);
  }, [toast, clearToast]);

  if (!toast) return null;

  const dotColor =
    toast.kind === 'success'
      ? '#34D399'
      : toast.kind === 'warning'
        ? '#FBBF24'
        : '#8B9CFF';

  return (
    <div
      key={toast.id}
      data-testid="floating-toast"
      role="status"
      aria-live="polite"
      style={{
        top: '44px',
        left: '50%',
        zIndex: 'var(--z-toast)',
        backgroundColor: 'var(--surface-elev-3)',
        boxShadow: 'var(--shadow-float-sm), var(--specular-hairline)',
        borderRadius: '999px',
        color: 'var(--text-primary)',
      }}
      className="ui-toast-pill pointer-events-none fixed flex items-center gap-2 px-3.5 py-1.5 text-[11.5px] font-medium whitespace-nowrap"
    >
      <span
        style={{ backgroundColor: dotColor }}
        className="inline-block h-1.5 w-1.5 rounded-full"
      />
      <span>{toast.text}</span>
    </div>
  );
});
