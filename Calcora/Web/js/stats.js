// stats.js — SD (single variable) and REG (paired variable) calculations.
//
// Samples are stored untransformed.  The regression type decides how x and y
// are mapped before the sums are taken, which is why switching type inside REG
// mode re-derives everything from the same data instead of losing it.

import {numeric, decimalParts, decimalAdd} from './numeric-backend.js';

// W4: (-1E68)*1E-34 + 1E84*1E-50 is exactly zero on hardware.
// Form raw weighted monomials in decimal before converting to a Number;
// avoid a binary product residual that later cancellation magnifies.
// Transformed regression fitting retains its separate numerical policy.
function weightedProduct(...values) {
  if (!values.every(Number.isFinite)) return values.reduce((p, x) => p * x, 1);
  let coefficient = 1n, scale = 0;
  for (const value of values) {
    const part = decimalParts(value);
    coefficient *= part.coefficient;
    scale += part.scale;
  }
  return Number(`${coefficient}e${-scale}`);
}

// Only centre the samples in decimal for SD and fitting. Keep the ordered
// raw sums above and the observed W26 order dependence of n and S-SUM.
function column(values) {
  if (!values.every(Number.isFinite)) MathErr();
  const parts = values.map(decimalParts);
  const scale = Math.max(0, ...parts.map(p => p.scale));
  return { scale, values: parts.map(p => p.coefficient * 10n ** BigInt(scale - p.scale)) };
}
const unscale = (n, scale) => Number(`${n}e${-scale}`);
const total = values => values.reduce((a,b) => a+b, 0n);
function statistics(rows, reciprocal) {
  // Represent the transformed abscissas as x[i] * 10^(-xs) / xd.
  // A common denominator for all reciprocal fractions keeps repeating
  // decimals and differences of nearly equal reciprocals exact.
  let {values:x,scale:xs} = column(rows.map(d=>d.x));
  let xd = 1n;
  if (reciprocal) {
    for (const value of x) {
      if (!value) MathErr();
      const abs = value < 0n ? -value : value;
      let a = xd, b = abs;
      while (b) [a,b] = [b,a%b];
      xd = xd/a * abs;
    }
    x = x.map(value => xd/value);
    xs = -xs;
  }
  const {values:y,scale:ys} = column(rows.map(d=>d.y));
  const {values:f,scale:fs} = column(rows.map(d=>d.f));
  let sx=0n, sy=0n, sx2=0n, sy2=0n, sxy=0n;
  for (let i=0; i<rows.length; i++) {
    const a=x[i], b=y[i], ax=f[i]*a, by=f[i]*b, ax2=ax*a;
    sx+=ax; sy+=by; sx2+=ax2; sy2+=by*b; sxy+=ax*b;
  }
  return {xd,xs,ys,fs,n:total(f),sx,sy,sx2,sy2,sxy};
}

export const REG_TYPES = ['Lin', 'Log', 'Exp', 'Pwr', 'Inv', 'Quad', 'AB-Exp'];

const MathErr = () => { const e = new Error('Math ERROR'); e.mathError = true; throw e; };
const frequency = (f) => {
  // Frequencies are signed weights: measured REG Program 1,2;-3DT gives
  // n=-3, Sx=-3, Sy=-6. Measured zero-weight rows contribute no sums but
  // remain present for min/max (1,2 DT followed by 9,8;0 DT gives maxX=9).
  if (!Number.isFinite(f)) MathErr();
  return f;
};

// Convert an exact decimal ratio only after cancellation has been resolved.
// Keeping twenty quotient digits avoids first overflowing Number(n)/Number(d).
function decimalRatio(n, d, exponent = 0) {
  if (n === 0n) return 0;
  const negative = (n < 0n) !== (d < 0n);
  if (n < 0n) n = -n;
  if (d < 0n) d = -d;
  const places = 20 - (String(n).length - String(d).length);
  const q = places >= 0 ? n * 10n ** BigInt(places) / d : n / (d * 10n ** BigInt(-places));
  return Number(`${negative ? '-' : ''}${q}e${exponent - places}`);
}

