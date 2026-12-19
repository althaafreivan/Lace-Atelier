import { memo } from 'react';
import { X } from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { useAppStore } from '../../store/useAppStore';
import { SPRING_SHEET, SpringPresence } from '../motion';

interface ShortcutRow {
  keys: string;
  desc: string;
}

const SHORTCUT_GROUPS: ReadonlyArray<{ title: string; rows: ShortcutRow[] }> = [
  {
    title: 'Selection & Edit',
    rows: [
      { keys: 'Ctrl+A', desc: 'Select All visible unlocked nodes' },
      { keys: 'Ctrl+Shift+A', desc: 'Deselect All' },
      { keys: 'Ctrl+C / X / V', desc: 'Copy / Cut / Paste (+16px)' },
      { keys: 'Ctrl+D', desc: 'Duplicate Selection' },
      { keys: 'Ctrl+G / Shift+G', desc: 'Group / Ungroup' },
      { keys: 'Del / Backspace', desc: 'Delete selected nodes' },
    ],
  },
  {
    title: 'Transform & Arrange',
    rows: [
      { keys: 'Arrow / Shift+Arrow', desc: 'Nudge 1px / 10px (1 Undo)' },
      { keys: 'Ctrl+] / [', desc: 'Forward / Backward' },
      { keys: 'Ctrl+Shift+] / [', desc: 'Bring to Front / Back' },
      { keys: 'Ctrl+Z / Shift+Z', desc: 'Undo / Redo' },
      { keys: 'Ctrl+Y', desc: 'Redo' },
      { keys: 'Ctrl+S', desc: 'Save .laceproj' },
    ],
  },
  {
    title: 'View & Navigation',
    rows: [
      { keys: 'Space + Drag', desc: 'Hand Pan' },
      { keys: 'Ctrl+0 / F', desc: 'Fit Master Tile' },
      { keys: 'Ctrl+1', desc: 'Zoom 100%' },
      { keys: 'O', desc: 'Toggle Offset 50% / Compare' },
      { keys: 'H', desc: 'Toggle Hem Guide / Lining' },
      { keys: 'G', desc: 'Toggle Grid & Snap' },
    ],
  },
  {
    title: 'Studio & Modes',
    rows: [
      { keys: 'R', desc: 'Roll Seed (in Studio)' },
      { keys: 'Tab', desc: 'Toggle side panels' },
      { keys: 'Ctrl+K', desc: 'Command Palette' },
      { keys: 'Esc', desc: 'Tiered exit / deselect' },
      { keys: '?', desc: 'Toggle this cheat-sheet' },
    ],
  },
];

export const ShortcutCheatSheet = memo(function ShortcutCheatSheet() {
  const { open, setOpen } = useAppStore(
    useShallow((s) => ({
      open: s.shortcutSheetOpen,
      setOpen: s.setShortcutSheetOpen,
    })),
  );

  return (
    <SpringPresence
      present={open}
      spring={SPRING_SHEET}
      from={{ x: 0, y: 10, scale: 0.97, opacity: 0 }}
      dataTestId="shortcut-cheat-sheet"
      style={{ zIndex: 'var(--z-modal)', backgroundColor: 'rgba(6, 6, 9, 0.56)' }}
      className="fixed inset-0 flex items-center justify-center p-6"
    >
      <div
        data-focus-scope="modal"
        onClick={() => setOpen(false)}
        className="flex h-full w-full items-center justify-center"
      >
        <div
          onClick={(e) => e.stopPropagation()}
          style={{
            width: '660px',
            maxWidth: '94vw',
            backgroundColor: 'var(--surface-solid-3)',
            boxShadow: 'var(--shadow-float-lg), var(--specular-hairline)',
            borderRadius: '18px',
            color: 'var(--text-primary)',
          }}
          className="flex flex-col gap-4 p-5"
        >
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-[13.5px] font-semibold tracking-tight">Keyboard Shortcuts</h2>
              <p style={{ color: 'var(--text-secondary)' }} className="text-[11px]">
                Context-scoped · Disabled automatically while typing in inputs
              </p>
            </div>
            <button
              type="button"
              aria-label="Close Shortcut Cheat-Sheet"
              onClick={() => setOpen(false)}
              style={{
                width: '28px',
                height: '28px',
                borderRadius: '8px',
                color: 'var(--text-secondary)',
              }}
              className="ui-control flex items-center justify-center hover:bg-[rgba(255,255,255,0.08)] hover:text-[var(--text-primary)]"
            >
              <X size={15} strokeWidth={1.6} />
            </button>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            {SHORTCUT_GROUPS.map((group) => (
              <div key={group.title} className="flex flex-col gap-1.5">
                <div
                  style={{ color: 'var(--text-secondary)' }}
                  className="text-[10.5px] font-semibold tracking-wider uppercase"
                >
                  {group.title}
                </div>
                <div className="flex flex-col gap-1">
                  {group.rows.map((row) => (
                    <div
                      key={row.keys}
                      style={{ backgroundColor: 'rgba(255, 255, 255, 0.03)', borderRadius: '8px' }}
                      className="flex items-center justify-between gap-2 px-2.5 py-1.5 text-[11.5px]"
                    >
                      <span style={{ color: 'var(--text-primary)' }} className="truncate">
                        {row.desc}
                      </span>
                      <kbd
                        style={{
                          color: 'var(--text-secondary)',
                          fontFamily: 'var(--font-mono)',
                          backgroundColor: 'rgba(255, 255, 255, 0.07)',
                          borderRadius: '5px',
                        }}
                        className="tabular-nums shrink-0 px-1.5 py-0.5 text-[10px]"
                      >
                        {row.keys}
                      </kbd>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </SpringPresence>
  );
});
