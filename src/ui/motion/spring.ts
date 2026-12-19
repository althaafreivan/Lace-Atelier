export interface SpringConfig {
  mass: number;
  stiffness: number;
  damping: number;
  restPositionDelta?: number;
  restVelocityDelta?: number;
}

export interface SpringState {
  position: number;
  velocity: number;
  target: number;
  settled: boolean;
}

export interface StepSpringOptions {
  reducedMotion?: boolean;
  maxDt?: number;
}

export const DEFAULT_MAX_DT = 0.064;
export const DEFAULT_REST_POSITION_DELTA = 0.001;
export const DEFAULT_REST_VELOCITY_DELTA = 0.001;

const CRITICAL_EPSILON = 1e-6;

export const SPRING_SNAPPY: SpringConfig = {
  mass: 0.8,
  stiffness: 460,
  damping: 34,
};

export const SPRING_FLUID: SpringConfig = {
  mass: 1.0,
  stiffness: 320,
  damping: 30,
};

export const SPRING_GENTLE: SpringConfig = {
  mass: 1.1,
  stiffness: 210,
  damping: 26,
};

export const SPRING_DETENT: SpringConfig = {
  mass: 0.7,
  stiffness: 560,
  damping: 30,
};

export const SPRING_SHEET: SpringConfig = {
  mass: 0.95,
  stiffness: 360,
  damping: 35,
};

function sanitizePositive(value: number, fallback: number): number {
  return Number.isFinite(value) && value > 0 ? value : fallback;
}

function sanitizeNonNegative(value: number, fallback: number): number {
  return Number.isFinite(value) && value >= 0 ? value : fallback;
}

function resolveRestDeltas(
  config?: Pick<SpringConfig, 'restPositionDelta' | 'restVelocityDelta'>,
): { restPos: number; restVel: number } {
  return {
    restPos: sanitizePositive(
      config?.restPositionDelta ?? DEFAULT_REST_POSITION_DELTA,
      DEFAULT_REST_POSITION_DELTA,
    ),
    restVel: sanitizePositive(
      config?.restVelocityDelta ?? DEFAULT_REST_VELOCITY_DELTA,
      DEFAULT_REST_VELOCITY_DELTA,
    ),
  };
}

export function getSpringDampingRatio(config: SpringConfig): number {
  const m = sanitizePositive(config.mass, 1);
  const k = sanitizePositive(config.stiffness, 100);
  const c = sanitizeNonNegative(config.damping, 10);
  return c / (2 * Math.sqrt(k * m));
}

export function createSpringState(
  initialValue: number,
  target: number = initialValue,
  velocity = 0,
  config?: Pick<SpringConfig, 'restPositionDelta' | 'restVelocityDelta'>,
): SpringState {
  const safeTarget = Number.isFinite(target) ? target : 0;
  const safePos = Number.isFinite(initialValue) ? initialValue : safeTarget;
  const safeVel = Number.isFinite(velocity) ? velocity : 0;
  const { restPos, restVel } = resolveRestDeltas(config);
  const settled =
    Math.abs(safePos - safeTarget) <= restPos && Math.abs(safeVel) <= restVel;
  if (settled) {
    return {
      position: safeTarget,
      velocity: 0,
      target: safeTarget,
      settled: true,
    };
  }
  return {
    position: safePos,
    velocity: safeVel,
    target: safeTarget,
    settled: false,
  };
}

/**
 * Retargets a spring in-flight while preserving exact position and velocity
 * for interruption-safe UI transitions.
 */
export function retargetSpring(
  state: SpringState,
  newTarget: number,
  reducedMotion = false,
  config?: Pick<SpringConfig, 'restPositionDelta' | 'restVelocityDelta'>,
): SpringState {
  const safeTarget = Number.isFinite(newTarget) ? newTarget : state.target;
  if (reducedMotion) {
    return {
      position: safeTarget,
      velocity: 0,
      target: safeTarget,
      settled: true,
    };
  }

  const safePos = Number.isFinite(state.position) ? state.position : safeTarget;
  const safeVel = Number.isFinite(state.velocity) ? state.velocity : 0;
  const { restPos, restVel } = resolveRestDeltas(config);
  const settled =
    Math.abs(safePos - safeTarget) <= restPos && Math.abs(safeVel) <= restVel;

  if (settled) {
    return {
      position: safeTarget,
      velocity: 0,
      target: safeTarget,
      settled: true,
    };
  }

  return {
    position: safePos,
    velocity: safeVel,
    target: safeTarget,
    settled: false,
  };
}

