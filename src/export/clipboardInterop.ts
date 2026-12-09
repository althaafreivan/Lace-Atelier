import {
  createNodeId,
  type DocumentState,
  type GroupNode,
  type NodeId,
  type SceneNode,
} from '../engine/document/schema';
import { importSvgString } from '../engine/geometry/svgImporter';
import { exportCleanClippedSvg } from './svgExporter';

export const LACE_CLIPBOARD_MIME = 'application/x-lace-nodes+json';

export interface ClipboardNodesPayload {
  laceClipboardVersion: 1;
  nodes: SceneNode[];
  rootIds: NodeId[];
}

export interface SerializedClipboardData {
  laceJson: string;
  svgText: string;
}

export function serializeSelectionForClipboard(
  doc: DocumentState,
  selectedIds: NodeId[],
): SerializedClipboardData | null {
  if (selectedIds.length === 0) return null;

  const collected: Record<NodeId, SceneNode> = {};
  const collect = (id: NodeId) => {
    const n = doc.nodes[id];
    if (!n || collected[id]) return;
    collected[id] = JSON.parse(JSON.stringify(n)) as SceneNode;
    if (n.type === 'group') {
      for (const cid of n.childIds) collect(cid);
    }
  };
  for (const id of selectedIds) collect(id);

  const rootIds = selectedIds.filter((id) => Boolean(collected[id]));
  if (rootIds.length === 0) return null;

  const payload: ClipboardNodesPayload = {
    laceClipboardVersion: 1,
    nodes: Object.values(collected),
    rootIds,
  };

  // Build SVG snippet containing only the selected nodes
  const subsetDoc: DocumentState = {
    ...doc,
    rootIds,
    nodes: collected,
  };
  const svgText = exportCleanClippedSvg(subsetDoc);

  return {
    laceJson: JSON.stringify(payload),
    svgText,
  };
}

export interface ParsedPasteResult {
  nodes: SceneNode[];
  rootIds: NodeId[];
  label: string;
}

export function parseClipboardContent(
  input: { laceJson?: string | null; svgText?: string | null; plainText?: string | null },
  tileWidth: number,
  tileHeight: number,
  offsetPx = 24,
): ParsedPasteResult | null {
  if (input.laceJson) {
    try {
      const parsed = JSON.parse(input.laceJson) as Partial<ClipboardNodesPayload>;
      if (
        parsed.laceClipboardVersion === 1 &&
        Array.isArray(parsed.nodes) &&
        Array.isArray(parsed.rootIds)
      ) {
        const idMap = new Map<NodeId, NodeId>();
        for (const n of parsed.nodes) {
          idMap.set(n.id, createNodeId(n.type === 'group' ? 'grp' : 'node'));
        }

        const clonedNodes: SceneNode[] = parsed.nodes.map((orig) => {
          const cloned = JSON.parse(JSON.stringify(orig)) as SceneNode;
          cloned.id = idMap.get(orig.id)!;
          cloned.parentId = orig.parentId ? (idMap.get(orig.parentId) ?? null) : null;
          if (cloned.parentId === null) {
            cloned.transform.x += offsetPx;
            cloned.transform.y += offsetPx;
          }
          if (cloned.type === 'group') {
            cloned.childIds = (cloned as GroupNode).childIds.map(
              (cid) => idMap.get(cid) ?? cid,
            );
          }
          if (cloned.type === 'path') {
            cloned.anchors = cloned.anchors.map((a) => ({
              ...a,
              id: createNodeId('anc'),
            }));
          }
          return cloned;
        });

        const newRootIds = parsed.rootIds
          .map((rid) => idMap.get(rid))
          .filter((id): id is NodeId => Boolean(id));

        if (newRootIds.length > 0) {
          return {
            nodes: clonedNodes,
            rootIds: newRootIds,
            label: `Paste ${newRootIds.length} Layer(s)`,
          };
        }
      }
    } catch {
      // Fall through to SVG check
    }
  }

  const candidateSvg =
    input.svgText && input.svgText.includes('<svg')
      ? input.svgText
      : input.plainText && input.plainText.includes('<svg')
        ? input.plainText
        : null;

  if (candidateSvg) {
    const imported = importSvgString(candidateSvg, tileWidth, tileHeight, 'Pasted SVG');
    if (imported.children.length > 0) {
      return {
        nodes: [imported.group, ...imported.children],
        rootIds: [imported.group.id],
        label: 'Paste SVG',
      };
    }
  }

  return null;
}

export async function copySelectionToSystemClipboard(
  doc: DocumentState,
  selectedIds: NodeId[],
): Promise<boolean> {
  const serialized = serializeSelectionForClipboard(doc, selectedIds);
  if (!serialized || typeof navigator === 'undefined' || !navigator.clipboard) {
    return false;
  }

  try {
    if (typeof ClipboardItem !== 'undefined' && navigator.clipboard.write) {
      const items: Record<string, Blob> = {
        'text/plain': new Blob([serialized.svgText], { type: 'text/plain' }),
      };
      try {
        const item = new ClipboardItem({
          ...items,
          'image/svg+xml': new Blob([serialized.svgText], { type: 'image/svg+xml' }),
          [LACE_CLIPBOARD_MIME]: new Blob([serialized.laceJson], { type: LACE_CLIPBOARD_MIME }),
        });
        await navigator.clipboard.write([item]);
        return true;
      } catch {
        // Browsers often restrict custom MIME in ClipboardItem; fallback to SVG + plain text
        const fallbackItem = new ClipboardItem({
          'text/plain': new Blob([serialized.svgText], { type: 'text/plain' }),
        });
        await navigator.clipboard.write([fallbackItem]);
        return true;
      }
    }
    await navigator.clipboard.writeText(serialized.svgText);
    return true;
  } catch {
    return false;
  }
}
