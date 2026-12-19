import { memo, useEffect, useRef } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useAppStore } from '../../store/useAppStore';
import { SPRING_SNAPPY, SpringPresence, type MotionValues } from '../motion';

const TOAST_DISMISS_MS = 1800;

function composeToastTransform(v: MotionValues): string {
  return `translate3d(-50%, ${v.y.toFixed(2)}px, 0) scale3d(${v.scaleX.toFixed(4)}, ${v.scaleY.toFixed(4)}, 1)`;
}

export const FloatingToast = memo(function FloatingToast() {
  const { toast, clearToast } = useAppStore(
    useShallow((s) => ({
      toast: s.toast,
      clearToast: s.clearToast,
    })),
  );

  const lastToastRef = useRef(toast);
  if (toast) {
    lastToastRef.current = toast;
  }

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => {
      clearToast();
    }, TOAST_DISMISS_MS);
    return () => clearTimeout(timer);
  }, [toast, clearToast]);

  const active = toast ?? lastToastRef.current;

  const dotColor =
    active?.kind === 'success'
      ? '#34D399'
      : active?.kind === 'warning'
        ? '#FBBF24'
        : '#8B9CFF';

  return (
    <SpringPresence
      present={Boolean(toast)}
      spring={SPRING_SNAPPY}
      from={{ x: 0, y: -10, scale: 0.95, opacity: 0 }}
      composeTransform={composeToastTransform}
      dataTestId="floating-toast"
      role="status"
      ariaLive="polite"
      style={{
        top: '44px',
        left: '50%',
        zIndex: 'var(--z-toast)',
        backgroundColor: 'var(--surface-solid-3)',
        boxShadow: 'var(--shadow-float-sm), var(--specular-hairline)',
        borderRadius: '999px',
        color: 'var(--text-primary)',
        pointerEvents: 'none',
      }}
      className="fixed flex items-center gap-2 px-3.5 py-1.5 text-[11.5px] font-medium whitespace-nowrap"
    >
      <span
        style={{ backgroundColor: dotColor }}
        className="inline-block h-1.5 w-1.5 rounded-full"
      />
      <span>{active?.text ?? ''}</span>
    </SpringPresence>
  );
});
