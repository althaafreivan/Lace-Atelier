/// <reference types="vite/client" />
import type {
  Camera2D,
  DocumentState,
  NodeId,
  Vec2,
  ViewportState,
} from './engine/document/schema';
import type { ProceduralLaceRecipe } from './engine/procedural/laceComposer';

declare global {
  interface Window {
    __LACE_ATELIER__?: {
      getDoc: () => DocumentState;
      getCamera: () => Camera2D;
      getViewport: () => ViewportState;
      getSelectedIds: () => NodeId[];
      getRecipe: () => ProceduralLaceRecipe;
      getPhantomCursors: () => Vec2[];
    };
  }
}
