export interface BotanicalStudioBridge {
  toggleCompare: () => void;
  rerunFull: () => void;
  resetMask: () => void;
  exportPng: () => void;
  exportSvg: () => void;
  insertCanvas: () => void;
  bakeLayers: () => void;
}

export interface Viewport3DBridge {
  captureSnapshot: () => void;
  orbitNudge: (dx: number, dy: number) => void;
}

let botanicalBridge: BotanicalStudioBridge | null = null;
let viewport3DBridge: Viewport3DBridge | null = null;

export function registerBotanicalBridge(bridge: BotanicalStudioBridge | null): void {
  botanicalBridge = bridge;
}

export function getBotanicalBridge(): BotanicalStudioBridge | null {
  return botanicalBridge;
}

export function registerViewport3DBridge(bridge: Viewport3DBridge | null): void {
  viewport3DBridge = bridge;
}

export function getViewport3DBridge(): Viewport3DBridge | null {
  return viewport3DBridge;
}