/**
 * Analytical closed-form damped harmonic oscillator solver.
 * Handles underdamped, critically damped, and overdamped regimes with zero
 * numerical blow-up regardless of timestep size.
 */
export function stepSpring(
  state: SpringState,
  config: SpringConfig,
  dtSeconds: number,
  options?: StepSpringOptions,
): SpringState {
  const safeTarget = Number.isFinite(state.target) ? state.target : 0;
  if (options?.reducedMotion) {
    return {
      position: safeTarget,
      velocity: 0,
      target: safeTarget,
      settled: true,
    };
  }

  const { restPos, restVel } = resolveRestDeltas(config);
  const safePos = Number.isFinite(state.position) ? state.position : safeTarget;
  const safeVel = Number.isFinite(state.velocity) ? state.velocity : 0;

  const u0 = safePos - safeTarget;
  if (state.settled || (Math.abs(u0) <= restPos && Math.abs(safeVel) <= restVel)) {
    return {
      position: safeTarget,
      velocity: 0,
      target: safeTarget,
      settled: true,
    };
  }

  if (!Number.isFinite(dtSeconds) || dtSeconds <= 0) {
    return {
      position: safePos,
      velocity: safeVel,
      target: safeTarget,
      settled: false,
    };
  }

  const maxDt = sanitizePositive(options?.maxDt ?? DEFAULT_MAX_DT, DEFAULT_MAX_DT);
  const t = Math.min(dtSeconds, maxDt);

  const m = sanitizePositive(config.mass, 1);
  const k = sanitizePositive(config.stiffness, 320);
  const c = sanitizeNonNegative(config.damping, 30);

  const omega0 = Math.sqrt(k / m);
  const zeta = c / (2 * Math.sqrt(k * m));

  let u: number;
  let v: number;

  if (zeta < 1 - CRITICAL_EPSILON) {
    // Underdamped regime
    const omegaD = omega0 * Math.sqrt(Math.max(0, 1 - zeta * zeta));
    const A = u0;
    const B = (safeVel + zeta * omega0 * u0) / omegaD;
    const decay = Math.exp(-zeta * omega0 * t);
    const cos = Math.cos(omegaD * t);
    const sin = Math.sin(omegaD * t);
    u = decay * (A * cos + B * sin);
    v =
      decay *
      ((-zeta * omega0 * A + omegaD * B) * cos +
        (-zeta * omega0 * B - omegaD * A) * sin);
  } else if (Math.abs(zeta - 1) <= CRITICAL_EPSILON) {
    // Critically damped regime
    const A = u0;
    const B = safeVel + omega0 * u0;
    const decay = Math.exp(-omega0 * t);
    u = decay * (A + B * t);
    v = decay * (B - omega0 * (A + B * t));
  } else {
    // Overdamped regime
    const gamma = omega0 * Math.sqrt(Math.max(0, zeta * zeta - 1));
    const r1 = -omega0 * zeta + gamma;
    const r2 = -omega0 * zeta - gamma;
    const c1 = (safeVel - r2 * u0) / (2 * gamma);
    const c2 = u0 - c1;
    const e1 = Math.exp(r1 * t);
    const e2 = Math.exp(r2 * t);
    u = c1 * e1 + c2 * e2;
    v = c1 * r1 * e1 + c2 * r2 * e2;
  }

  if (!Number.isFinite(u) || !Number.isFinite(v)) {
    return {
      position: safeTarget,
      velocity: 0,
      target: safeTarget,
      settled: true,
    };
  }

  if (Math.abs(u) <= restPos && Math.abs(v) <= restVel) {
    return {
      position: safeTarget,
      velocity: 0,
      target: safeTarget,
      settled: true,
    };
  }

  return {
    position: safeTarget + u,
    velocity: v,
    target: safeTarget,
    settled: false,
  };
}
