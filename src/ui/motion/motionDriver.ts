import { useCallback, useEffect, useId, useLayoutEffect, useRef } from 'react';
import {
  SPRING_FLUID,
  createSpringState,
  retargetSpring,
  stepSpring,
  type SpringConfig,
  type SpringState,
} from './spring';
import { getPrefersReducedMotion } from './useReducedMotion';
import { vibrancyController } from './vibrancy';

export type MotionChannelKey = 'x' | 'y' | 'scaleX' | 'scaleY' | 'rotate' | 'opacity';

export type MotionValues = Record<MotionChannelKey, number>;

export type MotionTarget = Partial<MotionValues>;

export interface MotionStyleElement {
  style: Pick<CSSStyleDeclaration, 'transform' | 'opacity' | 'willChange'>;
}

export type MotionTransformComposer = (
  values: MotionValues,
  velocities: MotionValues,
) => string;

export interface MotionScheduler {
  raf: (callback: (timestamp: number) => void) => number;
  cancelRaf: (id: number) => void;
  now: () => number;
}

export interface MotionDriverOptions {
  scheduler?: MotionScheduler;
  getReducedMotion?: () => boolean;
  onFrameDelta?: (dtMs: number) => void;
}

export interface MotionRegisterOptions {
  spring?: SpringConfig;
  composeTransform?: MotionTransformComposer;
}

export interface MotionAnimateOptions {
  spring?: SpringConfig;
  from?: MotionTarget;
  reducedMotion?: boolean;
  onSettle?: () => void;
}

const CHANNEL_KEYS: ReadonlyArray<MotionChannelKey> = [
  'x',
  'y',
  'scaleX',
  'scaleY',
  'rotate',
  'opacity',
];

const DEFAULT_VALUES: MotionValues = {
  x: 0,
  y: 0,
  scaleX: 1,
  scaleY: 1,
  rotate: 0,
  opacity: 1,
};

interface MotionTrack {
  id: string;
  element: MotionStyleElement;
  channels: Record<MotionChannelKey, SpringState>;
  spring: SpringConfig;
  composeTransform: MotionTransformComposer;
  tracksOpacity: boolean;
  onSettle: (() => void) | null;
}

export function defaultComposeTransform(v: MotionValues): string {
  const base = `translate3d(${v.x.toFixed(3)}px, ${v.y.toFixed(3)}px, 0) scale3d(${v.scaleX.toFixed(5)}, ${v.scaleY.toFixed(5)}, 1)`;
  if (Math.abs(v.rotate) > 1e-4) {
    return `${base} rotate(${v.rotate.toFixed(3)}deg)`;
  }
  return base;
}

function createBrowserScheduler(): MotionScheduler {
  return {
    raf: (cb) => requestAnimationFrame(cb),
    cancelRaf: (id) => cancelAnimationFrame(id),
    now: () => (typeof performance !== 'undefined' ? performance.now() : Date.now()),
  };
}

function clampOpacity(value: number): number {
  if (!Number.isFinite(value)) return 1;
  if (value < 0) return 0;
  if (value > 1) return 1;
  return value;
}

function extractValues(channels: Record<MotionChannelKey, SpringState>): MotionValues {
  return {
    x: channels.x.position,
    y: channels.y.position,
    scaleX: channels.scaleX.position,
    scaleY: channels.scaleY.position,
    rotate: channels.rotate.position,
    opacity: channels.opacity.position,
  };
}

function extractVelocities(channels: Record<MotionChannelKey, SpringState>): MotionValues {
  return {
    x: channels.x.velocity,
    y: channels.y.velocity,
    scaleX: channels.scaleX.velocity,
    scaleY: channels.scaleY.velocity,
    rotate: channels.rotate.velocity,
    opacity: channels.opacity.velocity,
  };
}

function applyStyles(track: MotionTrack): void {
  const values = extractValues(track.channels);
  const velocities = extractVelocities(track.channels);
  track.element.style.transform = track.composeTransform(values, velocities);
  if (track.tracksOpacity) {
    track.element.style.opacity = clampOpacity(values.opacity).toFixed(4);
  }
}

export class MotionDriver {
  private readonly tracks = new Map<string, MotionTrack>();
  private readonly activeIds = new Set<string>();
  private readonly scheduler: MotionScheduler;
  private readonly getReducedMotion: () => boolean;
  private readonly onFrameDelta?: (dtMs: number) => void;

  private rafId: number | null = null;
  private lastTimestamp: number | null = null;

  constructor(options: MotionDriverOptions = {}) {
    this.scheduler = options.scheduler ?? createBrowserScheduler();
    this.getReducedMotion = options.getReducedMotion ?? getPrefersReducedMotion;
    this.onFrameDelta = options.onFrameDelta;
  }