// Predict in shifted log coordinates. Two large, nearby sample values
// need not have distinguishable native logarithms, even though the
// logarithm of their ratio is well resolved.
function logRatio(v, ref = 1) {
  if (!(v > 0 && ref > 0)) MathErr();
  if (ref === 1) return numeric.ln(v);
  const change = decimalAdd(v, -ref) / ref;
  return Math.abs(change) < 0.5 ? Math.log1p(change) : Math.log(v / ref);
}
function mapX(type, x, ref) {
  if (type === 'Log' || type === 'Pwr') return logRatio(x, ref);
  if (type === 'Inv') { if (x === 0) MathErr(); return 1 / x; }
  return x;
}
function mapY(type, y, ref) {
  if (type === 'Exp' || type === 'Pwr' || type === 'AB-Exp') {
    return logRatio(y, ref);
  }
  return y;
}

export class StatStore {
  constructor() { this.clear(); }

  clear() { this.clearSamples(); this.type = 'Lin'; }

  // ClrStat deletes data; the selected regression model is a separate setting.
  clearSamples() {
    this.data = [];
    this.lastInput = { x: 0, y: 0 };
  }

  get n() { return this.data.reduce((s,d) => decimalAdd(s,d.f),0); }
  get count() { return this.data.length; }

  add(x, y = 0, f = 1) {
    this.data.push({ x, y, f: frequency(f) });
    // DT remembers the entered coordinates even when their weight is zero.
    // This register is independent of Ans and of the browsed/last data row.
    this.lastInput = { x, y };
  }
  setFrequencyAt(i, f) { this.data[i].f = frequency(f); }
  removeAt(i) { this.data.splice(i, 1); }

  /**
   * Accumulate sample data.
   *
   * S-SUM, S-VAR and MINMAX always operate on the values the user entered.
   * Non-linear regression coefficients, however, are calculated from the
   * guide's linearised coordinates (ln x, ln y or 1/x). Keep those two views
   * explicit so selecting a regression type never changes the sample stats.
   */
  sums(paired, transformed = false) {
    const t = this.type;
    const s = {
      n: 0, x: 0, x2: 0, y: 0, y2: 0, xy: 0, x3: 0, x4: 0, x2y: 0,
      minX: Infinity, maxX: -Infinity, minY: Infinity, maxY: -Infinity
    };
    for (const d of this.data) {
      const x = paired && transformed ? mapX(t, d.x) : d.x;
      const y = paired ? (transformed ? mapY(t, d.y) : d.y) : 0;
      const f = d.f;
      s.n = decimalAdd(s.n, f);
      if (transformed && f !== 0) {
        s.x += f * x; s.x2 += f * x * x; s.x3 += f * x ** 3; s.x4 += f * x ** 4;
        s.y += f * y; s.y2 += f * y * y; s.xy += f * x * y; s.x2y += f * x * x * y;
      } else if (!transformed) {
        s.x = decimalAdd(s.x, weightedProduct(f, x));
        s.x2 = decimalAdd(s.x2, weightedProduct(f, x, x));
        s.x3 = decimalAdd(s.x3, weightedProduct(f, x, x, x));
        s.x4 = decimalAdd(s.x4, weightedProduct(f, x, x, x, x));
        s.y = decimalAdd(s.y, weightedProduct(f, y));
        s.y2 = decimalAdd(s.y2, weightedProduct(f, y, y));
        s.xy = decimalAdd(s.xy, weightedProduct(f, x, y));
        s.x2y = decimalAdd(s.x2y, weightedProduct(f, x, x, y));
      }
      s.minX = Math.min(s.minX, x); s.maxX = Math.max(s.maxX, x);
      s.minY = Math.min(s.minY, y); s.maxY = Math.max(s.maxY, y);
    }
    return s;
  }

  logReference() {
    // Retain the usual natural-log origin for broad ranges. Near a large
    // common offset, fit coefficients and predictions in the same relative
    // coordinates, independently of the entry order or zero-frequency rows.
    const active = this.data.filter(d => d.f !== 0);
    const anchor = key => {
      const values = active.map(d => d[key]);
      const low = Math.min(...values), high = Math.max(...values);
      return low > 0 && high <= 2 * low ? low : 1;
    };
    return {
      x: ['Log','Pwr'].includes(this.type) ? anchor('x') : 1,
      y: ['Exp','AB-Exp','Pwr'].includes(this.type) ? anchor('y') : 1
    };
  }

