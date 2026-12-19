import { GENE_KEYS, GENE_LABELS, type GeneKey } from '../../engine/procedural/freeform/genome';
import type { ArrangeDirection } from '../../engine/input/shortcutManager';
import type {
  LayerRole,
  NodeId,
  PBRMaterialMode,
  SkirtDisplayMode,
  Vec2,
  Viewport3DChannel,
} from '../../engine/document/schema';

export type ContextMenuTarget =
  | { kind: 'canvas'; worldPos: Vec2 }
  | { kind: 'node'; nodeIds: NodeId[]; worldPos: Vec2 }
  | { kind: 'layer'; nodeId: NodeId }
  | { kind: 'lace-studio' }
  | { kind: 'botanical-studio' }
  | { kind: 'viewport-3d' };

export interface ContextMenuState {
  x: number;
  y: number;
  target: ContextMenuTarget;
}

export type ContextMenuIconKey =
  | 'paste'
  | 'select-all'
  | 'fit'
  | 'zoom-100'
  | 'eye'
  | 'eye-off'
  | 'lock'
  | 'unlock'
  | 'plus'
  | 'sparkles'
  | 'leaf'
  | 'download'
  | 'cut'
  | 'copy'
  | 'duplicate'
  | 'layers'
  | 'group'
  | 'ungroup'
  | 'arrange'
  | 'align'
  | 'combine'
  | 'trash'
  | 'rename'
  | 'dice'
  | 'split'
  | 'rotate'
  | 'grid'
  | 'hole'
  | 'motif'
  | 'box'
  | 'camera'
  | 'check'
  | 'chevron';

export type ContextMenuItem =
  | { kind: 'separator'; id: string }
  | {
      kind: 'action';
      id: string;
      label: string;
      icon?: ContextMenuIconKey;
      shortcut?: string;
      checked?: boolean;
      danger?: boolean;
      disabled?: boolean;
      action: () => void;
    }
  | {
      kind: 'submenu';
      id: string;
      label: string;
      icon?: ContextMenuIconKey;
      disabled?: boolean;
      items: ContextMenuItem[];
    };

export interface ContextMenuActionContext {
  // Read state
  hasClipboard: boolean;
  seamOffset50: boolean;
  showAxes: boolean;
  showGrid: boolean;
  showHemLine: boolean;
  patternDomain: 'trim-1d' | 'pattern-2d';
  selectedIds: NodeId[];
  canUngroup: boolean;
  isSelectedHole: boolean;
  isSelectedKnockout: boolean;
  isSelectedPunchFond: boolean;
  isSelectedHidden: boolean;
  isSelectedLocked: boolean;
  isLayerExpanded: boolean;
  isLayerGroup: boolean;
  skirtDisplayMode: SkirtDisplayMode;
  materialMode: PBRMaterialMode;
  viewport3DChannel: Viewport3DChannel;
  showFabricLining: boolean;
  dnaLockedSummary?: boolean;

  // Actions
  paste: () => void;
  selectAll: () => void;
  fitTile: () => void;
  setZoom100: () => void;
  toggleOffset50: () => void;
  toggleAxes: () => void;
  toggleGrid: () => void;
  toggleHemGuide: () => void;
  addQuick: (kind: 'ground-net-fond' | 'eyelet-hole' | 'blossom-motif' | 'rect' | 'ellipse', atPos?: Vec2) => void;
  openLaceStudio: () => void;
  openBotanicalStudio: () => void;
  openExport: () => void;

  cut: () => void;
  copy: () => void;
  duplicate: () => void;
  setSemanticRole: (role: LayerRole) => void;
  toggleKnockout: () => void;
  togglePunchFond: () => void;
  group: () => void;
  ungroup: () => void;
  arrange: (dir: ArrangeDirection) => void;
  align: (mode: 'left' | 'center-x' | 'right' | 'top' | 'center-y' | 'bottom' | 'tile-center') => void;
  distribute: (axis: 'h' | 'v') => void;
  makeSymbolInstance: () => void;
  bakeKnockout: () => void;
  toggleVisibility: (id?: NodeId) => void;
  toggleLock: (id?: NodeId) => void;
  deleteSelected: () => void;