  public register(
    id: string,
    element: MotionStyleElement,
    initialValues: MotionTarget = {},
    options: MotionRegisterOptions = {},
  ): void {
    const merged: MotionValues = {
      ...DEFAULT_VALUES,
      ...initialValues,
    };

    const existing = this.tracks.get(id);
    if (existing) {
      existing.element = element;
      if (options.spring) existing.spring = options.spring;
      if (options.composeTransform) existing.composeTransform = options.composeTransform;
      if (initialValues.opacity !== undefined) existing.tracksOpacity = true;
      applyStyles(existing);
      return;
    }

    const track: MotionTrack = {
      id,
      element,
      channels: {
        x: createSpringState(merged.x),
        y: createSpringState(merged.y),
        scaleX: createSpringState(merged.scaleX),
        scaleY: createSpringState(merged.scaleY),
        rotate: createSpringState(merged.rotate),
        opacity: createSpringState(merged.opacity),
      },
      spring: options.spring ?? SPRING_FLUID,
      composeTransform: options.composeTransform ?? defaultComposeTransform,
      tracksOpacity: initialValues.opacity !== undefined,
      onSettle: null,
    };

    this.tracks.set(id, track);
    applyStyles(track);
  }

  public unregister(id: string): void {
    const track = this.tracks.get(id);
    if (track) {
      track.element.style.willChange = 'auto';
      track.onSettle = null;
    }
    this.tracks.delete(id);
    this.activeIds.delete(id);
    if (this.activeIds.size === 0) {
      this.stopLoop();
    }
  }

  public snapTo(id: string, values: MotionTarget): void {
    const track = this.tracks.get(id);
    if (!track) return;

    if (values.opacity !== undefined) {
      track.tracksOpacity = true;
    }

    for (const key of CHANNEL_KEYS) {
      const next = values[key];
      if (next !== undefined && Number.isFinite(next)) {
        track.channels[key] = createSpringState(next, next, 0, track.spring);
      }
    }

    track.onSettle = null;
    track.element.style.willChange = 'auto';
    applyStyles(track);
    this.activeIds.delete(id);
    if (this.activeIds.size === 0) {
      this.stopLoop();
    }
  }

  public animateTo(
    id: string,
    target: MotionTarget,
    options: MotionAnimateOptions = {},
  ): void {
    const track = this.tracks.get(id);
    if (!track) return;

    const spring = options.spring ?? track.spring;
    track.spring = spring;

    const reducedMotion = options.reducedMotion ?? this.getReducedMotion();

    if (options.from) {
      if (options.from.opacity !== undefined) {
        track.tracksOpacity = true;
      }
      for (const key of CHANNEL_KEYS) {
        const fromVal = options.from[key];
        if (fromVal !== undefined && Number.isFinite(fromVal)) {
          track.channels[key] = createSpringState(fromVal, fromVal, 0, spring);
        }
      }
    }

    if (target.opacity !== undefined) {
      track.tracksOpacity = true;
    }

    if (reducedMotion) {
      for (const key of CHANNEL_KEYS) {
        const nextVal = target[key];
        if (nextVal !== undefined && Number.isFinite(nextVal)) {
          track.channels[key] = retargetSpring(track.channels[key], nextVal, true, spring);
        }
      }
      track.onSettle = null;
      track.element.style.willChange = 'auto';
      applyStyles(track);
      this.activeIds.delete(id);
      if (this.activeIds.size === 0) {
        this.stopLoop();
      }
      options.onSettle?.();
      return;
    }

    let anyActive = false;
    let opacityActive = false;

    for (const key of CHANNEL_KEYS) {
      const nextVal = target[key];
      if (nextVal !== undefined && Number.isFinite(nextVal)) {
        track.channels[key] = retargetSpring(
          track.channels[key],
          nextVal,
          false,
          spring,
        );
      }
      if (!track.channels[key].settled) {
        anyActive = true;
        if (key === 'opacity') {
          opacityActive = true;
        }
      }
    }

    applyStyles(track);

    if (!anyActive) {
      track.onSettle = null;
      track.element.style.willChange = 'auto';
      this.activeIds.delete(id);
      if (this.activeIds.size === 0) {
        this.stopLoop();
      }
      options.onSettle?.();
      return;
    }

    track.onSettle = options.onSettle ?? null;
    track.element.style.willChange = opacityActive ? 'transform, opacity' : 'transform';
    this.activeIds.add(id);
    this.ensureRunning();
  }

  public getTrackValues(id: string): MotionValues | null {
    const track = this.tracks.get(id);
    return track ? extractValues(track.channels) : null;
  }