  moments(paired, transformed = false, ref) {
    const reciprocal = paired && transformed && this.type === 'Inv';
    const rows = this.data.map(d => ({
      x: paired && transformed && !reciprocal ? mapX(this.type, d.x, ref?.x) : d.x,
      y: paired ? (transformed ? mapY(this.type, d.y, ref?.y) : d.y) : 0,
      f: d.f
    }));
    const {n,sx,sy,sx2,sy2,sxy,xd,xs,ys,fs} = statistics(rows, reciprocal);
    if (!n || !this.n) MathErr();
    // Exact centred numerators. Form ratios before converting to Number,
    // so squaring large/tiny variances cannot make a false r=0 or Infinity.
    const xx=n*sx2-sx*sx, yy=n*sy2-sy*sy, xy=n*sxy-sx*sy;
    const intercept = sy*xx - sx*xy;
    return {
      n:unscale(n,fs), meanX:decimalRatio(sx,n*xd,-xs), meanY:decimalRatio(sy,n,-ys),
      xx:decimalRatio(xx,n*xd*xd,-fs-2*xs), yy:decimalRatio(yy,n,-fs-2*ys),
      xy:decimalRatio(xy,n*xd,-fs-xs-ys),
      fit(name) {
        if (!xx) MathErr();
        if (name === 'r') {
          if (xx*yy <= 0n) MathErr();
          return (xy<0n?-1:1) * Math.sqrt(decimalRatio(xy*xy,xx*yy));
        }
        if (name === 'a') return decimalRatio(intercept,n*xx,-ys);
        if (name === 'b') return decimalRatio(xy*xd,xx,xs-ys);
        MathErr();
      },
      predict(kind, v) {
        if (!xx || !Number.isFinite(v)) MathErr();
        const inverse = kind === 'x';
        const {coefficient,scale} = decimalParts(v);
        const invertQuery = reciprocal && !inverse;
        if (invertQuery && !coefficient) MathErr();
        const shift = invertQuery ? xs + scale : (inverse ? ys : xs) - scale;
        const u = (invertQuery ? xd : coefficient) * 10n ** BigInt(Math.max(0,shift));
        const d = (invertQuery ? coefficient : 1n) * 10n ** BigInt(Math.max(0,-shift));
        if (!inverse) return decimalRatio(intercept*d+n*xy*u, n*xx*d, -ys);
        const delta = n*xx*u - intercept*d;
        if (reciprocal) {
          // Measured Inv: a constant fit returns zero except at its level.
          if (!delta || v === decimalRatio(intercept,n*xx,-ys)) MathErr();
          return decimalRatio(n*xy*d*xd,delta,xs);
        }
        if (!xy) MathErr();
        return decimalRatio(delta,n*xy*d,-xs);
      }
    };
  }