  // Layer actions
  startInlineRename: (id: NodeId) => void;
  cycleLayerRole: (id: NodeId) => void;
  moveToSemanticGroup: (id: NodeId, role: LayerRole) => void;
  soloLayer: (id: NodeId) => void;
  setAllGroupsExpanded: (expanded: boolean) => void;

  // Lace Studio actions
  rollSeed: () => void;
  setPatternDomain: (domain: 'trim-1d' | 'pattern-2d') => void;
  bakeLaceStudio: () => void;
  copySeedDna: () => void;
  exportCleanSvg: () => void;
  dnaLocks?: Record<GeneKey, boolean>;
  toggleDnaLock?: (gene: GeneKey) => void;

  // Botanical Studio actions
  botanicalToggleCompare: () => void;
  botanicalRerunFull: () => void;
  botanicalResetMask: () => void;
  botanicalExportPng: () => void;
  botanicalExportSvg: () => void;
  botanicalInsertCanvas: () => void;
  botanicalBakeLayers: () => void;

  // 3D Viewport actions
  setSkirtDisplayMode: (mode: SkirtDisplayMode) => void;
  setMaterialMode: (mode: PBRMaterialMode) => void;
  set3DChannel: (ch: Viewport3DChannel) => void;
  toggle3DLining: () => void;
  reset3DCamera: () => void;
  capture3DSnapshot: () => void;
}

export function clampMenuPosition(
  x: number,
  y: number,
  menuW: number,
  menuH: number,
  viewportW: number,
  viewportH: number,
  margin = 8,
): { left: number; top: number } {
  const maxLeft = Math.max(margin, viewportW - menuW - margin);
  const maxTop = Math.max(margin, viewportH - menuH - margin);
  const safeX = Number.isFinite(x) ? x : margin;
  const safeY = Number.isFinite(y) ? y : margin;
  return {
    left: Math.min(maxLeft, Math.max(margin, safeX)),
    top: Math.min(maxTop, Math.max(margin, safeY)),
  };
}

export function computeSubmenuPosition(
  parentRect: { left: number; top: number; width: number },
  submenuW: number,
  submenuH: number,
  viewportW: number,
  viewportH: number,
  margin = 8,
): { left: number; top: number; flippedLeft: boolean } {
  const rightSpace = viewportW - (parentRect.left + parentRect.width + margin);
  const flippedLeft = rightSpace < submenuW && parentRect.left - margin >= submenuW;
  const rawLeft = flippedLeft
    ? parentRect.left - submenuW + 4
    : parentRect.left + parentRect.width - 4;
  const clamped = clampMenuPosition(
    rawLeft,
    parentRect.top - 4,
    submenuW,
    submenuH,
    viewportW,
    viewportH,
    margin,
  );
  return { ...clamped, flippedLeft };
}