  public getTrackVelocities(id: string): MotionValues | null {
    const track = this.tracks.get(id);
    return track ? extractVelocities(track.channels) : null;
  }

  public impulse(
    id: string,
    velocityDelta: MotionTarget,
    options?: { spring?: SpringConfig; reducedMotion?: boolean },
  ): void {
    const track = this.tracks.get(id);
    if (!track) return;

    const reducedMotion = options?.reducedMotion ?? this.getReducedMotion();
    if (reducedMotion) return;

    if (options?.spring) {
      track.spring = options.spring;
    }

    let anyUpdated = false;
    for (const key of CHANNEL_KEYS) {
      const delta = velocityDelta[key];
      if (delta !== undefined && Number.isFinite(delta) && delta !== 0) {
        const ch = track.channels[key];
        track.channels[key] = {
          position: ch.position,
          velocity: ch.velocity + delta,
          target: ch.target,
          settled: false,
        };
        anyUpdated = true;
      }
    }

    if (!anyUpdated) return;

    track.element.style.willChange = 'transform';
    this.activeIds.add(id);
    this.ensureRunning();
  }

  public isRunning(): boolean {
    return this.rafId !== null;
  }

  public getActiveCount(): number {
    return this.activeIds.size;
  }

  private ensureRunning(): void {
    if (this.rafId !== null) return;
    this.lastTimestamp = null;
    this.rafId = this.scheduler.raf(this.tick);
  }

  private stopLoop(): void {
    if (this.rafId !== null) {
      this.scheduler.cancelRaf(this.rafId);
      this.rafId = null;
    }
    this.lastTimestamp = null;
  }

  private readonly tick = (timestamp: number): void => {
    this.rafId = null;

    const dtMs =
      this.lastTimestamp === null
        ? 16.6667
        : Math.max(0, timestamp - this.lastTimestamp);
    this.lastTimestamp = timestamp;

    if (this.onFrameDelta && dtMs > 0) {
      this.onFrameDelta(dtMs);
    }

    const dtSec = dtMs / 1000;
    const reducedMotion = this.getReducedMotion();
    const settledCallbacks: Array<() => void> = [];

    for (const id of Array.from(this.activeIds)) {
      const track = this.tracks.get(id);
      if (!track) {
        this.activeIds.delete(id);
        continue;
      }

      let allSettled = true;
      for (const key of CHANNEL_KEYS) {
        const ch = track.channels[key];
        if (!ch.settled) {
          const next = stepSpring(ch, track.spring, dtSec, { reducedMotion });
          track.channels[key] = next;
          if (!next.settled) {
            allSettled = false;
          }
        }
      }

      applyStyles(track);

      if (allSettled) {
        track.element.style.willChange = 'auto';
        this.activeIds.delete(id);
        const cb = track.onSettle;
        track.onSettle = null;
        if (cb) {
          settledCallbacks.push(cb);
        }
      }
    }

    for (let i = 0; i < settledCallbacks.length; i++) {
      settledCallbacks[i]();
    }

    if (this.activeIds.size > 0 && this.rafId === null) {
      this.rafId = this.scheduler.raf(this.tick);
    } else if (this.activeIds.size === 0) {
      this.lastTimestamp = null;
    }
  };
}

export const motionDriver = new MotionDriver({
  getReducedMotion: getPrefersReducedMotion,
  onFrameDelta: (dtMs) => {
    vibrancyController.recordFrameTime(dtMs);
  },
});

export interface UseSpringRefOptions {
  initial?: MotionTarget;
  spring?: SpringConfig;
  composeTransform?: MotionTransformComposer;
}

export function useSpringRef<T extends HTMLElement = HTMLDivElement>(
  options: UseSpringRefOptions = {},
) {
  const id = useId();
  const ref = useRef<T | null>(null);
  const optionsRef = useRef(options);
  optionsRef.current = options;

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    motionDriver.register(id, el, optionsRef.current.initial, {
      spring: optionsRef.current.spring,
      composeTransform: optionsRef.current.composeTransform,
    });
  }, [id]);

  useEffect(() => {
    return () => {
      motionDriver.unregister(id);
    };
  }, [id]);

  const animateTo = useCallback(
    (target: MotionTarget, animateOptions?: MotionAnimateOptions) => {
      motionDriver.animateTo(id, target, animateOptions);
    },
    [id],
  );

  const snapTo = useCallback(
    (values: MotionTarget) => {
      motionDriver.snapTo(id, values);
    },
    [id],
  );

  const getValues = useCallback(() => motionDriver.getTrackValues(id), [id]);

  return { ref, animateTo, snapTo, getValues };
}
