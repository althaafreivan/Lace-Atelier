import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const SRC_ROOT = resolve(process.cwd(), 'src');
const UI_ROOT = resolve(SRC_ROOT, 'ui');

function walkFiles(dir: string, exts: string[], skipTests = false): string[] {
  const results: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    const st = statSync(full);
    if (st.isDirectory()) {
      if (skipTests && entry === '__tests__') continue;
      results.push(...walkFiles(full, exts, skipTests));
    } else if (exts.some((ext) => entry.endsWith(ext))) {
      results.push(full);
    }
  }
  return results;
}

function relPath(abs: string): string {
  return abs.replace(SRC_ROOT, 'src').replace(/\\/g, '/');
}

describe('V8 UI Hygiene & GPU-Only Motion Guardrails', () => {
  it('contains zero transition: all or transition-all in src/ui/', () => {
    const files = walkFiles(UI_ROOT, ['.ts', '.tsx', '.css']);
    const hits: string[] = [];

    for (const file of files) {
      const content = readFileSync(file, 'utf8');
      if (/transition\s*:\s*all\b/i.test(content) || /\btransition-all\b/.test(content)) {
        hits.push(relPath(file));
      }
    }

    expect(hits).toEqual([]);
  });

  it('contains zero forbidden CSS layout/paint property transitions in src/ui/', () => {
    const cssFiles = walkFiles(UI_ROOT, ['.css', '.tsx', '.ts']);
    const forbiddenProps = [
      'width',
      'height',
      'top',
      'left',
      'right',
      'bottom',
      'margin',
      'padding',
      'border-radius',
      'box-shadow',
      'backdrop-filter',
      'grid-template-rows',
    ];
    const propRegex = new RegExp(`transition\\s*:[^;{}]*\\b(${forbiddenProps.join('|')})\\b`, 'i');
    const hits: string[] = [];

    for (const file of cssFiles) {
      const content = readFileSync(file, 'utf8');
      const m = content.match(propRegex);
      if (m) {
        hits.push(`${relPath(file)}: ${m[0].trim()}`);
      }
    }

    expect(hits).toEqual([]);
  });

  it('enforces Zero Hard Border Ban (no 1px solid panel/control borders) in src/ui/', () => {
    const files = walkFiles(UI_ROOT, ['.ts', '.tsx', '.css']);
    const hits: string[] = [];

    for (const file of files) {
      const content = readFileSync(file, 'utf8');
      const lines = content.split(/\r?\n/);
      lines.forEach((line, idx) => {
        const trimmed = line.trim();
        if (trimmed.startsWith('//') || trimmed.startsWith('/*') || trimmed.startsWith('*')) return;
        if (/1px\s+solid\b/i.test(line)) {
          hits.push(`${relPath(file)}:${idx + 1}: ${trimmed}`);
        }
      });
    }

    expect(hits).toEqual([]);
  });

  it('enforces controlled backdrop blur rules in TSX and tokens.css', () => {
    const tsxFiles = walkFiles(UI_ROOT, ['.tsx']);
    const inlineBlurHits: string[] = [];

    for (const file of tsxFiles) {
      const content = readFileSync(file, 'utf8');
      if (/\b(backdropFilter|WebkitBackdropFilter)\s*:/.test(content)) {
        inlineBlurHits.push(relPath(file));
      }
    }

    expect(inlineBlurHits).toEqual([]);

    const tokensCss = readFileSync(join(UI_ROOT, 'tokens.css'), 'utf8');
    expect(tokensCss).toContain('.glass-surface');
    expect(tokensCss).toContain('.glass-surface .glass-surface');
    expect(tokensCss).toContain('prefers-reduced-transparency: reduce');
    expect(tokensCss).toContain('data-vibrancy-degraded="true"');

    // Verify blur radii stay strictly <= 20px
    const blurMatches = Array.from(tokensCss.matchAll(/--glass-blur(?:-[a-z]+)?\s*:\s*(\d+)px/g));
    expect(blurMatches.length).toBeGreaterThanOrEqual(1);
    for (const match of blurMatches) {
      const px = Number(match[1]);
      expect(px).toBeLessThanOrEqual(20);
    }
  });

  it('maintains zero global V8 ban-list violations across non-test src/', () => {
    const files = walkFiles(SRC_ROOT, ['.ts', '.tsx', '.css'], true);
    const rules: Array<{ name: string; regex: RegExp }> = [
      { name: '@ts-ignore', regex: /@ts-ignore/ },
      { name: '@ts-expect-error', regex: /@ts-expect-error/ },
      { name: 'as any', regex: /\bas\s+any\b/ },
      { name: 'input type="range"', regex: /type=["']range["']/ },
      { name: 'input type="number"', regex: /type=["']number["']/ },
      { name: 'bg-slate-*', regex: /\bbg-slate-/ },
      { name: 'Math.random()', regex: /Math\.random\s*\(/ },
      { name: 'console.log()', regex: /console\.log\s*\(/ },
      { name: 'empty catch {}', regex: /catch\s*\{\s*\}/ },
    ];

    const hits: string[] = [];
    for (const file of files) {
      const content = readFileSync(file, 'utf8');
      for (const rule of rules) {
        if (rule.regex.test(content)) {
          hits.push(`${rule.name} in ${relPath(file)}`);
        }
      }
    }

    expect(hits).toEqual([]);
  });

  it('enforces Phase 4 Canvas-First & Unified Hero Viewport architecture', () => {
    const floatingDock = readFileSync(join(UI_ROOT, 'chrome', 'FloatingDock.tsx'), 'utf8');
    const topCapsule = readFileSync(join(UI_ROOT, 'chrome', 'TopCapsuleBar.tsx'), 'utf8');
    const botanicalHero = readFileSync(join(UI_ROOT, 'BotanicalHeroViewport.tsx'), 'utf8');
    const botanicalDrawer = readFileSync(join(UI_ROOT, 'BotanicalStudioDrawer.tsx'), 'utf8');
    const appShell = readFileSync(join(UI_ROOT, 'AppShell.tsx'), 'utf8');

    expect(floatingDock).toContain('dock-slot-select');
    expect(floatingDock).toContain('dock-lace-roll');
    expect(floatingDock).toContain('dock-bot-split');
    expect(topCapsule).toContain('SharedPillIndicator');
    expect(topCapsule).toContain('btn-history-popover');
    expect(botanicalHero).toContain('clipPath');
    expect(botanicalHero).toContain('--botanical-split');
    expect(botanicalDrawer).not.toMatch(/<canvas\b/);
    expect(appShell).not.toContain('ToolbarLeft');
    expect(appShell).not.toContain('HistoryDebugBar');
    expect(appShell).not.toContain('StatusBar');
    expect(appShell).toContain('FloatingDock');
    expect(appShell).toContain('TopCapsuleBar');
    expect(appShell).toContain('BotanicalHeroViewport');
  });

  it('enforces Phase 5 Freeform Seed UI wiring and selectable DNA code', () => {
    const laceDrawer = readFileSync(join(UI_ROOT, 'LaceShuiDrawer.tsx'), 'utf8');
    const floatingDock = readFileSync(join(UI_ROOT, 'chrome', 'FloatingDock.tsx'), 'utf8');
    expect(laceDrawer).toContain('Freeform Seed');
    expect(laceDrawer).toContain('Curated Presets');
    expect(laceDrawer).toContain('data-selectable-text="true"');
    expect(laceDrawer).toContain('freeform-dna-code');
    expect(laceDrawer).toContain('GENE_KEYS');
    expect(floatingDock).toContain('GENE_KEYS');
    expect(floatingDock).toContain('rollFreeformGene');
  });

  it('enforces V8.1 Phase A ErrorBoundary coverage and true-center TopCapsuleBar grid', () => {
    const errorBoundary = readFileSync(join(UI_ROOT, 'chrome', 'ErrorBoundary.tsx'), 'utf8');
    const mainTsx = readFileSync(join(SRC_ROOT, 'main.tsx'), 'utf8');
    const appShell = readFileSync(join(UI_ROOT, 'AppShell.tsx'), 'utf8');
    const topCapsule = readFileSync(join(UI_ROOT, 'chrome', 'TopCapsuleBar.tsx'), 'utf8');
    const botanicalHero = readFileSync(join(UI_ROOT, 'BotanicalHeroViewport.tsx'), 'utf8');

    expect(errorBoundary).toContain('export class ErrorBoundary');
    expect(errorBoundary).toContain('export function ViewportErrorBoundary');
    expect(mainTsx).toContain('<ErrorBoundary');
    expect(appShell).toContain('<ViewportErrorBoundary');
    expect(topCapsule).toContain('minmax(0, 1fr) auto minmax(0, 1fr)');
    expect(botanicalHero).not.toContain('activePreviewBitmapRef');
    expect(botanicalHero).toContain('isImageBitmapUsable');
  });

  it('enforces V8.1 Phase B fluid morph architecture and preserves Phase A invariants', () => {
    const motionIndex = readFileSync(join(UI_ROOT, 'motion', 'index.ts'), 'utf8');
    const modeMorph = readFileSync(join(UI_ROOT, 'motion', 'ModeMorphStage.tsx'), 'utf8');
    const specular = readFileSync(join(UI_ROOT, 'motion', 'SpecularSurface.tsx'), 'utf8');
    const slidingRow = readFileSync(join(UI_ROOT, 'motion', 'SlidingRowHighlight.tsx'), 'utf8');
    const springPresence = readFileSync(join(UI_ROOT, 'motion', 'SpringPresence.tsx'), 'utf8');
    const appShell = readFileSync(join(UI_ROOT, 'AppShell.tsx'), 'utf8');
    const topCapsule = readFileSync(join(UI_ROOT, 'chrome', 'TopCapsuleBar.tsx'), 'utf8');
    const floatingDock = readFileSync(join(UI_ROOT, 'chrome', 'FloatingDock.tsx'), 'utf8');
    const contextMenu = readFileSync(join(UI_ROOT, 'chrome', 'ContextMenuHost.tsx'), 'utf8');
    const layerPanel = readFileSync(join(UI_ROOT, 'LayerPanel.tsx'), 'utf8');
    const botanicalHero = readFileSync(join(UI_ROOT, 'BotanicalHeroViewport.tsx'), 'utf8');
    const fillSlider = readFileSync(join(UI_ROOT, 'primitives', 'FillSlider.tsx'), 'utf8');

    // Exports & single WebGL context
    expect(motionIndex).toContain('ModeMorphStage');
    expect(motionIndex).toContain('SpecularSurface');
    expect(motionIndex).toContain('SlidingRowHighlight');
    expect(appShell).toContain('<ModeMorphStage');
    expect((appShell.match(/<SkirtViewport\b/g) ?? []).length).toBe(1);

    // Bitmap lifecycle ownership invariant preserved
    expect(modeMorph).not.toContain('.close(');
    expect(botanicalHero).not.toMatch(/previewBitmap[^;]*\.close\(/);

    // Specular gleam cap & reduced motion
    expect(specular).toContain('MAX_SPECULAR_OPACITY = 0.07');
    expect(specular).toContain('useReducedMotion');
    expect(slidingRow).toContain('computeRowHighlightTarget');

    // Dock, popovers, sliding row highlights, origin-anchoring, slider rubber-band
    expect(floatingDock).toContain('floating-dock-pill-bg');
    expect(floatingDock).toContain('dock-hover-pill');
    expect(floatingDock).toContain('SpecularSurface');
    expect(floatingDock).toContain('computeDockWavePose');
    expect(topCapsule).toContain('SpecularSurface');
    expect(topCapsule).toContain('SlidingRowHighlight');
    expect(contextMenu).toContain('SlidingRowHighlight');
    expect(layerPanel).toContain('SlidingRowHighlight');
    expect(springPresence).toContain('originRect');
    expect(springPresence).toContain('originPoint');
    expect(fillSlider).toContain('computeSliderRubberBand');
  });
});
