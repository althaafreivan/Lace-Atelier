import { useEffect, useState } from 'react';

export const MAX_GLASS_SURFACES = 4;
export const VIBRANCY_DEGRADE_FRAME_MS = 28;
export const VIBRANCY_RECOVER_FRAME_MS = 20;
export const VIBRANCY_ROLLING_WINDOW = 12;
export const VIBRANCY_RECOVER_SAMPLES = 16;

const REDUCED_TRANSPARENCY_QUERY = '(prefers-reduced-transparency: reduce)';

export interface VibrancyControllerOptions {
  maxSurfaces?: number;
  degradeThresholdMs?: number;
  recoverThresholdMs?: number;
  rollingWindow?: number;
  recoverSamples?: number;
}

export interface VibrancyState {
  activeCount: number;
  maxSurfaces: number;
  reducedTransparency: boolean;
  performanceDegraded: boolean;
  degraded: boolean;
  averageFrameTimeMs: number;
}

type VibrancyListener = (degraded: boolean) => void;

export class VibrancyController {
  private readonly maxSurfaces: number;
  private readonly degradeThresholdMs: number;
  private readonly recoverThresholdMs: number;
  private readonly rollingWindow: number;
  private readonly recoverSamples: number;

  private readonly activeSurfaces = new Set<string>();
  private readonly listeners = new Set<VibrancyListener>();
  private readonly frameSamples: number[] = [];

  private reducedTransparency = false;
  private performanceDegraded = false;
  private consecutiveGoodFrames = 0;

  constructor(options: VibrancyControllerOptions = {}) {
    this.maxSurfaces = options.maxSurfaces ?? MAX_GLASS_SURFACES;
    this.degradeThresholdMs = options.degradeThresholdMs ?? VIBRANCY_DEGRADE_FRAME_MS;
    this.recoverThresholdMs = options.recoverThresholdMs ?? VIBRANCY_RECOVER_FRAME_MS;
    this.rollingWindow = options.rollingWindow ?? VIBRANCY_ROLLING_WINDOW;
    this.recoverSamples = options.recoverSamples ?? VIBRANCY_RECOVER_SAMPLES;
  }

  public registerSurface(id: string): boolean {
    if (this.activeSurfaces.has(id)) {
      return true;
    }
    if (this.activeSurfaces.size >= this.maxSurfaces) {
      return false;
    }
    this.activeSurfaces.add(id);
    return true;
  }

  public unregisterSurface(id: string): void {
    this.activeSurfaces.delete(id);
  }

  public hasSurface(id: string): boolean {
    return this.activeSurfaces.has(id);
  }

  public getActiveCount(): number {
    return this.activeSurfaces.size;
  }

  public isDegraded(): boolean {
    return this.reducedTransparency || this.performanceDegraded;
  }

  public getAverageFrameTimeMs(): number {
    if (this.frameSamples.length === 0) return 0;
    let sum = 0;
    for (let i = 0; i < this.frameSamples.length; i++) {
      sum += this.frameSamples[i];
    }
    return sum / this.frameSamples.length;
  }

  public getState(): VibrancyState {
    return {
      activeCount: this.activeSurfaces.size,
      maxSurfaces: this.maxSurfaces,
      reducedTransparency: this.reducedTransparency,
      performanceDegraded: this.performanceDegraded,
      degraded: this.isDegraded(),
      averageFrameTimeMs: this.getAverageFrameTimeMs(),
    };
  }

  public setReducedTransparency(reduced: boolean): void {
    if (this.reducedTransparency === reduced) return;
    const prevDegraded = this.isDegraded();
    this.reducedTransparency = reduced;
    this.syncDocumentAttribute();
    if (prevDegraded !== this.isDegraded()) {
      this.notifyListeners();
    }
  }

  public recordFrameTime(dtMs: number): boolean {
    if (!Number.isFinite(dtMs) || dtMs <= 0 || dtMs > 250) {
      return this.isDegraded();
    }

    this.frameSamples.push(dtMs);
    if (this.frameSamples.length > this.rollingWindow) {
      this.frameSamples.shift();
    }

    const avg = this.getAverageFrameTimeMs();
    const prevDegraded = this.isDegraded();

    if (!this.performanceDegraded) {
      this.consecutiveGoodFrames = 0;
      if (this.frameSamples.length >= 4 && avg > this.degradeThresholdMs) {
        this.performanceDegraded = true;
      }
    } else if (avg <= this.recoverThresholdMs) {
      this.consecutiveGoodFrames += 1;
      if (this.consecutiveGoodFrames >= this.recoverSamples) {
        this.performanceDegraded = false;
        this.consecutiveGoodFrames = 0;
      }
    } else {
      this.consecutiveGoodFrames = 0;
    }

    const nextDegraded = this.isDegraded();
    if (prevDegraded !== nextDegraded) {
      this.syncDocumentAttribute();
      this.notifyListeners();
    }
    return nextDegraded;
  }

  public resetFrameBudget(): void {
    const prevDegraded = this.isDegraded();
    this.frameSamples.length = 0;
    this.performanceDegraded = false;
    this.consecutiveGoodFrames = 0;
    this.syncDocumentAttribute();
    if (prevDegraded !== this.isDegraded()) {
      this.notifyListeners();
    }
  }

  public subscribe(listener: VibrancyListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  public attachToDocument(): () => void {
    if (typeof window === 'undefined' || typeof document === 'undefined') {
      return () => {};
    }

    let cleanupMql = () => {};
    if (typeof window.matchMedia === 'function') {
      const mql = window.matchMedia(REDUCED_TRANSPARENCY_QUERY);
      this.setReducedTransparency(mql.matches);
      const handleChange = (event: MediaQueryListEvent) => {
        this.setReducedTransparency(event.matches);
      };
      if (typeof mql.addEventListener === 'function') {
        mql.addEventListener('change', handleChange);
        cleanupMql = () => mql.removeEventListener('change', handleChange);
      }
    }

    this.syncDocumentAttribute();

    return () => {
      cleanupMql();
    };
  }

  private syncDocumentAttribute(): void {
    if (typeof document === 'undefined') return;
    const root = document.documentElement;
    if (this.isDegraded()) {
      root.dataset.vibrancyDegraded = 'true';
    } else {
      delete root.dataset.vibrancyDegraded;
    }
  }

  private notifyListeners(): void {
    const degraded = this.isDegraded();
    for (const listener of this.listeners) {
      listener(degraded);
    }
  }
}

export const vibrancyController = new VibrancyController();

/**
 * Registers an outermost floating glass surface within the global budget (max 4).
 * Returns true when backdrop blur should be active on this surface.
 */
export function useGlassSurface(id: string, active = true): boolean {
  const [degraded, setDegraded] = useState<boolean>(() => vibrancyController.isDegraded());
  const [allowed, setAllowed] = useState<boolean>(() =>
    active ? vibrancyController.hasSurface(id) || vibrancyController.getActiveCount() < MAX_GLASS_SURFACES : false,
  );

  useEffect(() => {
    const unsubscribe = vibrancyController.subscribe(setDegraded);
    setDegraded(vibrancyController.isDegraded());
    return unsubscribe;
  }, []);

  useEffect(() => {
    if (!active) {
      vibrancyController.unregisterSurface(id);
      setAllowed(false);
      return;
    }
    const granted = vibrancyController.registerSurface(id);
    setAllowed(granted);
    return () => {
      vibrancyController.unregisterSurface(id);
    };
  }, [id, active]);

  return active && allowed && !degraded;
}
