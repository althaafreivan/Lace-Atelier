import { createDefaultPathStampNode } from '../geometry/procedural';
import type { ITool, ToolContext, ToolPointerEvent } from './toolFSM';

export class StampTool implements ITool {
  public readonly id = 'stamp' as const;

  public onPointerDown(e: ToolPointerEvent, ctx: ToolContext): void {
    if (e.button !== 0) return;
    const cam = ctx.getCamera();
    const doc = ctx.store.getDocument();
    const hitId = ctx.spatialIndex.hitTestPath(doc, e.worldPos, 10 / cam.zoom);
    if (!hitId) return;

    const target = doc.nodes[hitId];
    if (!target || (target.type !== 'path' && target.type !== 'procedural-scallop')) return;

    const selBefore = ctx.getSelectedIds();
    const stampNode = createDefaultPathStampNode(target.id);
    stampNode.name = `Picot on ${target.name}`;

    ctx.store.execute(
      `Attach Picot Stamp`,
      selBefore,
      (draft) => {
        draft.nodes[stampNode.id] = stampNode;
        draft.rootIds.push(stampNode.id);
      },
      [stampNode.id],
    );
    ctx.setSelectedIds([stampNode.id]);
    ctx.setActiveTool('select');
    ctx.requestRender();
  }

  public onPointerMove(): void {
    // No-op hover
  }

  public onPointerUp(): void {
    // Single-click attach
  }
}
