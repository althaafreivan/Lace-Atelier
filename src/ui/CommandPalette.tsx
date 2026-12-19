import { useEffect, useMemo, useRef, useState } from 'react';
import { Search } from 'lucide-react';
import { SPRING_SHEET, SpringPresence } from './motion';

export interface PaletteCommand {
  id: string;
  label: string;
  category: string;
  shortcut?: string;
  run: () => void;
}

interface CommandPaletteProps {
  open: boolean;
  commands: PaletteCommand[];
  onClose: () => void;
}

function fuzzyMatch(query: string, text: string): number {
  const q = query.trim().toLowerCase();
  if (!q) return 1;
  const t = text.toLowerCase();
  const idx = t.indexOf(q);
  if (idx >= 0) return 100 - idx;

  let qi = 0;
  let score = 0;
  for (let i = 0; i < t.length && qi < q.length; i++) {
    if (t[i] === q[qi]) {
      qi += 1;
      score += 2;
    }
  }
  return qi === q.length ? score : 0;
}

export function CommandPalette({ open, commands, onClose }: CommandPaletteProps) {
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (open) {
      setQuery('');
      setActiveIndex(0);
      setTimeout(() => inputRef.current?.focus(), 0);
    }
  }, [open]);

  const filtered = useMemo(() => {
    return commands
      .map((cmd) => ({
        cmd,
        score: fuzzyMatch(query, `${cmd.category} ${cmd.label}`),
      }))
      .filter((entry) => entry.score > 0)
      .sort((a, b) => b.score - a.score)
      .map((entry) => entry.cmd);
  }, [commands, query]);

  const execute = (cmd: PaletteCommand | undefined) => {
    if (!cmd) return;
    onClose();
    cmd.run();
  };

  return (
    <SpringPresence
      present={open}
      spring={SPRING_SHEET}
      from={{ x: 0, y: 10, scale: 0.97, opacity: 0 }}
      style={{ zIndex: 'var(--z-modal)', backgroundColor: 'rgba(0, 0, 0, 0.56)' }}
      className="fixed inset-0 flex items-start justify-center pt-20"
    >
      <div
        className="flex h-full w-full items-start justify-center"
        onClick={onClose}
      >
        <div
          style={{
            backgroundColor: 'var(--surface-solid-3)',
            boxShadow: 'var(--shadow-float-lg), var(--specular-hairline)',
            borderRadius: '16px',
            color: 'var(--text-primary)',
          }}
          className="w-full max-w-md overflow-hidden"
          onClick={(e) => e.stopPropagation()}
        >
          <div
            style={{ boxShadow: 'inset 0 -1px 0 var(--menu-divider)' }}
            className="flex items-center gap-2 px-3 py-2.5"
          >
          <Search size={14} strokeWidth={1.5} style={{ color: 'var(--text-secondary)' }} />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setActiveIndex(0);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.preventDefault();
                onClose();
              } else if (e.key === 'ArrowDown') {
                e.preventDefault();
                setActiveIndex((i) => Math.min(filtered.length - 1, i + 1));
              } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                setActiveIndex((i) => Math.max(0, i - 1));
              } else if (e.key === 'Enter') {
                e.preventDefault();
                execute(filtered[activeIndex]);
              }
            }}
            placeholder="Type a command (e.g. Flatten, Export, Scallop, Reset Camera)..."
            style={{ color: 'var(--text-primary)' }}
            className="w-full bg-transparent text-[12px] placeholder:text-[var(--text-muted)] focus:outline-none"
          />
        </div>

        <div className="max-h-72 overflow-y-auto p-1.5">
          {filtered.length === 0 && (
            <div style={{ color: 'var(--text-muted)' }} className="px-3 py-4 text-center text-[11px]">
              No matching commands
            </div>
          )}
          {filtered.map((cmd, idx) => {
            const active = idx === activeIndex;
            return (
              <button
                key={cmd.id}
                type="button"
                onClick={() => execute(cmd)}
                onMouseEnter={() => setActiveIndex(idx)}
                style={{
                  backgroundColor: active ? 'var(--accent-subtle)' : 'transparent',
                  color: active ? 'var(--text-primary)' : 'var(--text-secondary)',
                  borderRadius: 'var(--radius-sm)',
                }}
                className="ui-control flex w-full items-center justify-between px-2.5 py-2 text-left text-[11px]"
              >
                <div className="flex items-center gap-2">
                  <span
                    style={{
                      backgroundColor: 'var(--bg-control)',
                      color: 'var(--text-secondary)',
                      borderRadius: '3px',
                    }}
                    className="px-1.5 py-0.5 text-[10px]"
                  >
                    {cmd.category}
                  </span>
                  <span>{cmd.label}</span>
                </div>
                {cmd.shortcut && (
                  <kbd
                    style={{
                      color: 'var(--text-secondary)',
                      fontFamily: 'var(--font-mono)',
                    }}
                    className="text-[10px]"
                  >
                    {cmd.shortcut}
                  </kbd>
                )}
              </button>
            );
          })}
        </div>
        </div>
      </div>
    </SpringPresence>
  );
}