  quadraticFit(raw = this.sums(true, true)) {
    // Work in sample-relative coordinates, not x^4 sums. Physical samples
    // (10001,1), (10002,4), (10003,9) determine (x-10000)^2; subtracting the
    // original fourth moments incorrectly makes that full-rank fit singular.
    if (new Set(this.data.map(d => d.x)).size < 3) MathErr();
    // Keep the old raw-moment overflow/underflow boundary. Hardware evidence
    // here covers cancellation in ordinary inputs, not an enlarged range.
    if (this.data.some(d => ![d.x,d.y,d.f].every(Number.isFinite)) ||
        !Object.values(raw).every(Number.isFinite)) MathErr();
    const oldXX=raw.x2-raw.x*raw.x/raw.n;
    const oldXX2=raw.x3-raw.x*raw.x2/raw.n;
    const oldX2X2=raw.x4-raw.x2*raw.x2/raw.n;
    const oldFirst=oldXX*oldX2X2, oldSecond=oldXX2*oldXX2;
    if (![oldXX,oldXX2,oldX2X2,oldFirst,oldSecond].every(Number.isFinite) ||
        (oldXX !== 0 && oldX2X2 !== 0 && oldFirst === 0) ||
        (oldXX2 !== 0 && oldSecond === 0) ||
        this.data.some(d => d.x !== 0 && d.x ** 4 === 0)) MathErr();
    // Decimal integer coordinates preserve exact zeros without an epsilon
    // clamp, including linear/constant fits and genuinely small curvature.
    // This is a local solver repair, not a claim about the firmware's BCD.
    const parts = this.data.map(d => ({x:decimalParts(d.x),y:decimalParts(d.y),f:decimalParts(d.f)}));
    const xs = Math.max(...parts.map(d => d.x.scale));
    const ys = Math.max(...parts.map(d => d.y.scale));
    const fs = Math.max(...parts.map(d => d.f.scale));
    // Finite Number spellings fit within this span; reject malformed imported
    // state before constructing unbounded powers. Live REG has at most 40 rows.
    if (parts.some(d => xs-d.x.scale>640 || ys-d.y.scale>640 || fs-d.f.scale>640)) MathErr();
    const integer = (p, scale) => p.coefficient * 10n ** BigInt(scale - p.scale);
    // A zero-weight outlier is visible to min/max but must not be
    // the origin of the prediction, where it could erase a smaller fit.
    const first = this.data.findIndex(d => d.f !== 0);
    if (first < 0) MathErr();
    const originX = integer(parts[first].x, xs), originY = integer(parts[first].y, ys);
    let n=0n, sx=0n, sx2=0n, sx3=0n, sx4=0n, sy=0n, sxy=0n, sx2y=0n;
    for (const d of parts) {
      const x=integer(d.x,xs)-originX, y=integer(d.y,ys)-originY, f=integer(d.f,fs), x2=x*x;
      n+=f; sx+=f*x; sx2+=f*x2; sx3+=f*x2*x; sx4+=f*x2*x2;
      sy+=f*y; sxy+=f*x*y; sx2y+=f*x2*y;
    }
    const xx=n*sx2-sx*sx, xx2=n*sx3-sx*sx2, x2x2=n*sx4-sx2*sx2;
    const xy=n*sxy-sx*sy, x2y=n*sx2y-sx2*sy;
    const den=xx*x2x2-xx2*xx2;
    if (den === 0n) MathErr();
    const bn=xy*x2x2-x2y*xx2, cn=x2y*xx-xy*xx2;
    const an=sy*den-bn*sx-cn*sx2, common=n*den;
    const a=decimalRatio(an+(originY*den-bn*originX+cn*originX*originX)*n,common,-ys);
    const b=decimalRatio(bn-2n*cn*originX,den,xs-ys);
    const c=decimalRatio(cn,den,2*xs-ys);
    return {a,b,c,origin:this.data[first].x,originY:this.data[first].y,scale:1,
      alpha:decimalRatio(an,common,-ys),beta:decimalRatio(bn,den,xs-ys),gamma:c,
      predict(v) {
        if (!Number.isFinite(v)) MathErr();
        // Keep the common denominator through Horner evaluation. Rounding
        // the coefficients first can erase a small ordinate at a fitted x.
        const query = decimalParts(v);
        const scale = Math.max(query.scale, xs);
        const d = 10n ** BigInt(scale-xs);
        const u = integer(query,scale) - originX*d;
        const base = (originY*common + an)*d*d;
        return decimalRatio(base + n*u*(bn*d + cn*u), common*d*d, -ys);
      }};
  }

  value(name, paired) {
    // REG Lin: reading Σy before any DT caused Math on the 206B probe.
    // A real observation (including zero weight) is distinct from no row.
    if (paired && this.type === 'Lin' && name === 'Sy' && !this.data.length) {
      const e = new Error('Math ERROR');
      e.mathError = true;
      e.emptyStat = name;
      throw e;
    }
    const s = this.sums(paired);
    // A recorded zero-weight row still has coordinates: physical S8 reads
    // n=0 followed by maxX=1. Empty tables and zero-total means stay invalid.
    const hasRowValue = this.data.length && ['n', 'minX', 'maxX', 'minY', 'maxY'].includes(name);
    if (s.n === 0 && !hasRowValue &&
        !['Sx', 'Sx2', 'Sy', 'Sy2', 'Sxy', 'Sx3', 'Sx4', 'Sx2y'].includes(name)) {
      MathErr();
    }

    switch (name) {
      case 'n': return s.n;
      case 'Sx': return s.x;
      case 'Sx2': return s.x2;
      case 'Sy': return s.y;
      case 'Sy2': return s.y2;
      case 'Sxy': return s.xy;
      case 'Sx3': return s.x3;
      case 'Sx4': return s.x4;
      case 'Sx2y': return s.x2y;
      case 'xbar': return s.x / s.n;
      case 'ybar': return s.y / s.n;
      // Physical signed-frequency S9 returns zero for population SD with a
      // negative total frequency. Positive-frequency variance is unchanged;
      // extending this domain guard to y is a shared local rule, not a new
      // physical observation. Zero-total inputs were rejected above.
      case 'xsn': return s.n < 0 ? 0 : Math.sqrt(this.moments(paired).xx / s.n);
      case 'ysn': return s.n < 0 ? 0 : Math.sqrt(this.moments(paired).yy / s.n);
      case 'xsn1': {
        if (s.n <= 1) MathErr();
        return Math.sqrt(this.moments(paired).xx / (s.n - 1));
      }
      case 'ysn1': {
        if (s.n <= 1) MathErr();
        return Math.sqrt(this.moments(paired).yy / (s.n - 1));
      }
      case 'minX': return s.minX;
      case 'maxX': return s.maxX;
      case 'minY': return s.minY;
      case 'maxY': return s.maxY;
      default: return this.coef(name, this.sums(true, true));
    }
  }