export function buildContextMenuItems(
  target: ContextMenuTarget,
  ctx: ContextMenuActionContext,
): ContextMenuItem[] {
  if (target.kind === 'canvas') {
    const pos = target.worldPos;
    return [
      { kind: 'action', id: 'canvas-paste', label: 'Paste', icon: 'paste', shortcut: 'Ctrl+V', disabled: !ctx.hasClipboard, action: ctx.paste },
      { kind: 'action', id: 'canvas-select-all', label: 'Select All', icon: 'select-all', shortcut: 'Ctrl+A', action: ctx.selectAll },
      { kind: 'separator', id: 'sep-c1' },
      { kind: 'action', id: 'canvas-fit', label: 'Fit Master Tile', icon: 'fit', shortcut: 'Ctrl+0', action: ctx.fitTile },
      { kind: 'action', id: 'canvas-100', label: 'Zoom 100%', icon: 'zoom-100', shortcut: 'Ctrl+1', action: ctx.setZoom100 },
      {
        kind: 'submenu',
        id: 'canvas-view',
        label: 'View Toggles',
        icon: 'eye',
        items: [
          { kind: 'action', id: 'view-offset50', label: 'Offset 50%', shortcut: 'O', checked: ctx.seamOffset50, action: ctx.toggleOffset50 },
          { kind: 'action', id: 'view-axes', label: 'Symmetry Guides', checked: ctx.showAxes, action: ctx.toggleAxes },
          { kind: 'action', id: 'view-grid', label: 'Grid & Snap', shortcut: 'G', checked: ctx.showGrid, action: ctx.toggleGrid },
          { kind: 'action', id: 'view-hem', label: 'Hem Guide', shortcut: 'H', checked: ctx.showHemLine, action: ctx.toggleHemGuide },
        ],
      },
      { kind: 'separator', id: 'sep-c2' },
      {
        kind: 'submenu',
        id: 'canvas-quick-add',
        label: 'Quick Add',
        icon: 'plus',
        items: [
          { kind: 'action', id: 'add-fond', label: 'Ground Net Fond', icon: 'grid', action: () => ctx.addQuick('ground-net-fond', pos) },
          { kind: 'action', id: 'add-hole', label: 'Eyelet Hole', icon: 'hole', action: () => ctx.addQuick('eyelet-hole', pos) },
          { kind: 'action', id: 'add-blossom', label: 'Blossom Motif', icon: 'motif', action: () => ctx.addQuick('blossom-motif', pos) },
          { kind: 'separator', id: 'sep-qa' },
          { kind: 'action', id: 'add-rect', label: 'Rectangle', icon: 'box', action: () => ctx.addQuick('rect', pos) },
          { kind: 'action', id: 'add-ellipse', label: 'Ellipse', icon: 'hole', action: () => ctx.addQuick('ellipse', pos) },
        ],
      },
      { kind: 'separator', id: 'sep-c3' },
      { kind: 'action', id: 'open-lace', label: 'Open Lace Studio', icon: 'sparkles', action: ctx.openLaceStudio },
      { kind: 'action', id: 'open-botanical', label: 'Open Botanical Studio', icon: 'leaf', action: ctx.openBotanicalStudio },
      { kind: 'action', id: 'open-export', label: 'Export…', icon: 'download', action: ctx.openExport },
    ];
  }

  if (target.kind === 'node') {
    const multi = target.nodeIds.length > 1;
    return [
      { kind: 'action', id: 'node-cut', label: 'Cut', icon: 'cut', shortcut: 'Ctrl+X', action: ctx.cut },
      { kind: 'action', id: 'node-copy', label: 'Copy', icon: 'copy', shortcut: 'Ctrl+C', action: ctx.copy },
      { kind: 'action', id: 'node-dup', label: 'Duplicate', icon: 'duplicate', shortcut: 'Ctrl+D', action: ctx.duplicate },
      { kind: 'separator', id: 'sep-n1' },
      {
        kind: 'submenu',
        id: 'node-role',
        label: 'Semantic Role',
        icon: 'layers',
        items: [
          { kind: 'action', id: 'role-fond', label: 'Fond (Ground Mesh)', icon: 'grid', action: () => ctx.setSemanticRole('fond') },
          { kind: 'action', id: 'role-motif', label: 'Motif (Auto-Knockout)', icon: 'motif', action: () => ctx.setSemanticRole('motif') },
          { kind: 'action', id: 'role-hole', label: 'Hole (Punch-Through)', icon: 'hole', action: () => ctx.setSemanticRole('hole') },
        ],
      },
      { kind: 'action', id: 'node-knockout', label: 'Auto-Knockout Below', checked: ctx.isSelectedKnockout, action: ctx.toggleKnockout },
      ...(ctx.isSelectedHole
        ? [{ kind: 'action' as const, id: 'node-punch-fond', label: 'Punch Through Fond', checked: ctx.isSelectedPunchFond, action: ctx.togglePunchFond }]
        : []),
      { kind: 'separator', id: 'sep-n2' },
      { kind: 'action', id: 'node-group', label: 'Group', icon: 'group', shortcut: 'Ctrl+G', disabled: !multi, action: ctx.group },
      { kind: 'action', id: 'node-ungroup', label: 'Ungroup', icon: 'ungroup', shortcut: 'Ctrl+Shift+G', disabled: !ctx.canUngroup, action: ctx.ungroup },
      {
        kind: 'submenu',
        id: 'node-arrange',
        label: 'Arrange',
        icon: 'arrange',
        items: [
          { kind: 'action', id: 'arr-front', label: 'Bring to Front', shortcut: 'Ctrl+Shift+]', action: () => ctx.arrange('front') },
          { kind: 'action', id: 'arr-fwd', label: 'Bring Forward', shortcut: 'Ctrl+]', action: () => ctx.arrange('forward') },
          { kind: 'action', id: 'arr-back', label: 'Send Backward', shortcut: 'Ctrl+[', action: () => ctx.arrange('backward') },
          { kind: 'action', id: 'arr-bottom', label: 'Send to Back', shortcut: 'Ctrl+Shift+[', action: () => ctx.arrange('back') },
        ],
      },
      {
        kind: 'submenu',
        id: 'node-align',
        label: 'Align & Distribute',
        icon: 'align',
        items: [
          { kind: 'action', id: 'al-l', label: 'Align Left', action: () => ctx.align('left') },
          { kind: 'action', id: 'al-cx', label: 'Align Center H', action: () => ctx.align('center-x') },
          { kind: 'action', id: 'al-r', label: 'Align Right', action: () => ctx.align('right') },
          { kind: 'separator', id: 'sep-al1' },
          { kind: 'action', id: 'al-t', label: 'Align Top', action: () => ctx.align('top') },
          { kind: 'action', id: 'al-cy', label: 'Align Middle V', action: () => ctx.align('center-y') },
          { kind: 'action', id: 'al-b', label: 'Align Bottom', action: () => ctx.align('bottom') },
          { kind: 'separator', id: 'sep-al2' },
          { kind: 'action', id: 'dist-h', label: 'Distribute Horizontally', disabled: !multi, action: () => ctx.distribute('h') },
          { kind: 'action', id: 'dist-v', label: 'Distribute Vertically', disabled: !multi, action: () => ctx.distribute('v') },
          { kind: 'action', id: 'al-tile', label: 'Center in Master Tile', action: () => ctx.align('tile-center') },
        ],
      },
      { kind: 'separator', id: 'sep-n3' },
      {
        kind: 'submenu',
        id: 'node-opt',
        label: 'Convert / Optimize',
        icon: 'combine',
        items: [
          { kind: 'action', id: 'opt-sym', label: 'Make Symbol Instance', action: ctx.makeSymbolInstance },
          { kind: 'action', id: 'opt-bake', label: 'Flatten & Bake Knockout', disabled: !multi, action: ctx.bakeKnockout },
        ],
      },
      { kind: 'action', id: 'node-hide', label: ctx.isSelectedHidden ? 'Show' : 'Hide', icon: ctx.isSelectedHidden ? 'eye' : 'eye-off', action: () => ctx.toggleVisibility() },
      { kind: 'action', id: 'node-lock', label: ctx.isSelectedLocked ? 'Unlock' : 'Lock', icon: ctx.isSelectedLocked ? 'unlock' : 'lock', action: () => ctx.toggleLock() },
      { kind: 'separator', id: 'sep-n4' },
      { kind: 'action', id: 'node-del', label: 'Delete', icon: 'trash', shortcut: 'Del', danger: true, action: ctx.deleteSelected },
    ];
  }

  if (target.kind === 'layer') {
    const id = target.nodeId;
    return [
      { kind: 'action', id: 'layer-rename', label: 'Rename', icon: 'rename', action: () => ctx.startInlineRename(id) },
      { kind: 'action', id: 'layer-cycle-role', label: 'Cycle Semantic Role', icon: 'layers', action: () => ctx.cycleLayerRole(id) },
      { kind: 'action', id: 'layer-dup', label: 'Duplicate', icon: 'duplicate', shortcut: 'Ctrl+D', action: ctx.duplicate },
      {
        kind: 'submenu',
        id: 'layer-move-sem',
        label: 'Move to Semantic Group',
        icon: 'group',
        items: [
          { kind: 'action', id: 'mv-fond', label: '[Fond] Ground Net', icon: 'grid', action: () => ctx.moveToSemanticGroup(id, 'fond') },
          { kind: 'action', id: 'mv-motif', label: '[Motif] Primary', icon: 'motif', action: () => ctx.moveToSemanticGroup(id, 'motif') },
          { kind: 'action', id: 'mv-hole', label: '[Hole] Openwork', icon: 'hole', action: () => ctx.moveToSemanticGroup(id, 'hole') },
        ],
      },
      { kind: 'separator', id: 'sep-l1' },
      { kind: 'action', id: 'layer-solo', label: 'Isolate / Solo Visibility', icon: 'eye', action: () => ctx.soloLayer(id) },
      { kind: 'action', id: 'layer-lock', label: ctx.isSelectedLocked ? 'Unlock' : 'Lock', icon: ctx.isSelectedLocked ? 'unlock' : 'lock', action: () => ctx.toggleLock(id) },
      { kind: 'action', id: 'layer-expand-all', label: 'Expand All Groups', action: () => ctx.setAllGroupsExpanded(true) },
      { kind: 'action', id: 'layer-collapse-all', label: 'Collapse All Groups', action: () => ctx.setAllGroupsExpanded(false) },
      { kind: 'separator', id: 'sep-l2' },
      { kind: 'action', id: 'layer-del', label: 'Delete', icon: 'trash', shortcut: 'Del', danger: true, action: ctx.deleteSelected },
    ];
  }

  if (target.kind === 'lace-studio') {
    return [
      { kind: 'action', id: 'lace-roll', label: 'Roll Seed', icon: 'dice', shortcut: 'R', action: ctx.rollSeed },
      {
        kind: 'submenu',
        id: 'lace-dna-locks',
        label: 'Lock / Unlock DNA',
        icon: 'lock',
        items: GENE_KEYS.map((gene) => ({
          kind: 'action' as const,
          id: `dna-${gene}`,
          label: GENE_LABELS[gene].full,
          checked: Boolean(ctx.dnaLocks?.[gene]),
          action: () => ctx.toggleDnaLock?.(gene),
        })),
      },
      { kind: 'action', id: 'lace-offset', label: 'Toggle Offset 50%', icon: 'split', shortcut: 'O', checked: ctx.seamOffset50, action: ctx.toggleOffset50 },
      {
        kind: 'submenu',
        id: 'lace-domain',
        label: 'Switch Domain',
        icon: 'grid',
        items: [
          { kind: 'action', id: 'dom-1d', label: '1D Trim', checked: ctx.patternDomain === 'trim-1d', action: () => ctx.setPatternDomain('trim-1d') },
          { kind: 'action', id: 'dom-2d', label: '2D Pattern', checked: ctx.patternDomain === 'pattern-2d', action: () => ctx.setPatternDomain('pattern-2d') },
        ],
      },
      { kind: 'separator', id: 'sep-ls1' },
      { kind: 'action', id: 'lace-bake', label: 'Bake to Editable Layers', icon: 'layers', action: ctx.bakeLaceStudio },
      { kind: 'action', id: 'lace-copy-dna', label: 'Copy Seed DNA Code', icon: 'copy', action: ctx.copySeedDna },
      { kind: 'action', id: 'lace-export-svg', label: 'Export Clean SVG', icon: 'download', action: ctx.exportCleanSvg },
    ];
  }

  if (target.kind === 'botanical-studio') {
    return [
      { kind: 'action', id: 'bot-compare', label: 'Toggle Split / Compare', icon: 'split', shortcut: 'O', action: ctx.botanicalToggleCompare },
      { kind: 'action', id: 'bot-full', label: 'Re-run Full Resolution', icon: 'rotate', action: ctx.botanicalRerunFull },
      { kind: 'action', id: 'bot-reset', label: 'Reset Touch-Up Mask', icon: 'rotate', action: ctx.botanicalResetMask },
      { kind: 'separator', id: 'sep-b1' },
      { kind: 'action', id: 'bot-png', label: 'Export B&W Engrave PNG', icon: 'download', action: ctx.botanicalExportPng },
      { kind: 'action', id: 'bot-svg', label: 'Export Vector SVG', icon: 'download', action: ctx.botanicalExportSvg },
      { kind: 'separator', id: 'sep-b2' },
      { kind: 'action', id: 'bot-insert', label: 'Insert Into Canvas', icon: 'plus', action: ctx.botanicalInsertCanvas },
      { kind: 'action', id: 'bot-bake', label: 'Bake to Semantic Layers', icon: 'layers', action: ctx.botanicalBakeLayers },
    ];
  }

  // viewport-3d
  return [
    {
      kind: 'submenu',
      id: 'v3d-model',
      label: 'Switch Model',
      icon: 'box',
      items: [
        { kind: 'action', id: 'm-petticoat', label: 'Ruffle Petticoat', checked: ctx.skirtDisplayMode === 'ruffle-petticoat', action: () => ctx.setSkirtDisplayMode('ruffle-petticoat') },
        { kind: 'action', id: 'm-full', label: 'Full Skirt', checked: ctx.skirtDisplayMode === 'full-skirt', action: () => ctx.setSkirtDisplayMode('full-skirt') },
        { kind: 'action', id: 'm-strip', label: 'Single Strip', checked: ctx.skirtDisplayMode === 'single-strip', action: () => ctx.setSkirtDisplayMode('single-strip') },
        { kind: 'action', id: 'm-drape', label: 'Draped Fabric', checked: ctx.skirtDisplayMode === 'draped-fabric', action: () => ctx.setSkirtDisplayMode('draped-fabric') },
        { kind: 'action', id: 'm-hem', label: 'Skirt Hem', checked: ctx.skirtDisplayMode === 'hem-trim', action: () => ctx.setSkirtDisplayMode('hem-trim') },
      ],
    },
    {
      kind: 'submenu',
      id: 'v3d-mat',
      label: 'Material Mode',
      icon: 'sparkles',
      items: [
        { kind: 'action', id: 'mat-sheer', label: 'Sheer Lace', checked: ctx.materialMode === 'sheer-lace', action: () => ctx.setMaterialMode('sheer-lace') },
        { kind: 'action', id: 'mat-brocade', label: 'Opaque Brocade', checked: ctx.materialMode === 'opaque-brocade', action: () => ctx.setMaterialMode('opaque-brocade') },
      ],
    },
    {
      kind: 'submenu',
      id: 'v3d-ch',
      label: 'Channel Inspect',
      icon: 'eye',
      items: [
        { kind: 'action', id: 'ch-final', label: 'PBR', checked: ctx.viewport3DChannel === 'final', action: () => ctx.set3DChannel('final') },
        { kind: 'action', id: 'ch-alpha', label: 'Alpha', checked: ctx.viewport3DChannel === 'alpha', action: () => ctx.set3DChannel('alpha') },
        { kind: 'action', id: 'ch-height', label: 'Height', checked: ctx.viewport3DChannel === 'height', action: () => ctx.set3DChannel('height') },
        { kind: 'action', id: 'ch-normal', label: 'Normal', checked: ctx.viewport3DChannel === 'normal', action: () => ctx.set3DChannel('normal') },
        { kind: 'action', id: 'ch-ao', label: 'AO', checked: ctx.viewport3DChannel === 'ao', action: () => ctx.set3DChannel('ao') },
        { kind: 'action', id: 'ch-rough', label: 'Roughness', checked: ctx.viewport3DChannel === 'roughness', action: () => ctx.set3DChannel('roughness') },
      ],
    },
    { kind: 'separator', id: 'sep-3d1' },
    { kind: 'action', id: 'v3d-lining', label: 'Toggle Dark Lining', shortcut: 'O', checked: ctx.showFabricLining, action: ctx.toggle3DLining },
    { kind: 'action', id: 'v3d-reset', label: 'Reset Camera', icon: 'rotate', shortcut: 'Ctrl+0', action: ctx.reset3DCamera },
    { kind: 'action', id: 'v3d-snap', label: 'Capture 3D PNG Snapshot', icon: 'camera', action: ctx.capture3DSnapshot },
  ];
}
