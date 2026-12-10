/**
 * Safe arithmetic expression parser supporting +, -, *, /, unary +/-,
 * decimals, and parentheses without eval() or new Function().
 */
export function evaluateNumericExpression(rawInput: string, fallback: number): number {
  const src = rawInput.trim();
  if (!src) return fallback;

  let pos = 0;

  const skipWs = () => {
    while (pos < src.length && (src[pos] === ' ' || src[pos] === '\t')) {
      pos += 1;
    }
  };

  const parseExpr = (): number => {
    let left = parseTerm();
    while (true) {
      skipWs();
      const ch = src[pos];
      if (ch === '+') {
        pos += 1;
        left += parseTerm();
      } else if (ch === '-') {
        pos += 1;
        left -= parseTerm();
      } else {
        break;
      }
    }
    return left;
  };

  const parseTerm = (): number => {
    let left = parseFactor();
    while (true) {
      skipWs();
      const ch = src[pos];
      if (ch === '*') {
        pos += 1;
        left *= parseFactor();
      } else if (ch === '/') {
        pos += 1;
        const denom = parseFactor();
        if (!Number.isFinite(denom) || Math.abs(denom) < 1e-12) {
          throw new Error('Division by zero');
        }
        left /= denom;
      } else {
        break;
      }
    }
    return left;
  };

  const parseFactor = (): number => {
    skipWs();
    const ch = src[pos];
    if (ch === '+') {
      pos += 1;
      return parseFactor();
    }
    if (ch === '-') {
      pos += 1;
      return -parseFactor();
    }
    if (ch === '(') {
      pos += 1;
      const val = parseExpr();
      skipWs();
      if (src[pos] !== ')') {
        throw new Error('Unclosed parenthesis');
      }
      pos += 1;
      return val;
    }

    const start = pos;
    let sawDigit = false;
    let sawDot = false;
    while (pos < src.length) {
      const c = src[pos];
      if (c >= '0' && c <= '9') {
        sawDigit = true;
        pos += 1;
      } else if (c === '.' && !sawDot) {
        sawDot = true;
        pos += 1;
      } else {
        break;
      }
    }
    if (!sawDigit) {
      throw new Error('Expected number');
    }
    const num = Number(src.slice(start, pos));
    if (!Number.isFinite(num)) {
      throw new Error('Invalid number');
    }
    return num;
  };

  try {
    const value = parseExpr();
    skipWs();
    if (pos !== src.length || !Number.isFinite(value)) {
      return fallback;
    }
    return value;
  } catch {
    return fallback;
  }
}

export function roundToStep(value: number, step: number, decimals?: number): number {
  const stepDec = step < 1 ? Math.max(0, Math.ceil(-Math.log10(step))) : 0;
  const places = decimals ?? stepDec;
  const factor = Math.pow(10, places);
  return Math.round(value * factor) / factor;
}

export function clampValue(value: number, min?: number, max?: number): number {
  let out = value;
  if (min !== undefined) out = Math.max(min, out);
  if (max !== undefined) out = Math.min(max, out);
  return out;
}
