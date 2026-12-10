import type { DocumentStore } from '../document/documentStore';
import type {
  ActiveTool,
  Camera2D,
  NodeId,
  SnapConfig,
  SnapGuide,
  Vec2,
} from '../document/schema';
import type { SpatialIndex } from '../geometry/spatialIndex';
import type { ModifierState } from './constraints';

export interface ToolPointerEvent {
  worldPos: Vec2;
  screenPos: Vec2;
  button: number;
  shiftKey: boolean;
  altKey: boolean;
  ctrlKey: boolean;
  metaKey: boolean;
  pointerId: number;
}

export interface ToolContext {
  store: DocumentStore;
  spatialIndex: SpatialIndex;
  getCamera: () => Camera2D;
  getSnapConfig: () => SnapConfig;
  getModifiers: () => ModifierState;
  getSelectedIds: () => NodeId[];
  setSelectedIds: (ids: NodeId[]) => void;
  getSelectedAnchorIds: () => string[];
  setSelectedAnchorIds: (ids: string[]) => void;
  setActiveTool: (tool: ActiveTool) => void;
  setMarqueeRect: (rect: { x: number; y: number; width: number; height: number } | null) => void;
  setSnapGuides: (guides: SnapGuide[]) => void;
  setTelemetry: (text: string | null, screenPos?: Vec2 | null) => void;
  notifyDraftStateChange?: (isDrafting: boolean) => void;
  requestRender: () => void;
  capturePointer: (pointerId: number) => void;
  releasePointer: (pointerId: number) => void;
}

export interface ITool {
  readonly id: ActiveTool;
  onActivate?(ctx: ToolContext): void;
  onDeactivate?(ctx: ToolContext): void;
  onPointerDown(e: ToolPointerEvent, ctx: ToolContext): void;
  onPointerMove(e: ToolPointerEvent, ctx: ToolContext): void;
  onPointerUp(e: ToolPointerEvent, ctx: ToolContext): void;
  onDoubleClick?(e: ToolPointerEvent, ctx: ToolContext): void;
  onKeyDown?(e: KeyboardEvent, ctx: ToolContext): boolean;
  onKeyUp?(e: KeyboardEvent, ctx: ToolContext): void;
  /** Returns true if Undo was consumed locally by an active drafting session */
  onUndo?(ctx?: ToolContext): boolean;
  /** Returns true if Redo was consumed locally by an active drafting session */
  onRedo?(ctx?: ToolContext): boolean;
  isDrafting?(): boolean;
  onModifiersChange?(
    mods: ModifierState,
    lastWorldPos: Vec2 | null,
    ctx: ToolContext,
  ): void;
  renderOverlay?(
    renderCtx: CanvasRenderingContext2D,
    camera: Camera2D,
    ctx: ToolContext,
  ): void;
}

export type BaseTool = ITool;

export class ToolManager {
  private readonly tools = new Map<ActiveTool, ITool>();
  private activeToolId: ActiveTool = 'select';
  private readonly ctx: ToolContext;

  constructor(ctx: ToolContext, initialTools: ITool[]) {
    this.ctx = ctx;
    for (const tool of initialTools) {
      this.tools.set(tool.id, tool);
    }
  }

  public getActiveToolId(): ActiveTool {
    return this.activeToolId;
  }

  public getActiveTool(): ITool | undefined {
    return this.tools.get(this.activeToolId);
  }

  public setActiveTool(id: ActiveTool): void {
    if (this.activeToolId === id) return;
    const prev = this.tools.get(this.activeToolId);
    prev?.onDeactivate?.(this.ctx);
    this.activeToolId = id;
    const next = this.tools.get(id);
    next?.onActivate?.(this.ctx);
    this.ctx.setSnapGuides([]);
    this.ctx.setMarqueeRect(null);
    this.ctx.setTelemetry(null);
    this.ctx.notifyDraftStateChange?.(next?.isDrafting?.() ?? false);
    this.ctx.requestRender();
  }

  public isDrafting(): boolean {
    return this.getActiveTool()?.isDrafting?.() ?? false;
  }

  public handleUndo(): boolean {
    const active = this.getActiveTool();
    if (!active?.onUndo) return false;
    const consumed = active.onUndo(this.ctx);
    if (consumed) {
      this.ctx.notifyDraftStateChange?.(active.isDrafting?.() ?? false);
    }
    return consumed;
  }

  public handleRedo(): boolean {
    const active = this.getActiveTool();
    if (!active?.onRedo) return false;
    const consumed = active.onRedo(this.ctx);
    if (consumed) {
      this.ctx.notifyDraftStateChange?.(active.isDrafting?.() ?? false);
    }
    return consumed;
  }

  public handlePointerDown(e: ToolPointerEvent): void {
    this.getActiveTool()?.onPointerDown(e, this.ctx);
  }

  public handlePointerMove(e: ToolPointerEvent): void {
    this.getActiveTool()?.onPointerMove(e, this.ctx);
  }

  public handlePointerUp(e: ToolPointerEvent): void {
    this.getActiveTool()?.onPointerUp(e, this.ctx);
  }

  public handleDoubleClick(e: ToolPointerEvent): void {
    this.getActiveTool()?.onDoubleClick?.(e, this.ctx);
  }

  public handleKeyDown(e: KeyboardEvent): boolean {
    return this.getActiveTool()?.onKeyDown?.(e, this.ctx) ?? false;
  }

  public handleKeyUp(e: KeyboardEvent): void {
    this.getActiveTool()?.onKeyUp?.(e, this.ctx);
  }

  public handleModifiersChange(mods: ModifierState, lastWorldPos: Vec2 | null): void {
    this.getActiveTool()?.onModifiersChange?.(mods, lastWorldPos, this.ctx);
  }

  public renderOverlay(renderCtx: CanvasRenderingContext2D, camera: Camera2D): void {
    this.getActiveTool()?.renderOverlay?.(renderCtx, camera, this.ctx);
  }
}