  coef(name, s) {
    // Signed weights remain valid for n, sums and means. The measured
    // all-negative-weight example rejects regression b despite a finite ratio.
    if (s.n <= 0) MathErr();
    const t = this.type;
    if (t === 'Quad') {
      const { a, b, c } = this.quadraticFit(s);
      if (name === 'a') return a;
      if (name === 'b') return b;
      if (name === 'c') return c;
      MathErr();
    }
    const ref = this.logReference();
    const m = this.moments(true, true, ref);
    const value = name === 'a' && ref.x !== 1
      ? m.predict('y', -numeric.ln(ref.x)) : m.fit(name);
    if (name === 'a' && ['Exp','Pwr','AB-Exp'].includes(t)) return ref.y * Math.exp(value);
    return name === 'b' && t === 'AB-Exp' ? Math.exp(value) : value;
  }

  /** Estimated values: 'x', 'y', 'x1', 'x2'. */
  estimate(kind, v) {
    const t = this.type;
    const s = this.sums(true, true);
    if (t === 'Quad') {
      const fit = this.quadraticFit(s);
      if (kind === 'y') return fit.predict(v);
      const { origin, originY, scale, alpha, beta, gamma } = fit;
      // W25: native inverse regression has the same finite decimal square-root
      // and cancellation boundaries as ordinary calculator arithmetic. Binary
      // Math.sqrt/subtraction produced a different small root (and a spurious
      // nonzero at the larger scale). Keep the fitted-coordinate model; do not
      // replace the native formula by a mathematically stable root algorithm.
      const constant = numeric.add(numeric.sub(originY, v), alpha);
      const disc = numeric.sub(numeric.mul(beta, beta), numeric.mul(numeric.mul(4, gamma), constant));
      if (disc < 0 || gamma === 0) MathErr();
      const rt = numeric.sqrt(disc);
      const numerator = kind === 'x1' ? numeric.add(-beta, rt) : numeric.sub(-beta, rt);
      return numeric.add(origin, numeric.mul(scale, numeric.div(numerator, numeric.mul(2, gamma))));
    }
    if (s.n <= 0 || (kind !== 'x' && kind !== 'y')) MathErr();
    if (t === 'Lin') return this.moments(true).predict(kind, v);
    if (t === 'Inv') return this.moments(true, true).predict(kind, v);
    // Avoid exp(intercept) * exp(slope*x), which can be 0 * Infinity
    // for a small, well-defined answer. Raw coefficients are independent.
    const ref = this.logReference();
    const fit = this.moments(true, true, ref);
    if (kind === 'y') {
      if (t === 'Pwr' && v === 0) {
        const b = fit.fit('b');
        if (b < 0) MathErr();
        return b === 0 ? this.coef('a', s) : 0;
      }
      const predicted = fit.predict(kind, mapX(t, v, ref.x));
      return t === 'Log' ? predicted : ref.y * Math.exp(predicted);
    }
    const predicted = fit.predict(kind, mapY(t, v, ref.y));
    return t === 'Log' || t === 'Pwr' ? ref.x * Math.exp(predicted) : predicted;
  }
}
