// expr.js — number model, parser and evaluator.
//
// The parser is recursive descent laid out in exactly the priority order the
// fx-50F II guide prints (CN-103/104; 1 = tightest):
//   1 parenthetical functions   2 postfix / ^( / xroot( / %   3 fractions
//   4 prefix (-) and base tags  5 statistical estimated values
//   6 omitted ×                7 nPr nCr ∠                    8 explicit × ÷
//   9 + -                     10 relational                  11 and
//  12 or xor xnor

import { K, unavailableModeToken } from './tokens.js';
import { numeric, decimalParts, decimalAdd, decimalMemorySubtract } from './numeric-backend.js';

export class CalcError extends Error {
  constructor(kind, at = -1) {
    super(kind + ' ERROR');
    this.kind = kind;
    this.at = at;
  }
}
const err = (kind, at) => { throw new CalcError(kind, at); };

// ---------------------------------------------------------------------------
// Values are always complex; the imaginary part is 0 for real results.
export const C = (re, im = 0) => ({ re, im });
export const isReal = (z) => Math.abs(z.im) < 1e-300;
export const asComplex = (value) => {
  const z = typeof value === 'number' ? C(value) : C(value.re, value.im);
  if (value?.complexFraction && (value.complexFraction.re || value.complexFraction.im)) {
    z.complexFraction = { ...value.complexFraction };
  }
  copyNativeFraction(value, z);
  return z;
};

/** Working precision through the active backend (historical function name). */
export function r15(x) {
  return numeric.roundWorking(x);
}
// Keep real memories as Numbers for existing modes, and retain both parts in CMPLX.
export function storedValue(value) {
  const z = asComplex(value);
  const guard = quotientGuards.get(value);
  // A rational reconstructed on recall can support later arithmetic, but
  // copying the stored decimal must not round it again via that rational.
  const origin = guard?.complex && !guard.fromMemory && guard;
  const re = storedCoordinate(z.re, origin && origin.re);
  const im = storedCoordinate(z.im, origin && origin.im);
  if (im === 0) return re;
  const result = C(re, im);
  if (z.complexFraction) result.complexFraction = { ...z.complexFraction };
  return result;
}
// Variable memory keeps the calibrated 15-digit decimal. A live COMP memory
// can retain a bounded real quotient origin separately, while Ans retains its
// working origin. No guard is serialized or used by equality/Rnd.
// Before ending it, commit eligible complex quotient coordinates from their
// working rational origin. Otherwise a squared quotient's arithmetic tail
// becomes permanent when rounded to memory, and later integer scaling fails.
// Real and complex quotients retain their origin through working arithmetic.
// An exactly integral product may correct a small arithmetic tail, including
// real quotient squares; nonintegral targets and exact comparisons stay intact.
const quotientGuards = new WeakMap();
// Operands of an immediately preceding complex sum, scoped to evaluation.
// They must not survive a variable write, Ans, Rnd or another operation.
const sumOperands = new WeakMap();
// An axis magnitude can still have a short fractional origin. Keep this
// only for the parent operation, never for Ans, memory, or comparisons.
const axisMagnitudes = new WeakMap();
const mixedMagnitude = Symbol('mixed magnitude');
function imaginaryFraction(z) {
  if (z.re !== 0 || !z.im) return null;
  const q = quotientGuards.get(z)?.im;
  if (!boundedStoredOrigin(q) || q.d === 1n) return null;
  // A short input magnitude can use separate conversions of d and d²
  // even if the square also fits the display's fraction budget. Keep
  // the original input bound when extending beyond the small-axis range.
  if (Math.abs(z.im) > 0.1 && !fitsFraction(q)) return null;
  // Require the actual working or stored spelling, not a nearby decimal.
  const n = Number(q.n), d = Number(q.d);
  return numeric.div(n,d) === z.im || numeric.roundSignificant(n/d) === z.im ? q : null;
}
function boundedStoredOrigin(origin) {
  return origin && origin.d <= 1000000n &&
    (origin.n < 0n ? -origin.n : origin.n) <= BigInt(Number.MAX_SAFE_INTEGER);
}
function storedCoordinate(value, origin) {
  let commit = value;
  // Same short-rational bounds as read-side recovery below. Do not promote
  // arbitrary decimals, widen all memories, or round genuinely nonintegral
  // values to integers. Comparisons and Rnd still see ordinary stored numbers.
  if (boundedStoredOrigin(origin)) {
    const exact = Number(origin.n) / Number(origin.d);
    if (exact !== 0 && Math.abs(value - exact) <= Math.abs(exact) * 1e-12) commit = exact;
  }
  return numeric.roundSignificant(commit);
}
export function workingValue(value) {
  const z = asComplex(value), guard = quotientGuards.get(value);
  if (guard) quotientGuards.set(z, guard);
  return z;
}
const gcd = (a,b) => { a=a<0n?-a:a; b=b<0n?-b:b; while(b)[a,b]=[b,a%b]; return a; };
function rational(n,d=1n){
  if(!d)return null;
  if(d<0n){n=-n;d=-d;}
  const g=gcd(n,d);n/=g;d/=g;
  return n.toString().length+d.toString().length>256?null:{n,d};
}
function scalarRational(x){
  if(!Number.isFinite(x))return null;
  const {coefficient:n,scale}=decimalParts(x);
  if(Math.abs(scale)>128)return null;
  return scale<0?rational(n*10n**BigInt(-scale)):rational(n,10n**BigInt(scale));
}
const qadd=(a,b)=>a&&b?rational(a.n*b.d+b.n*a.d,a.d*b.d):null;
const qneg=a=>a?{n:-a.n,d:a.d}:null;
const qsub=(a,b)=>qadd(a,qneg(b));
const qmul=(a,b)=>a&&b?rational(a.n*b.n,a.d*b.d):null;
const qdiv=(a,b)=>a&&b?rational(a.n*b.d,a.d*b.n):null;
// W15/W16: native real fractions retain bounded rational origin in COMP.
// Decimal memory is not reconstructed from proximity to a short fraction.
const nativeFractions = new WeakMap(), realMemoryOrigins = new WeakMap();
function copyNativeFraction(from, to) {
  const q = from && typeof from === 'object' && nativeFractions.get(from);
  if (q) nativeFractions.set(to, q);
  return to;
}
function fitsFraction(q) {
  return (q.n < 0n ? -q.n : q.n).toString().length + q.d.toString().length <= 10;
}
function nativeFractionValue(z, q) {
  // Keep the model bounded to short fractions. Larger results use the existing
  // decimal path; this guard is not a claim about the firmware's exact limit.
  if (!q || z.im !== 0 || !fitsFraction(q)) return z;
  z.re = r15(numeric.div(Number(q.n), Number(q.d)));
  if (q.d !== 1n) nativeFractions.set(z, q);
  return z;
}
function nativeFractionOperand(z) {
  if (z.im !== 0) return null;
  return nativeFractions.get(z) || (Number.isSafeInteger(z.re) ? rational(BigInt(z.re)) : null);
}
function nativeFractionOperation(z, a, b, op, introduce = false) {
  if (!introduce && !nativeFractions.has(a) && !nativeFractions.has(b)) return z;
  const p = nativeFractionOperand(a), q = nativeFractionOperand(b);
  return nativeFractionValue(z, ({ add:qadd, sub:qsub, mul:qmul, div:qdiv })[op](p, q));
}
// Pol/Rec update X and Y during evaluation so later operands can read them.
// Roll back only a failed expression, data row or Program statement. Keep
// the stored fraction metadata as well as the visible register values.
export function withCoordinateRollback(vars, tokens, run) {
  if (!tokens.some(t => t.id === 'Pol' || t.id === 'Rec')) return run();
  const origins = realMemoryOrigins.get(vars);
  const saved = ['X', 'Y'].map(k => [k, vars[k], origins?.get(k)]);
  try {
    return run();
  } catch (error) {
    const entries = realMemoryOrigins.get(vars);
    for (const [name, value, origin] of saved) {
      vars[name] = value;
      if (origin) entries.set(name, origin);
      else entries?.delete(name);
    }
    throw error;
  }
}

export function storeVariable(vars, name, value, round = true) {
  const stored = round ? storedValue(value) : value;
  if (round) {
    // Finishing the stored decimal can carry an in-range result past 1E100.
    const { re, im } = asComplex(stored);
    checkedScalar(re);
    checkedScalar(im);
  }
  vars[name] = stored;
  let entries = realMemoryOrigins.get(vars);
  const q = nativeFractions.get(value);
  // G6: retain a bounded real quotient origin across COMP variable writes,
  // without changing the decimal stored value or inferring origin on reload.
  const origin = quotientGuards.get(value);
  const guard = round && stored !== 0 && origin && !origin.complex &&
    origin.re.d > 1n && boundedStoredOrigin(origin.re) ? origin : null;
  if ((q || guard) && typeof stored === 'number') {
    if (!entries) realMemoryOrigins.set(vars, entries = new Map());
    entries.set(name, { stored, q, guard });
  } else entries?.delete(name);
  return stored;
}
// The keyboard and Program M keys share one accumulation boundary.
// Keep a short fraction through an exact doubling onto the imaginary axis.
// Rounding the two halves before adding can lose the fraction on recall.
// Convert the doubled quotient once at working precision. On the larger
// axis require both the operand and result to fit the short fraction budget.
export function accumulateMemory(vars, value, subtract, mode) {
  const current = asComplex(vars.M);
  const add = subtract ? decimalMemorySubtract : decimalAdd;
  const next = C(add(current.re, value.re), add(current.im, value.im));
  if (!Number.isFinite(next.re) || !Number.isFinite(next.im) ||
      Math.abs(next.re) >= 1e100 || Math.abs(next.im) >= 1e100) err('Math');
  if (mode === 'CMPLX' && next.im !== 0 &&
      current.re === (subtract ? value.re : -value.re) &&
      current.im === (subtract ? -value.im : value.im)) {
    const q = quotientGuards.get(value)?.im;
    const half = boundedStoredOrigin(q) && shortStoredRational(current.im);
    if (half && half.d === q.d && half.n === (subtract ? -q.n : q.n)) {
      const doubled = qadd(half, half);
      if (boundedStoredOrigin(doubled) &&
          (Math.abs(next.im) <= 0.1 || (fitsFraction(half) && fitsFraction(doubled)))) {
        next.im = numeric.div(Number(doubled.n), Number(doubled.d));
      }
    }
  }
  storeVariable(vars, 'M', next);
}
export function variableValue(vars, name, mode = 'COMP') {
  const value = vars[name] || 0, z = asComplex(value);
  const entry = mode === 'COMP' && realMemoryOrigins.get(vars)?.get(name);
  if (entry && entry.stored === value) {
    if (entry.q) nativeFractions.set(z, entry.q);
    if (entry.guard) quotientGuards.set(z, entry.guard);
  }
  return z;
}
const rationalPair=z=>quotientGuards.get(z)||{re:scalarRational(z.re),im:scalarRational(z.im)};

export function quotientCounterAdvance(start, step) {
  const increment = quotientGuards.get(step)?.re;
  if (!boundedStoredOrigin(increment) || increment.d === 1n) return null;
  let exact = quotientGuards.get(start)?.re || scalarRational(start.re);
  let previous = start.re;
  return (current) => {
    if (!Number.isFinite(current)) return undefined;
    if (current !== previous) exact = scalarRational(current);
    exact = qadd(exact, increment);
    if (!exact) return undefined;
    previous = Number(exact.n) / Number(exact.d);
    return previous;
  };
}
// Nov03: stored 4/3 then 9(X+i)^2 is integral. Nov05 W22/W23:
// stored complex quotients also recover integral scaled squares/cubes.
// Recover a short rational only when its calibrated quotient or rounded stored
// spelling is IDENTICAL to the memory value. This is a bounded model, not
// fuzzy equality or unlimited exact arithmetic. No history metadata is stored.
function shortStoredRational(value) {
  if (!Number.isFinite(value)) return null;
  if (Number.isSafeInteger(value)) return rational(BigInt(value));
  const source = scalarRational(Math.abs(value));
  if (!source) return null;
  let n=source.n,d=source.d,h0=0n,h1=1n,k0=1n,k1=0n;
  for (let i=0; i<32 && d; i++) {
    const a=n/d,h=a*h1+h0,k=a*k1+k0;
    if (k>1000000n || h>BigInt(Number.MAX_SAFE_INTEGER)) break;
    const numerator=Math.sign(value)*Number(h),denominator=Number(k);
    if (k>1n && (numeric.div(numerator,denominator)===value ||
        numeric.roundSignificant(numerator/denominator)===value)) {
      return rational(BigInt(Math.sign(value))*h,k);
    }
    [h0,h1,k0,k1]=[h1,h,k1,k];[n,d]=[d,n%d];
  }
  return null;
}
function storedNumericOperand(value, mode) {
  const z = asComplex(value);
  if (mode === 'BASE' && !isReal(z)) err('Math');
  if (mode !== 'CMPLX' || (Number.isInteger(z.re) && Number.isInteger(z.im))) return z;
  const re=shortStoredRational(z.re),im=shortStoredRational(z.im);
  // Both coordinates must match the bounded reconstruction exactly. Reads
  // never alter memory, comparisons, Rnd, or serialized decimal values.
  if (re && im) quotientGuards.set(z,{re,im,complex:z.im!==0,fromMemory:true});
  return z;
}
function guardQuotient(z,a,b,op){
  const active=quotientGuards.has(a)||quotientGuards.has(b);
  if(!active&&op!=='div')return z;
  const p=rationalPair(a),q=rationalPair(b);let result;
  const complex=Boolean(p.complex||q.complex||a.im!==0||b.im!==0);
  if(op==='add'||op==='sub'){
    const combine=op==='add'?qadd:qsub;
    const coordinate = (part) => {
      const left = a[part], right = op === 'add' ? b[part] : -b[part];
      // Once decimal alignment absorbs a nonzero operand, its rational
      // contribution must not reappear when a CMPLX result is stored.
      if (complex && left !== 0 && right !== 0 && (z[part] === left || z[part] === right)) {
        return scalarRational(z[part]);
      }
      return combine(p[part],q[part]);
    };
    result={re:coordinate('re'),im:coordinate('im')};
  }else if(op==='mul'){
    result={re:qsub(qmul(p.re,q.re),qmul(p.im,q.im)),im:qadd(qmul(p.re,q.im),qmul(p.im,q.re))};
  }else{
    const d=qadd(qmul(q.re,q.re),qmul(q.im,q.im));
    result={re:qdiv(qadd(qmul(p.re,q.re),qmul(p.im,q.im)),d),im:qdiv(qsub(qmul(p.im,q.re),qmul(p.re,q.im)),d)};
  }
  if(!result.re||!result.im)return z;
  result.complex=complex;
  quotientGuards.set(z,result);
  if(op==='mul')for(const part of ['re','im']){
    const value=result[part];if(value.d!==1n)continue;
    const target=Number(value.n);
    if(target!==0&&Number.isSafeInteger(target)&&Math.abs(z[part]-target)<=Math.abs(target)*1e-12)z[part]=target;
  }
  return z;
}
const rz = (z) => {
  const value=C(r15(z.re),r15(z.im)),guard=quotientGuards.get(z);
  if(guard)quotientGuards.set(value,guard);
  return copyNativeFraction(z, value);
};

const cadd = (a, b, mode) => guardQuotient(C(numeric.expressionAdd(a.re, b.re, mode), numeric.expressionAdd(a.im, b.im, mode)),a,b,'add');
const csub = (a, b, mode) => guardQuotient(C(
  numeric.expressionSub(a.re, b.re, mode),
  numeric.subtractImaginaryComponent(a.im, b.im, mode)
), a, b, 'sub');
// A complex product combines the decimal partial products before the
// completed coordinates undergo near-round-number normalization.
const addCompletedComponents = (left, right) => numeric.add(left, right);
// For a pure imaginary fraction times a decimal imaginary factor, convert
// the fraction at working precision before multiplying. Do not alter the
// stored/displayed coordinate or apply this to products of two fractions.
function imaginaryFactor(z, other) {
  if (Math.abs(z.im) > 0.1 || other.re !== 0 || Number.isInteger(other.im) || quotientGuards.has(other)) return z.im;
  const q = imaginaryFraction(z);
  return q ? numeric.div(Number(q.n), Number(q.d)) : z.im;
}
const cmul = (a, b, combine = addCompletedComponents) => guardQuotient(C(
  combine(numeric.multiplyComponent(a.re, b.re), -numeric.multiplyComponent(imaginaryFactor(a,b), imaginaryFactor(b,a))),
  combine(numeric.multiplyComponent(a.re, b.im), numeric.multiplyComponent(a.im, b.re))
),a,b,'mul');
function cdiv(a, b) {
  // Axis denominators use direct division. Squaring them in the general
  // formula changes calibrated guard digits and can introduce extra overflow.
  if (b.im === 0) {
    if (b.re === 0) err('Math');
    // Ordinary divisors need at least one place of amplification.
    // A live fractional magnitude can also require a separate square.
    const axis = axisMagnitudes.get(b);
    const sum = (axis || Math.abs(b.re) <= 0.1) && sumOperands.get(a);
    if (sum) {
      // For a live mixed magnitude, retain the separate decimal cuts of
      // the numerator product and divisor square. Amplifying divisors
      // already use the aligned-sum path below.
      if (axis === mixedMagnitude && Math.abs(b.re) > 0.1) {
        const square = numeric.multiplyComponent(b.re, b.re);
        // The live numerator uses the aligned difference before the
        // standalone imaginary subtraction rounds its last place.
        // A stored numerator no longer has sumOperands and bypasses this.
        const im = sum.sign < 0 ? numeric.sub(sum.left.im, sum.right.im) : a.im;
        const part = value => numeric.div(numeric.multiplyComponent(value, b.re), square);
        return guardQuotient(C(part(a.re), part(im)), a, b, 'div');
      }
      const fraction = axis === mixedMagnitude ? null : axis;
      const part = k => numeric.divideSumComponent(a[k], b.re, sum.left[k], sum.sign * sum.right[k], fraction);
      return guardQuotient(C(part('re'), part('im')), a, b, 'div');
    }
    return guardQuotient(C(numeric.div(a.re, b.re), numeric.div(a.im, b.re)),a,b,'div');
  }
  if (b.re === 0) return guardQuotient(C(numeric.div(a.im, b.im), -numeric.div(a.re, b.im)),a,b,'div');
  // Physical extreme complex quotients reject an overflowing/underflowing
  // squared denominator even when the mathematical final quotient is finite.
  // Use the same precision for the numerator and squared magnitude. An
  // early normalization on only one side can even make z/z differ from 1.
  const product = (x, y) => checkedScalar(numeric.multiplyComponent(x, y));
  const sum = (x, y) => checkedScalar(decimalAdd(x, y));
  const d = sum(product(b.re, b.re), product(b.im, b.im));
  if (d === 0) err('Math');
  return guardQuotient(C(
    numeric.div(sum(product(a.re, b.re), product(a.im, b.im)), d),
    numeric.div(sum(product(a.im, b.re), -product(a.re, b.im)), d)
  ),a,b,'div');
}

// ---------------------------------------------------------------------------
// Angle handling
const ANG = { Deg: Math.PI / 180, Rad: 1, Gra: Math.PI / 200 };
const toRad = (x, unit) => x * ANG[unit];
const fromRad = (x, unit) => {
  const q = x / (Math.PI / 2);
  // arg(i), Pol and inverse-function axes must use the same quarter turns as
  // the native pi token. Otherwise removing a false tangent exclusion zone
  // exposes a binary-pi endpoint as a finite angle beside the real pole.
  return Number.isInteger(q) ? numeric.mul(quarterTurn(unit),q) : x / ANG[unit];
};
// Recognise exact quarter turns in the calculator's own input units. Its pi
// constant has measured decimal guard digits, unlike JavaScript's Math.PI.
const CALCULATOR_PI = 3.14159265358980;
const quarterTurn = (unit) => unit === 'Deg' ? 90 : unit === 'Gra' ? 100 : CALCULATOR_PI / 2;
export function cartesianAngle(x, y, unit) {
  // Displaying the polar origin is allowed. Pol and arg check their domains
  // separately before requesting an angle.
  if (x === 0 && y === 0) return 0;
  // Diagonals are exact eighth turns. Avoid a binary-pi round-trip in Gra.
  if (Math.abs(x) === Math.abs(y)) {
    const diagonal = (x < 0 ? 1.5 : 0.5) * quarterTurn(unit);
    return y < 0 ? -diagonal : diagonal;
  }
  // Prefer +half-turn on the negative real axis, even with a signed zero.
  const radians = y === 0 && x < 0 ? Math.PI : Math.atan2(y, x);
  return fromRad(radians, unit);
}
function convertAngle(x, from, to) {
  if (from === to) return x;
  return numeric.div(numeric.mul(x, quarterTurn(to)), quarterTurn(from));
}
function requireTrigAngle(x, unit) {
  const limit = unit === 'Deg' ? 9e9 : unit === 'Gra' ? 1e10 : 157079632.7;
  if (Math.abs(x) >= limit) err('Math');
}
function reducedRadians(x, ctx, node) {
  const unit = ctx.angle;
  if (unit === 'Rad') {
    // Discard whole turns before rounding a known rational multiple of pi.
    // Never infer pi from a stored decimal, or revive an offset already
    // lost in arithmetic (in particular the measured near-pole errors).
    if (Math.abs(x) < 2*CALCULATOR_PI) return x;
    const origin = angleOrigin(node,ctx);
    if (origin?.unit !== 'Rad' || origin.offset?.n) return x;
    const {n,d} = origin.value;
    if (n % d === 0n) return x;
    const cycle = 4n*d;
    let remainder = n % cycle;
    if (remainder > 2n*d) remainder -= cycle;
    if (remainder < -2n*d) remainder += cycle;
    return Number(remainder)/Number(d) * (Math.PI/2);
  }
  const cycle = unit === 'Deg' ? 360 : 400, half = cycle / 2;
  let reduced = Math.abs(x) < cycle ? x : decimalAdd(x, -Math.trunc(x / cycle) * cycle);
  if (reduced > half) reduced = decimalAdd(reduced, -cycle);
  if (reduced < -half) reduced = decimalAdd(reduced, cycle);
  return toRad(reduced, unit);
}
// W13: 36*pi radians / 3 is an exact turn despite intermediate working
// rounding. Read only simple angle arithmetic; never evaluate an AST twice,
// propagate identities through stored angles, or snap nearby numerical values.
function angleOrigin(node, ctx) {
  if (!node) return null;
  const scalar = value => value && { value, unit: null };
  if (node.t === 'num') return scalar(scalarRational(Number(node.s + (node.exp == null ? '' : 'e' + node.exp))));
  if (node.t === 'val') {
    if (node.tok.id === 'pi') return { value: rational(2n), unit: 'Rad' };
    // Integer counters are exact scalar multipliers, not stored angle origins.
    if (node.tok.v) {
      const z = asComplex(ctx.vars[node.tok.v] || 0);
      return z.im === 0 && Number.isSafeInteger(z.re) ? scalar(scalarRational(z.re)) : null;
    }
    return null;
  }
  const a = angleOrigin(node.a ?? node.parts?.[0], ctx);
  if (!a) return null;
  if (node.t === 'neg') return { ...a, value: qneg(a.value), offset:qneg(a.offset) };
  if (node.t === 'post') {
    if (a.offset) return null;
    const from = { toDeg: 'Deg', toRad: 'Rad', toGra: 'Gra' }[node.f];
    if (!from || (a.unit && a.unit !== from)) return null;
    const value = a.unit ? a.value : from === 'Rad' ? null
      : qdiv(a.value, rational(from === 'Deg' ? 90n : 100n));
    return value && { value, unit: ctx.angle };
  }
  if (node.t !== 'bin' && !(node.t === 'frac' && node.parts.length === 2)) return null;
  const b = angleOrigin(node.b ?? node.parts?.[1], ctx);
  if (!b) return null;
  const f = node.t === 'frac' ? 'div' : node.f;
  // For a small explicit shift, carry the rational offset separately from
  // the quarter turns. This also covers -(pi+d) and 2*(pi/2+d).
  let value, unit, offset;
  if (f === 'mul' && !(a.unit && b.unit)) {
    value = qmul(a.value, b.value); unit = a.unit || b.unit;
    if (a.offset || b.offset) offset = a.offset ? qmul(a.offset,b.value) : qmul(b.offset,a.value);
  } else if (f === 'div' && !b.unit) {
    value = qdiv(a.value, b.value); unit = a.unit;
    if (a.offset) offset = qdiv(a.offset,b.value);
  } else if (f === 'add' || f === 'sub') {
    const combine = f === 'add' ? qadd : qsub;
    if (a.unit === b.unit) {
      value = combine(a.value, b.value); unit = a.unit;
      if (a.offset || b.offset) offset = combine(a.offset ?? rational(0n), b.offset ?? rational(0n));
    } else if (ctx.angle === 'Rad' && (a.unit || b.unit) === 'Rad') {
      unit = 'Rad';
      const zero = rational(0n);
      value = combine(a.unit ? a.value : zero, b.unit ? b.value : zero);
      offset = combine(a.unit ? a.offset ?? zero : a.value, b.unit ? b.offset ?? zero : b.value);
    }
  }
  if (offset === null) return null;
  return value ? { value, unit, offset } : null;
}
function originAxis(f, node, ctx) {
  const a = angleOrigin(node, ctx);
  if (!a || a.offset?.n || a.unit !== ctx.angle || a.value.n % a.value.d !== 0n) return undefined;
  const quadrant = Number(((a.value.n / a.value.d) % 4n + 4n) % 4n);
  if (f === 'tan' && quadrant % 2) err('Math');
  return f === 'sin' ? [0, 1, 0, -1][quadrant]
    : f === 'cos' ? [1, 0, -1, 0][quadrant] : 0;
}
function exactAxis(f, x, unit) {
  const quarter = quarterTurn(unit);
  const ratio = x / quarter;
  const q = unit === 'Rad' ? Math.round(ratio) : ratio;
  // Multiples such as 3*pi/2 have already passed through decimal working
  // precision. Compare that reconstructed value exactly, not with an epsilon.
  if (!Number.isInteger(q) || (unit === 'Rad' && x !== numeric.mul(quarter, q))) return undefined;
  const quadrant = ((q % 4) + 4) % 4;
  if (f === 'tan' && quadrant % 2) err('Math');
  return f === 'sin' ? [0, 1, 0, -1][quadrant]
    : f === 'cos' ? [1, 0, -1, 0][quadrant] : 0;
}
// Preserve the decimal distance to a nearby axis before converting to binary
// radians. Do not snap finite inputs onto a pole, including at large turn counts.
function nearAxis(f, angle, ctx, node) {
  const unit = ctx.angle, step = quarterTurn(unit), q = Math.round(angle / step);
  if (!q || Math.abs(angle - q * step) > 0.1) return;
  let d;
  if (unit === 'Rad') {
    const delta = decimalAdd(angle, -numeric.mul(step, q));
    if (Math.abs(delta) >= 1e-8) return;
    const matches = origin => origin?.unit === 'Rad' && origin.value.n === BigInt(q) * origin.value.d;
    const origin = angleOrigin(node, ctx);
    if (matches(origin) && origin.offset) {
      d = Number(origin.offset.n) / Number(origin.offset.d);
      if (Math.abs(d) >= 1e-8) return;
    } else {
      // Non-integer variables have no symbolic angle provenance. Retain the
      // decimal displacement only beside an explicit, exact quarter turn.
      if (node?.t !== 'bin' || (node.f !== 'add' && node.f !== 'sub')) return;
      const a = angleOrigin(node.a, ctx), b = angleOrigin(node.b, ctx);
      const count = node.f === 'add' ? q : -q;
      if (!(matches(a) && !a.offset?.n) && !(b?.unit === 'Rad' && !b.offset?.n &&
          b.value.n === BigInt(count) * b.value.d)) return;
      d = delta;
    }
  } else {
    d = toRad(decimalAdd(angle, -q * step), unit);
  }
  const k = (q % 4 + 4) % 4;
  if (f === 'tan') return k % 2 ? -1 / Math.tan(d) : Math.tan(d);
  const index = (k + Number(f === 'cos')) % 4;
  return (index >= 2 ? -1 : 1) * (index % 2 ? Math.cos(d) : Math.sin(d));
}
function rectangularParts(r, angle, ctx, node) {
  const unit = ctx.angle;
  const radians = reducedRadians(angle, ctx, node);
  const x = r * (originAxis('cos', node, ctx) ?? exactAxis('cos', angle, unit) ?? nearAxis('cos', angle, ctx, node) ?? Math.cos(radians));
  const y = r * (originAxis('sin', node, ctx) ?? exactAxis('sin', angle, unit) ?? nearAxis('sin', angle, ctx, node) ?? Math.sin(radians));
  // Finish both coordinates before returning them or storing them in X and Y.
  return C(numeric.roundSignificant(x), numeric.roundSignificant(y));
}

// ---------------------------------------------------------------------------
// Base-n word sizes.  The guide gives 10 binary digits, 10 octal digits and a
// 32-bit signed decimal/hex range, so each base has its own word width.
export const WORD_BITS = { 2: 10, 8: 30, 10: 32, 16: 32 };

export function fitsWord(value, base) {
  const bound = 2 ** ((WORD_BITS[base] || 32) - 1);
  return Number.isInteger(value) && value >= -bound && value < bound;
}

export function wrapWord(n, base) {
  const bits = WORD_BITS[base] || 32;
  const m = 2 ** bits;
  let v = ((Math.trunc(n) % m) + m) % m;
  if (v >= m / 2) v -= m;
  return v;
}
export function toWord(n, base) {
  const bits = WORD_BITS[base] || 32;
  const m = 2 ** bits;
  return ((Math.trunc(n) % m) + m) % m;
}

// ---------------------------------------------------------------------------
// Parser
class Parser {
  constructor(tokens, ctx) {
    this.ts = tokens;
    this.i = 0;
    this.ctx = ctx;
    this.depth = 0;
  }
  peek(o = 0) { return this.ts[this.i + o]; }
  next() { return this.ts[this.i++]; }
  at(kind) { const t = this.peek(); return t && t.k === kind; }
  isId(...ids) { const t = this.peek(); return t && ids.includes(t.id); }

  parse() {
    if (!this.ts.length) err('Syntax', 0);
    const v = this.pOr();
    if (this.i < this.ts.length) {
      const t = this.peek();
      if (t.k === K.CONV) {
        this.next();
        if (this.i !== this.ts.length) err('Syntax',this.i);
        return { t: 'conv', conv: t.conv, a: v };
      }
      err('Syntax', this.i);
    }
    return v;
  }

  binaryLevel(nextFn, prio) {
    let left = nextFn.call(this);
    for (;;) {
      const t = this.peek();
      if (!t || t.k !== K.INFIX || t.p !== prio) return left;
      this.next();
      const right = nextFn.call(this);
      left = { t: 'bin', f: t.f, a: left, b: right, at: this.i };
    }
  }

  pOr() { return this.binaryLevel(this.pAnd, 11); }
  pAnd() { return this.binaryLevel(this.pRel, 10); }
  pRel() { return this.binaryLevel(this.pAdd, 9); }
  pAdd() { return this.binaryLevel(this.pMul, 8); }

  // Explicit multiplication/division stay left-associative. Juxtaposed
  // factors bind within each operand before explicit multiplication/division.
  pMul() { return this.binaryLevel(this.pPerm, 7); }

  pImplicit() {
    let left = this.pEst();
    while (this.startsImplicitFactor()) {
      left = { t: 'bin', f: 'mul', a: left, b: this.pEst(), at: this.i };
    }
    return left;
  }

  // The multiplication sign may be dropped before a parenthesis, a
  // parenthetical function, a variable, a constant or a base tag.
  startsImplicitFactor() {
    const t = this.peek();
    if (!t) return false;
    if (t.k === K.OPEN || t.k === K.FN) return true;
    if (t.k === K.CONST) return true;
    if (t.k === K.PRE && t.base) return true;
    return false;
  }

  // Implied factors belong to each operand: 2∠3⁻¹arg(M) means
  // 2∠((1/3) arg(M)), not (2∠(1/3)) arg(M).
  pPerm() { return this.binaryLevel(this.pImplicit, 6); }

  pEst() {
    let v = this.pUnary();
    while (this.at(K.EST)) {
      const t = this.next();
      v = { t: 'est', est: t.est, a: v };
    }
    return v;
  }

  pUnary() {
    const t = this.peek();
    // Measured: SUB can negate a number, function or another negative operand
    // after ADD as well as SUB: 3+-2 = 1, 3+-sqrt(4) = 1, 3+-[NEG]2 = 5.
    // Keep unary priority below squaring.
    // Measured: 3++2 = 5 and 3-+2 = 1.
    if (t && t.id === 'add') {
      this.next();
      return this.pUnary();
    }
    if (t && t.id === 'sub') {
      this.next();
      return { t: 'neg', a: this.pUnary() };
    }
    if (t && t.k === K.PRE) {
      this.next();
      if (t.base) return { t: 'based', base: t.base, a: this.pUnary() };
      return { t: 'neg', a: this.pUnary() };
    }
    return this.pFrac();
  }

  pFrac() {
    const parts = [this.pPower()];
    while (this.at(K.FRAC)) { this.next(); parts.push(this.pSignedFractionPart()); }
    if (parts.length === 1) return parts[0];
    if (parts.length > 3) err('Syntax', this.i);
    return { t: 'frac', parts };
  }

  pSignedFractionPart() {
    // Physical R7: both NEG and SUB are legal immediately after a b/c.
    // Do not call pUnary here: it would swallow the next fraction separator
    // and turn a three-part mixed fraction into a nested division.
    const t = this.peek();
    if (t && (t.id === 'sub' || t.id === 'neg')) {
      this.next();
      return { t: 'neg', a: this.pSignedFractionPart() };
    }
    return this.pPower();
  }

  pPower() {
    let v = this.pAtom();
    for (;;) {
      const t = this.peek();
      if (t && t.id === 'dms') {
        // {degrees}°{minutes}°{seconds}° — each element is its own atom
        this.next();
        const parts = [v];
        while (parts.length < 3 && this.at(K.DIGIT)) {
          parts.push(this.pAtom());
          if (this.isId('dms')) this.next();
          else break;
        }
        v = { t: 'dmsval', parts };
      } else if (t && t.k === K.POST) {
        if (unavailableModeToken(t.id, this.ctx.mode)) err('Syntax', this.i);
        this.next();
        v = { t: 'post', f: t.f, a: v };
      } else if (t && t.k === K.POW) {
        this.next();
        const [arg] = this.parenBody(1).args;
        v = { t: 'bin', f: t.f, a: v, b: arg };
      } else {
        return v;
      }
    }
  }

  // Reads arguments up to the matching ')'.  A closing parenthesis at the very
  // end of the input may be omitted, as on the real machine.
  parenBody(minArgs, maxArgs = minArgs, deferExtra = false) {
    const args = [];
    const frames = this.parenFrames ??= [];
    const frame = {args, maxArgs};
    frames.push(frame);
    try {
    if (this.i >= this.ts.length) err('Syntax', this.i);
    for (;;) {
      args.push(this.pOr());
      const t = this.peek();
      if (t && t.k === K.SEP && t.s === ',') {
        // W5: a full inner Pol returns the next comma to the enclosing Rec.
        // A root function with too many arguments still raises Argument.
        if (args.length === maxArgs && (this.fieldSeparators ||
            frames.slice(0,-1).some(f => f.args.length < f.maxArgs - 1))) break;
        this.next(); continue;
      }
      break;
    }
    const argumentEnd = this.i;
    const t = this.peek();
    if (t && t.k === K.CLOSE) this.next();
    // W10: a final display conversion also ends every omitted right bracket.
    // Leave it for parse(), so it formats the whole expression. A conversion
    // within an unfinished expression is still invalid.
    else if (this.i < this.ts.length && !(t?.k === K.CONV && this.i === this.ts.length - 1) &&
      !(args.length === maxArgs && t?.k === K.SEP &&
      ((t.s === ',' && (this.fieldSeparators || frames.slice(0,-1).some(f => f.args.length < f.maxArgs - 1))) ||
       (t.s === ';' && this.fieldSeparators)))) err('Syntax', this.i);
    if (args.length < minArgs || args.length > maxArgs + Number(deferExtra)) err('Arg', this.i);
    return { args, argumentEnd };
    } finally { frames.pop(); }
  }

  pAtom() {
    const t = this.peek();
    if (!t) err('Syntax', this.i);

    if (t.k === K.DIGIT) return this.number();

    if (t.k === K.OPEN) {
      this.next();
      const [v] = this.parenBody(1).args;
      return v;
    }

    if (t.k === K.FN) {
      if (unavailableModeToken(t.id, this.ctx.mode)) err('Syntax', this.i);
      this.next();
      let body;
      if (t.f === 'log') body = this.parenBody(1, 2);
      else if (t.f === 'integral' || t.f === 'derivative') {
        if (this.ctx.model !== 'fx-3650P II' || this.ctx.mode !== 'COMP') err('Syntax', this.i);
        body = t.f === 'integral' ? this.parenBody(3, 4) : this.parenBody(2, 3);
      }
      else if (t.f === 'Pol' || t.f === 'Rec') body = this.parenBody(2, 2);
      else body = this.parenBody(1, 1, t.f === 'ln');
      return { t: 'call', f: t.f, ...body };
    }

    if (t.k === K.CONST) {
      this.next();
      return { t: 'val', tok: t };
    }

    err('Syntax', this.i);
    return null;
  }

  number() {
    let s = '';
    let expPart = null;
    while (this.at(K.DIGIT)) {
      const t = this.next();
      if (t.id === 'EXP') {
        if (expPart !== null) err('Syntax', this.i);
        expPart = '';
        // EXP accepts the subtraction key too; consecutive negative signs
        // cancel (measured 1 EXP [NEG] [NEG] 2 = 100).
        let negative = false;
        while (this.isId('neg') || this.isId('sub') || this.isId('add')) {
          if (this.next().id !== 'add') negative = !negative;
        }
        expPart = negative ? '-' : '';
        continue;
      }
      if (t.id === '.' && (expPart !== null || s.includes('.'))) err('Syntax', this.i - 1);
      if (expPart !== null) expPart += t.s;
      else s += t.s;
    }
    if (s === '' && expPart === null) err('Syntax', this.i);
    // EXP requires exponent digits, including when a negative sign was entered.
    if (expPart !== null && !/^-?\d{1,2}$/.test(expPart)) err('Syntax', this.i);
    // A bare decimal point is a zero mantissa on the physical calculator.
    return { t: 'num', s: s === '.' ? '0' : (s || '1'), exp: expPart };
  }
}

export function parse(tokens, ctx) {
  const ast = new Parser(tokens, ctx).parse();
  // fx-50FH II physical probes: six nested i values succeed; seven produce
  // Stack ERROR. Related-model five-value limits do not match this device.
  const numericLimit = ctx.mode === 'CMPLX' ? 6 : 10;
  if (numericStackNeed(ast) > numericLimit || commandStackPeak(tokens) > 24) err('Stack');
  return ast;
}

// W6: a DT separator may implicitly finish the preceding parenthesized field.
// Use the expression grammar so commas required by Pol/Rec remain arguments.
// This only locates fields; evaluation (and its side effects) still occurs once.
export function splitExpressionFields(tokens, ctx) {
  const parser = new Parser(tokens, ctx);
  parser.fieldSeparators = true;
  const groups = [], seps = [], offsets = [];
  for (;;) {
    const start = parser.i, first = parser.peek();
    offsets.push(start);
    if (first && !(first.k === K.SEP && [',',';'].includes(first.s))) parser.pOr();
    groups.push(tokens.slice(start, parser.i));
    const next = parser.peek();
    if (!next) return {groups, seps, offsets};
    if (next.k !== K.SEP || ![',',';'].includes(next.s)) err('Syntax', parser.i);
    seps.push(next.s); parser.next();
  }
}

// Values are evaluated left-to-right. While the right operand is evaluated,
// the completed left value remains on the numeric stack. This reproduces the
// five occupied numeric slots in the guide's stack illustration.
function numericStackNeed(node) {
  if (!node) return 0;
  if (node.t === 'num' || node.t === 'val') return 1;
  if (node.t === 'bin') {
    return Math.max(numericStackNeed(node.a), 1 + numericStackNeed(node.b));
  }
  const children = node.args || node.parts || (node.a ? [node.a] : []);
  let peak = 1;
  children.forEach((child, i) => { peak = Math.max(peak, i + numericStackNeed(child)); });
  return peak;
}

// Priority-aware operator scan for the calculator's 24-level command stack.
// Parenthetical function tokens include their opening parenthesis and occupy a
// single command slot, matching the key-operation storage model.
function commandStackPeak(tokens) {
  const stack = [];
  let peak = 0;
  const note = () => { peak = Math.max(peak, stack.length); };
  const pushOp = (p) => {
    while (stack.length && !stack[stack.length - 1].open && stack[stack.length - 1].p <= p) stack.pop();
    stack.push({ p });
    note();
  };
  for (const t of tokens) {
    if (t.k === K.OPEN || t.k === K.FN || t.k === K.POW) {
      stack.push({ open: true });
      note();
    } else if (t.k === K.CLOSE) {
      while (stack.length && !stack[stack.length - 1].open) stack.pop();
      if (stack.length) stack.pop();
    } else if (t.k === K.SEP) {
      while (stack.length && !stack[stack.length - 1].open) stack.pop();
    } else if (t.k === K.INFIX) {
      pushOp(t.p);
    } else if (t.k === K.FRAC) {
      pushOp(3);
    } else if (t.k === K.PRE) {
      stack.push({ p: 4 });
      note();
    } else if (t.k === K.POST || t.k === K.EST || t.k === K.CONV) {
      peak = Math.max(peak, stack.length + 1);
    }
  }
  return peak;
}

// ---------------------------------------------------------------------------
// Evaluator
//
// ctx supplies:
//   mode 'COMP'|'CMPLX'|'BASE'|'SD'|'REG'|'PRGM'
//   angle 'Deg'|'Rad'|'Gra'
//   base  (BASE mode only)
//   vars  {A,B,C,D,X,Y,M}
//   ans   value
//   sci(key), stat(name), est(kind, value)
//   fvars {a,b,c,r,t,v,ρ,θ}
//   fixDigits / sciDigits / dispMode  (for Rnd)

const FACT_MAX = 69;

export function evaluate(node, ctx) {
  return checkedEvaluate(node, ctx, true);
}

export function checkedScalar(value) {
  if (!Number.isFinite(value) || Math.abs(value) >= 1e100) err('Math');
  return Math.abs(value) < 1e-99 ? 0 : value;
}

function checkedEvaluate(node, ctx, final) {
  const z = evaluateNode(node, ctx);
  if (!z) err('Math');
  const re = checkedScalar(z.re), im = checkedScalar(z.im);
  if (final && ctx.mode === 'BASE' && (!isReal(z) || !fitsWord(z.re, ctx.base))) err('Math');
  // Measured: (1E-99 / 10) * 10 and (1E-99 / 10) * 1E99 both
  // return zero. Flush underflow at each evaluated step, before its parent
  // operation can amplify it. Copy rather than mutate a referenced value.
  const result={ ...z, re, im };
  if (!final && re === z.re && im === z.im && axisMagnitudes.has(z)) {
    axisMagnitudes.set(result, axisMagnitudes.get(z));
  }
  if (!final && re === z.re && im === z.im && sumOperands.has(z)) {
    sumOperands.set(result, sumOperands.get(z));
  }
  const guard=quotientGuards.get(z);
  if(guard&&re===z.re&&im===z.im)quotientGuards.set(result,guard);
  if (re === z.re && im === z.im) copyNativeFraction(z, result);
  return result;
}

function coordinateResult(x, y, ctx) {
  // Validate both outputs before committing either memory. Apply the same
  // range/underflow policy as the returned value, preserving working digits.
  // Otherwise Pol overflow leaves an invalid X after Math ERROR, and tiny
  // Rec components can disagree with the zero returned in Ans.
  const checkedX = checkedScalar(x), checkedY = checkedScalar(y);
  ctx.setVar('X', checkedX); ctx.setVar('Y', checkedY);
  return C(checkedX);
}

function evaluateNode(node, ctx) {
  const E = (n) => checkedEvaluate(n, ctx, false);
  const real = (n) => {
    const z = E(n);
    if (!isReal(z)) err('Math');
    return z.re;
  };

  switch (node.t) {
    case 'num': {
      if (ctx.mode === 'BASE') return C(parseBaseDigits(node.s, ctx.base));
      let x = Number(node.s === '' ? '0' : node.s);
      if (node.exp !== null && node.exp !== undefined && node.exp !== '') {
        x = Number(node.s + 'e' + node.exp);
      } else if (node.exp === '') {
        x = Number(node.s);
      }
      if (!isFinite(x)) err('Math');
      return C(x);
    }

    case 'based':
      return C(parseBaseDigits(collectDigits(node.a), node.base));

    case 'val': return valueOf(node.tok, ctx);

    case 'neg': {
      const z = E(node.a), result = C(-z.re, -z.im);
      const guard=quotientGuards.get(z);
      if(guard)quotientGuards.set(result,{...guard,re:qneg(guard.re),im:qneg(guard.im)});
      const fraction = nativeFractions.get(z);
      if (fraction) nativeFractions.set(result, qneg(fraction));
      if (z.complexFraction) result.complexFraction = { ...z.complexFraction };
      return result;
    }

    case 'frac': {
      const values = node.parts.length === 2 ? node.parts.map(E) : null;
      // Physical CMPLX probe: (3+6i) [a b/c] 3 = 1+2i. A two-part
      // fraction with complex operands follows ordinary complex division.
      // Three-part mixed fractions still require real elements; their
      // complex sign convention has not been physically established.
      if (values && values.some((z) => !isReal(z))) {
        const [a, b] = values;
        if (b.re === 0 && b.im === 0) err('Math');
        return complexOperationResult(cdiv(a, b), [a, b]);
      }
      const p = values ? values.map((z) => z.re) : node.parts.map(real);
      if (p.some((x) => !Number.isInteger(x))) {
        // A non-integer fraction element uses decimal division. Preserve
        // its working digits except when the exact decimal ratio is integral.
        if (values) {
          const quotient = p[0] / p[1];
          const exact = Number.isFinite(quotient) && !Number.isInteger(quotient)
            ? qdiv(scalarRational(p[0]), scalarRational(p[1])) : null;
          const result = C(exact?.d === 1n ? Number(exact.n) : quotient);
          const guarded = guardQuotient(result, values[0], values[1], 'div');
          return ctx.mode === 'COMP' ? nativeFractionOperation(guarded, values[0], values[1], 'div', true) : guarded;
        }
        const part = guardQuotient(C(p[1] / p[2]), C(p[1]), C(p[2]), 'div');
        return guardQuotient(C(p[0] + p[1] / p[2]), C(p[0]), part, 'add');
      }
      if (p.length === 2) {
        if (p[1] === 0) err('Math');
        const result = guardQuotient(C(r15(p[0] / p[1])),values[0],values[1],'div');
        return ctx.mode === 'COMP' ? nativeFractionOperation(result, values[0], values[1], 'div', true) : result;
      }
      if (p[2] === 0) err('Math');
      const sign = p[0] < 0 ? -1 : 1;
      const part=guardQuotient(C(sign*p[1]/p[2]),C(sign*p[1]),C(p[2]),'div');
      const result = guardQuotient(C(r15(sign * (Math.abs(p[0]) + p[1] / p[2]))),C(p[0]),part,'add');
      return ctx.mode === 'COMP' && p.every(Number.isSafeInteger)
        ? nativeFractionValue(result, rational(BigInt(p[0]) * BigInt(p[2]) + BigInt(sign * p[1]), BigInt(p[2]))) : result;
    }

    case 'dmsval': {
      const p = node.parts.map((x) => real(x));
      const d = p[0], m = p[1] || 0, s = p[2] || 0;
      if (m < 0 || s < 0) err('Math');
      return C(r15(dmsToDecimal(d, m, s)));
    }

    case 'post': return postfix(node.f, node, ctx, E, real);

    case 'bin': return binary(node.f, node, ctx, E, real);

    case 'call': return callFn(node, ctx, E, real);

    case 'est': {
      const x = real(node.a);
      return C(ctx.est(node.est, x));
    }

    case 'conv': {
      const z = E(node.a);
      z.forceFormat = node.conv;
      return z;
    }
  }
  err('Syntax');
  return null;
}

function collectDigits(node) {
  if (node.t === 'num') return node.s;
  err('Syntax');
  return '';
}

export function parseBaseDigits(s, base) {
  if (!s.length) err('Syntax');
  const digits = '0123456789ABCDEF'.slice(0, base);
  let v = 0;
  for (const ch of s) {
    const d = digits.indexOf(ch.toUpperCase());
    if (d < 0) err('Syntax');
    v = v * base + d;
  }
  if (base === 10) {
    if (v > 2 ** 31 - 1) err('Math');
    return v;
  }
  if (v >= 2 ** WORD_BITS[base]) err('Math');
  return wrapWord(v, base);
}

function valueOf(t, ctx) {
  if (t.id === 'pi') return C(CALCULATOR_PI);
  if (t.id === 'napier') return C(2.71828182845904);
  if (t.id === 'Ans') {
    const z = ctx.ans ? storedNumericOperand(ctx.ans, ctx.mode) : C(0);
    const guard = ctx.ans && quotientGuards.get(ctx.ans);
    if (guard) quotientGuards.set(z, guard);
    if (ctx.ans?.complexFraction) z.complexFraction = { ...ctx.ans.complexFraction };
    return z;
  }
  if (t.id === 'Ran') return C(Math.floor(Math.random() * 1000) / 1000);
  if (t.id === 'imag') {
    if (ctx.mode !== 'CMPLX') err('Syntax');
    return C(0, 1);
  }
  if (t.v) {
    if (ctx.mode === 'COMP') return variableValue(ctx.vars, t.v, ctx.mode);
    return storedNumericOperand(ctx.vars[t.v] || 0, ctx.mode);
  }
  if (ctx.model === 'fx-3650P II' && (t.sci || t.fv)) err('Syntax');
  if (t.sci) return C(ctx.sci(t.sci));
  if (t.fv) return C(ctx.fvars ? (ctx.fvars[t.fv] || 0) : 0);
  // W19: reading a statistic crosses the same working-value boundary as
  // storing it. Preserve raw statistical accumulators internally; do not
  // let an extra binary guard digit defeat exact comparison or convergence.
  if (t.stat) return C(numeric.roundSignificant(ctx.stat(t.stat)));
  err('Syntax');
  return null;
}

function axisAwareCube(z) {
  if (z.im === 0) return C(numeric.axisCube(z.re));
  if (z.re === 0) return C(0, -numeric.axisCube(z.im));
  // The square inside a native cube is intermediate. Keep its digits until
  // the final multiplication instead of treating it as a standalone result.
  return cmul(cmul(z, z, decimalAdd), z);
}
function complexCubeResult(z) {
  const result = rz(axisAwareCube(z));
  if (z.complexFraction) {
    result.complexFraction = complexProductResult(complexProductResult(z, z), z).complexFraction;
  }
  return result;
}

function postfix(f, node, ctx, E, real) {
  if (f === 'sqr') { const z = E(node.a); return complexProductResult(z, z); }
  if (f === 'cube') return complexCubeResult(E(node.a));
  if (f === 'recip') {
    const z = E(node.a);
    if (z.re === 0 && z.im === 0) err('Math');
    return complexOperationResult(cdiv(C(1), z), [z]);
  }
  if (f === 'fact') {
    const x = real(node.a);
    if (!Number.isInteger(x) || x < 0 || x > FACT_MAX) err('Math');
    let r = 1;
    for (let i = 2; i <= x; i++) r *= i;
    return C(r15(r));
  }
  if (f === 'pct') return C(r15(real(node.a) / 100));
  if (f === 'toDeg') return C(r15(convertAngle(real(node.a), 'Deg', ctx.angle)));
  if (f === 'toRad') return C(r15(convertAngle(real(node.a), 'Rad', ctx.angle)));
  if (f === 'toGra') return C(r15(convertAngle(real(node.a), 'Gra', ctx.angle)));
  if (f === 'dms') return E(node.a);
  err('Syntax');
  return null;
}

// Presentation hint only: measured complex division/reciprocal results use
// fractions even when the imaginary component cancels. Literal a+bi entry
// does not. Extension to other complex powers is an inferred display model.
// Measured Ans and non-real variable storage retain this presentation hint.
function complexOperationResult(value, operands, introduceFraction = true) {
  const z = rz(value);
  const introduce = introduceFraction && operands.some((operand) => !isReal(operand));
  z.complexFraction = Object.fromEntries(['re', 'im'].map((part) =>
    [part, introduce || operands.some((operand) => operand.complexFraction?.[part])]));
  return z;
}

function complexSumResult(value, a, b, sign) {
  const z = rz(value);
  if (z.im !== 0) sumOperands.set(z, {left:a, right:b, sign});
  // Measured: adding real 0.1 changes only the real component to decimal;
  // adding integer 0 preserves both fractions. Other sums/differences use
  // this inferred per-component rule until further physical calibration.
  z.complexFraction = Object.fromEntries(['re', 'im'].map((part) => [part,
    Boolean(a.complexFraction?.[part] || b.complexFraction?.[part]) &&
    [a, b].every((operand) => operand.complexFraction?.[part] || Number.isInteger(operand[part]))
  ]));
  return z;
}

function complexProductResult(a, b) {
  const z = rz(cmul(a, b));
  // Follow ac-bd and ad+bc so presentation moves with the contributing
  // components. Multiplication by i is physically measured; the general
  // mixed-product propagation remains an inferred presentation model.
  const term = (p, q) => ({
    value: numeric.mul(a[p], b[q]),
    fraction: a[p] !== 0 && b[q] !== 0 &&
      Boolean(a.complexFraction?.[p] || b.complexFraction?.[q]) &&
      (a.complexFraction?.[p] || Number.isInteger(a[p])) &&
      (b.complexFraction?.[q] || Number.isInteger(b[q]))
  });
  const combine = (terms) => terms.some((t) => t.fraction) &&
    terms.every((t) => t.fraction || Number.isInteger(t.value));
  z.complexFraction = {
    re: combine([term('re', 're'), term('im', 'im')]),
    im: combine([term('re', 'im'), term('im', 're')])
  };
  return z;
}

// A negative radicand permits a reduced index with an odd numerator.
// For a power the denominator must be odd instead. Keep exact division
// provenance where possible. A nearby decimal or a tiny nonzero exponent
// must not be rounded to a convenient fraction by the LCD formatter.
function exponentRatio(z) {
  const q = nativeFractions.get(z) ?? quotientGuards.get(z)?.re;
  if (q && (numeric.div(Number(q.n), Number(q.d)) === z.re ||
            r15(Number(q.n) / Number(q.d)) === z.re)) return q;
  return shortStoredRational(z.re) ?? scalarRational(z.re);
}
function binary(f, node, ctx, E, real) {
  if (f === 'add' || f === 'sub' || f === 'mul' || f === 'div') {
    const a = E(node.a), b = E(node.b);
    if (ctx.mode === 'BASE') {
      const x = a.re, y = b.re;
      let v;
      if (f === 'add') v = x + y;
      else if (f === 'sub') v = x - y;
      else if (f === 'mul') v = x * y;
      else { if (y === 0) err('Math', node.at); v = Math.trunc(x / y); }
      const bits = WORD_BITS[ctx.base] || 32;
      const min = -(2 ** (bits - 1));
      const max = 2 ** (bits - 1) - 1;
      if (v < min || v > max) err('Math');
      return C(Math.trunc(v));
    }
    if (ctx.sampleStep !== undefined && ctx.samplePolynomials?.has(node)) {
      const value = sampledPolynomial(node,ctx.samplePolynomials.get(node),ctx);
      if (value !== undefined) return C(value);
    }
    // Inside numerical sampling retain the actual step in a direct X-c,
    // c-X or X+c. Reconstructing it by cancelling two large values can
    // collapse the entire integration interval. Ordinary COMP is unchanged.
    if (ctx.sampleStep !== undefined && (f === 'add' || f === 'sub') &&
        isReal(a) && isReal(b)) {
      const degree = n => n.tok?.v === 'X' ? 1 :
        n.f === 'sqr' && n.a?.tok?.v === 'X' ? 2 : 0;
      const left = degree(node.a), right = degree(node.b);
      const other = left ? node.b : node.a;
      if (Boolean(left) !== Boolean(right) && (other.t === 'num' || other.t === 'val')) {
        const sign = !left && f === 'sub' ? -1 : 1;
        const shift = left ? (f === 'sub' ? -b.re : b.re) : a.re;
        const origin = ctx.sampleOrigin, step = ctx.sampleStep;
        const square = (left || right) === 2;
        const base = decimalAdd(sign * (square ? numeric.mul(origin, origin) : origin), shift);
        return C(decimalAdd(base, sign * (square ? step*(2*origin + step) : step)));
      }
    }
    if (f === 'div' && b.re === 0 && b.im === 0) err('Math', node.at);
    const z = f === 'add' ? complexSumResult(cadd(a, b, ctx.mode), a, b, 1)
      : f === 'sub' ? complexSumResult(csub(a, b, ctx.mode), a, b, -1)
      : f === 'mul' ? complexProductResult(a, b) : complexOperationResult(cdiv(a, b), [a, b]);
    return ctx.mode === 'COMP' ? nativeFractionOperation(z, a, b, f) : z;
  }
  if (f === 'pow') {
    const a = E(node.a), b = E(node.b);
    if (a.re === 0 && a.im === 0 && b.re === 0 && b.im === 0) err('Math');
    if (!isReal(b)) err('Math');
    if (isReal(a)) {
      if (a.re < 0 && !Number.isInteger(b.re)) {
        // A reduced odd denominator admits a real result. The numerator's
        // parity determines its sign; 2/5 must give a positive result.
        const fraction = exponentRatio(b);
        if (!fraction || fraction.d % 2n === 0n) err('Math');
        const sign = fraction.n % 2n === 0n ? 1 : -1;
        const value = sign * numeric.pow(-a.re, b.re);
        if (!Number.isFinite(value)) err('Math');
        return C(r15(value));
      }
      const v = numeric.pow(a.re, b.re);
      if (!isFinite(v)) err('Math');
      return C(r15(v));
    }
    // Physical generic-power probes accept 2, 3 and -1, but reject 0, 1,
    // 4 and -2. A domain limited to the three supported operations is the
    // current INFERRED model; other exponents still need physical measurements.
    // Algebraic operations avoid log/exp introducing a false real/imaginary
    // component for a purely imaginary base. Do not clamp small components.
    // Physical decimal ^(2) displays the same decimal components as native ²;
    // it does not introduce a fraction hint, but retains one from its operands.
    if (b.re === 2) return complexProductResult(a, a);
    if (b.re === 3) return complexCubeResult(a);
    if (b.re === -1) return complexOperationResult(cdiv(C(1), a), [a]);
    err('Math');
  }
  if (f === 'xroot') {
    const index = E(node.a);
    if (!isReal(index)) err('Math');
    const m = index.re, n = E(node.b);
    if (m === 0 || !isReal(n) || (n.re === 0 && m < 0)) err('Math');
    if (n.re < 0) {
      const q = exponentRatio(index);
      if (!q || q.n % 2n === 0n) err('Math');
      const sign = q.d % 2n === 0n ? 1 : -1;
      return C(r15(sign * numeric.pow(-n.re, Number(q.d) / Number(q.n))));
    }
    return C(r15(numeric.pow(n.re, 1 / m)));
  }
  if (f === 'nPr' || f === 'nCr') {
    const n = real(node.a), r = real(node.b);
    if (!Number.isInteger(n) || !Number.isInteger(r) || n < 0 || n >= 1e10 || r < 0 || r > n) err('Math');
    const limit = 10n ** 100n;
    if (f === 'nCr') {
      const k = Math.min(r, n - r);
      // The shorter falling factorial must itself fit, even when nCr fits.
      // With k <= n/2 each factor is >= k+1, so overflow also bounds the loop.
      let numerator = 1n, denominator = 1n;
      for (let i = 1; i <= k; i++) {
        numerator *= BigInt(n - i + 1);
        if (numerator >= limit) err('Math');
        denominator *= BigInt(i);
      }
      return C(r15(Number(numerator / denominator)));
    }
    let value = 1n;
    for (let i = 0; i < r; i++) {
      value *= BigInt(n - i);
      // All factors are positive integers. Once the product leaves the
      // calculator's range it cannot recover, so huge r cannot block the UI.
      if (value >= limit) err('Math');
    }
    return C(r15(Number(value)));
  }
  if (f === 'angle') {
    if (ctx.mode !== 'CMPLX') err('Syntax');
    const r = real(node.a), angle = real(node.b);
    if (r < 0) err('Math');
    return rectangularParts(r, angle, ctx, node.b);
  }
  if (f === 'eq' || f === 'ne') {
    const a = E(node.a), b = E(node.b);
    let equal = a.re === b.re && a.im === b.im;
    if (!equal && ctx.mode === 'COMP' && isReal(a) && isReal(b)) {
      // ON5: cancellation can leave different working digits for the same
      // short rational. Require matching exact origins on both operands.
      const left = quotientGuards.get(a)?.re, right = quotientGuards.get(b)?.re;
      equal = Boolean(boundedStoredOrigin(left) && right && left.n === right.n && left.d === right.d);
    }
    return C((f === 'eq' ? equal : !equal) ? 1 : 0);
  }
  if (['gt', 'lt', 'ge', 'le'].includes(f)) {
    const a = real(node.a), b = real(node.b);
    const ok = { eq: a === b, ne: a !== b, gt: a > b, lt: a < b, ge: a >= b, le: a <= b }[f];
    return C(ok ? 1 : 0);
  }
  if (['and', 'or', 'xor', 'xnor'].includes(f)) {
    const base = ctx.mode === 'BASE' ? ctx.base : 10;
    const a = toWord(real(node.a), base), b = toWord(real(node.b), base);
    const bits = WORD_BITS[base] || 32;
    let v = 0;
    for (let i = 0; i < bits; i++) {
      const x = Math.floor(a / 2 ** i) % 2, y = Math.floor(b / 2 ** i) % 2;
      let r;
      if (f === 'and') r = x & y;
      else if (f === 'or') r = x | y;
      else if (f === 'xor') r = x ^ y;
      else r = 1 - (x ^ y);
      v += r * 2 ** i;
    }
    return C(wrapWord(v, base));
  }
  err('Syntax');
  return null;
}

const completedTranscendentals = new Set([
  'sin', 'cos', 'tan', 'asin', 'acos', 'atan',
  'sinh', 'cosh', 'tanh', 'asinh', 'acosh', 'atanh',
  'log', 'ln', 'exp10', 'expe'
]);

function callFn(node, ctx, E, real) {
  const value = rawCallFn(node, ctx, E, real);
  // W9: sin/cos/ln evaluated at the same stored argument compare equal
  // before and after assignment. Finish the function value at the memory
  // precision boundary, without changing equality or arithmetic guard digits.
  // Other transcendental functions share this local completion policy; the
  // three measured functions do not establish a complete firmware model.
  return completedTranscendentals.has(node.f)
    ? C(numeric.roundSignificant(value.re), numeric.roundSignificant(value.im))
    : value;
}

// fx-3650P II, manual E-21/22. The numerical methods and default
// tolerances are documented. Subdivision and convergence limits are local.
const GK_NODES = [0.9914553711208126,0.9491079123427585,0.8648644233597691,
  0.7415311855993945,0.5860872354676911,0.4058451513773972,0.2077849550078985];
const GK_WEIGHTS = [0.02293532201052922,0.06309209262997855,0.1047900103222502,
  0.1406532597155259,0.1690047266392679,0.1903505780647854,0.2044329400752989,0.2094821410847278];
const G_WEIGHTS = [0.1294849661688697,0.2797053914892766,0.3818300505051189,0.4179591836734694];
// The two quadrature rules share interior nodes. Both can miss a rapidly
// decaying boundary layer on a long interval. Check a point just inside
// each endpoint, never the endpoint itself (ln and inverse sqrt may diverge).
function unresolvedEdge(fn, a, b, center, spread, tolerance) {
  const width = b - a;
  const probe = a + Math.sign(width) * 1e-10 * Math.min(Math.abs(width), Math.max(1, Math.abs(a)));
  if (probe === a || probe === b) return false;
  let magnitude;
  try { magnitude = Math.abs(fn(probe) - center); }
  catch (error) {
    if (error instanceof CalcError && error.kind === 'Math') return false;
    throw error;
  }
  return magnitude > 8 * spread && magnitude * Math.abs(width) > 200 * tolerance;
}

function integralPanel(fn, a, b, tolerance) {
  const mid = (a + b) / 2, half = (b - a) / 2, center = fn(mid);
  let hi = center * GK_WEIGHTS[7], lo = center * G_WEIGHTS[3], spread = 0;
  for (let j = 0; j < 7; j++) {
    const offset = half * GK_NODES[j], left = fn(mid - offset), right = fn(mid + offset);
    const sum = left + right;
    spread = Math.max(spread, Math.abs(left-center), Math.abs(right-center));
    hi += sum * GK_WEIGHTS[j];
    if (j % 2) lo += sum * G_WEIGHTS[j >> 1];
  }
  const error = Math.abs((hi - lo) * half), value = hi * half;
  const split = error <= tolerance && (unresolvedEdge(fn, a, b, center, spread, tolerance) ||
    unresolvedEdge(fn, b, a, center, spread, tolerance));
  return {a, b, mid, value, error, split};
}

function integrate(fn, a, b, tolerance) {
  if (a === b) return 0;
  const panels = [integralPanel(fn, a, b, tolerance)];
  // Split the worst panel first. Halving tolerance at every level can
  // otherwise prevent convergence for integrable endpoint singularities.
  for (;;) {
    // Recompute the sum so replacing a very large panel cannot erase small
    // contributions or leave a stale error estimate after cancellation.
    let value = 0, error = 0, index = 0;
    for (let i = 0; i < panels.length; i++) {
      const p = panels[i];
      value += p.value;
      error += p.error;
      if (p.split || (!panels[index].split && p.error > panels[index].error)) index = i;
    }
    const old = panels[index];
    if (!old.split && error <= tolerance + 5e-15 * Math.abs(value)) return value;
    if (old.mid === old.a || old.mid === old.b) err('Time Out');
    // Phase-reduced functions do not consume the evaluator's sample
    // counter. Give those panels the same resource bound as raw inputs.
    if (panels.length >= 540) err('Time Out');
    const left = integralPanel(fn, old.a, old.mid, tolerance);
    const right = integralPanel(fn, old.mid, old.b, tolerance);
    panels[index] = left;
    panels.push(right);
  }
}

// Evaluate differences relative to the centre, not two nearly equal totals.
// These are finite increments at h, including the higher-order terms. The
// sampled tree is still checked for domain and overflow on every probe.
function centeredSamples(body,ctx,a,sample) {
  let limit = Infinity;
  const at = n => sample(a,n,0);
  function cap(step) {
    if (step > 0 && Number.isFinite(step)) limit = Math.min(limit,step);
  }
  // Avoid probing only the flat tails of a narrow exponential or reciprocal.
  function width(n,scale) {
    const p = sampleQuadratic(n,ctx);
    if (!p) {
      // Estimate width from the linear and leading terms of a scaled
      // power. Adding a constant does not change either coefficient.
      if (n.f === 'add' || n.f === 'sub') {
        if (sampleLine(n.b,ctx)?.[0] === 0) width(n.a,scale);
        else if (sampleLine(n.a,ctx)?.[0] === 0) width(n.b,scale);
        return;
      }
      const term = scaledPower(n,ctx);
      if (!term?.degree || !term.scale) return;
      const {degree,k,b} = term, x = Math.abs(decimalAdd(k*a,b));
      const size = scale/Math.abs(term.scale);
      cap(size**(1/degree)/Math.abs(k)/16);
      if (x) cap(size/(degree*x**(degree-1)*Math.abs(k))/8);
      return;
    }
    cap(scale / Math.abs(decimalAdd(p[1],2*p[2]*a)) / 8);
    cap(Math.sqrt(scale / Math.abs(p[2])) / 16);
  }
  function build(n) {
    if (!n) return;
    const f = n.f;
    const line = sampleLine(n,ctx);
    if (line && Number.isFinite(line[0])) return h=>line[0]*h;
    // Translate the whole difference before multiplying by h. Large
    // linear terms can otherwise swallow both sides of a small quadratic.
    if (f === 'add' || f === 'sub') {
      const p=sampleQuadratic(n,ctx);
      if (p && p.every(Number.isFinite)) {
        const slope=decimalAdd(p[1],2*p[2]*a);
        return h=>h*(slope+p[2]*h);
      }
    }
    if (n.t === 'neg') {
      const d = build(n.a);
      if (d) return h=>-d(h);
    }
    if (['sin','cos','tan'].includes(f)) {
      const slope = sampleLine(n.args[0],ctx)?.[0];
      if (!slope) return;
      const k = toRad(slope,ctx.angle);
      cap(0.125/Math.abs(k));
      if (f === 'tan') {
        let t = at(n);
        // Resolve a decimal radian's small distance to an odd quarter
        // turn before taking its cotangent. Keep explicit pi expressions
        // on the calculator's own axis rules.
        const usesPi = v => v && (v.tok?.id === 'pi' || usesPi(v.a) || usesPi(v.b));
        if (ctx.angle === 'Rad' && Math.abs(t)>1e4 && !usesPi(n.args[0])) {
          const x=at(n.args[0]), q=Math.round(x/(Math.PI/2));
          const halfPi=rational(157079632679489661923132169163975n,10n**32n);
          const diff=qsub(qmul(scalarRational(q),halfPi),scalarRational(x));
          if (q%2 && diff?.n) t=1/Math.tan(Number(diff.n)/Number(diff.d));
        }
        cap(.125/(Math.abs(k)*Math.abs(t)));
        return h=>{
          const u = Math.tan(k*h);
          return u*(1+t*t)/(1-t*u);
        };
      }
      const [,c,s] = waveTerm(n,ctx,a,sample);
      return h=>s*Math.sin(k*h)-2*c*Math.sin(k*h/2)**2;
    }
    if (n.t === 'bin' && ['add','sub','mul','div'].includes(f)) {
      const left = build(n.a), right = build(n.b);
      if (!left || !right) return;
      if (f === 'add') return h=>decimalAdd(left(h),right(h));
      if (f === 'sub') return h=>decimalAdd(left(h),-right(h));
      const u = at(n.a), v = at(n.b);
      if (f === 'mul') return h=>{
        const du=left(h), dv=right(h);
        return decimalAdd(u*dv,v*du)+du*dv;
      };
      width(n.b,Math.abs(v));
      return h=>{
        const dv=right(h);
        return (left(h)-(u/v)*dv)/(v+dv);
      };
    }
    const square = f === 'sqr' || (f === 'pow' && n.b.t === 'num' && !n.b.exp && Number(n.b.s) === 2);
    const degree = sampleDegree(n);
    if (square || degree || f === 'recip') {
      const d=build(n.a);
      if (!d) return;
      const x=at(n.a);
      if (f === 'recip') {
        width(n.a,Math.abs(x));
        return h=>{const u=d(h);return -u/x/(x+u);};
      }
      if (square) return h=>{const u=d(h);return u*(2*x+u);};
      return h=>powerIncrement(x,d(h),degree);
    }
    if (n.args?.length !== 1) return;
    const arg=n.args[0], d=build(arg);
    if (!d) return;
    const x=at(arg);
    if (f === 'ln' || f === 'log') return h=>Math.log1p(d(h)/x)/(f === 'ln' ? 1 : Math.LN10);
    if (f === 'expe' || f === 'exp10') {
      width(arg,1);
      const value=at(n);
      return h=>value*Math.expm1(d(h)*(f === 'expe' ? 1 : Math.LN10));
    }
    if (f === 'sqrt' && x>0) return h=>{const u=d(h);return u/(Math.sqrt(x+u)+Math.sqrt(x));};
    if (f === 'cbrt' && x) return h=>{
      const u=d(h), p=Math.cbrt(x+u), q=Math.cbrt(x);
      return u/(p*p+p*q+q*q);
    };
    if (f === 'Abs' && x) return h=>{
      const u=d(h);
      return (x+u)*Math.sign(x)>=0 ? Math.sign(x)*u : -Math.sign(x)*(2*x+u);
    };
    // Preserve the small distance to +/-1 instead of rounding x+h first.
    if (['asin','acos','atanh','acosh'].includes(f)) {
      const sign=Math.sign(x), gap=decimalAdd(1,-Math.abs(x));
      width(arg,Math.abs(gap));
      if (f === 'atanh') return h=>{
        const u=d(h);
        return .5*(Math.log1p(u/decimalAdd(1,x))-Math.log1p(-u/decimalAdd(1,-x)));
      };
      if (f === 'acosh' && x>1) return h=>2*(
        Math.asinh(Math.sqrt((d(h)-gap)/2))-Math.asinh(Math.sqrt(-gap/2)));
      if ((f === 'asin' || f === 'acos') && Math.abs(x)>.5 && gap>0) {
        const factor = (f === 'asin' ? -2 : 2)*sign/ANG[ctx.angle];
        return h=>factor*(Math.asin(Math.sqrt((gap-sign*d(h))/2))-Math.asin(Math.sqrt(gap/2)));
      }
    }
  }
  const delta=build(body);
  return {delta,limit};
}

function differentiate(fn, a, tolerance, periodic, autoTolerance, points, limit) {
  const center = fn(a, 0);
  let previous, previousGap, fallback, j = 0, h = Math.max(1, Math.abs(a)) / 100;
  // A step proportional to a large angle can span many cycles and
  // converge to a false slope. Use a binary-exact cap for periodic bodies.
  h = Math.min(h,limit,periodic ? 1/16 : Infinity);
  // Do not take a difference across a nearby zero of a denominator/log.
  // A fixed number of halvings alone can spend its budget crossing it.
  for (const point of points) {
    const distance = Math.abs(decimalAdd(a,-point));
    if (distance > 0 && distance/8 >= Number.EPSILON*Math.abs(a))
      h = Math.min(h,distance/8);
  }
  // Near zero a valid derivative may have a much narrower domain than
  // the initial step. Only retry failures of probes, never failures at a.
  for (let attempt = 0; attempt < 64 && j < 22; attempt++, h /= 2) {
    const right = decimalAdd(a, h), left = decimalAdd(a, -h);
    if (right === a || left === a) break;
    let plus, minus;
    try {
      plus = fn(right, h);
      minus = fn(left, -h);
    } catch (error) {
      if (!(error instanceof CalcError && error.kind === 'Math')) throw error;
      if (a && h >= Math.abs(a)) h = Math.abs(a) / 4;
      j = 0;
      continue;
    }
    if (!j && a && h >= Math.abs(a) && Math.abs(center) > 4 * Math.max(Math.abs(plus), Math.abs(minus))) {
      h = Math.abs(a) / 4;
      continue;
    }
    const row = [decimalAdd(plus, -minus) / (2 * h)];
    for (let k = 1; k <= Math.min(j, 4); k++)
      row[k] = row[k-1] + (row[k-1] - previous[k-1]) / (4 ** k - 1);
    const value = row.at(-1), scale = Math.max(1, Math.abs(value));
    // A symmetric cusp or jump can have a spuriously stable central difference.
    const gap = ((plus - center) + (minus - center)) / h;
    // With large curvature the even part may dwarf the slope. Require
    // quadratic scaling of that part, still rejecting a linear cusp.
    if (j >= 2 && Math.abs(2 * gap - previousGap) <= Math.sqrt(tolerance) * Math.max(scale,Math.abs(gap))) {
      const change = Math.abs(value - previous.at(-1)) / scale;
      if (change <= tolerance || (autoTolerance && j >= 4 && change < (fallback?.change ?? 1e-7))) {
        // Halving an integral number of cycles can repeatedly hit zeros.
        // Verify with a non-dyadic step before accepting the estimate.
        if (periodic) {
          const step = h * Math.SQRT1_2;
          const x1 = decimalAdd(a, -step), x2 = decimalAdd(a, step);
          if (x1 === x2) break;
          const alternate = decimalAdd(fn(x2, step), -fn(x1, -step)) / (2 * step);
          if (Math.abs(alternate - value) > 2 * Math.abs(row[0] - value) + Math.sqrt(tolerance) * scale) {
            j = 0;
            h = step;
            continue;
          }
        }
        if (change <= tolerance) return value;
        fallback = {value, change};
      }
    }
    previousGap = gap;
    previous = row;
    j++;
  }
  // E-22 permits automatic relaxation only when the user omitted tol.
  if (fallback) return fallback.value;
  err(j ? 'Time Out' : 'Math');
}

// Inspect only pure affine arithmetic, without running a calculation twice.
// A zero of a linear factor is a useful probe, never an assumed result.
function sampleLine(node, ctx) {
  if (!node) return;
  if (node.t === 'num') return [0, Number(node.s + (node.exp ? 'e'+node.exp : ''))];
  if (node.t === 'val') {
    if (node.tok.v === 'X') return [1,0];
    if (node.tok.id === 'pi') return [0,CALCULATOR_PI];
    if (node.tok.v) {
      const z = asComplex(ctx.vars[node.tok.v] ?? 0);
      if (isReal(z)) return [0,z.re];
    }
    return;
  }
  if (node.t !== 'bin' && node.t !== 'neg') return;
  const left = sampleLine(node.a,ctx);
  if (!left) return;
  const [a,b] = left;
  if (node.t === 'neg') return [-a,-b];
  const right = sampleLine(node.b,ctx);
  if (!right) return;
  const [c,d] = right;
  if (node.f === 'add') return [decimalAdd(a,c),decimalAdd(b,d)];
  if (node.f === 'sub') return [decimalAdd(a,-c),decimalAdd(b,-d)];
  if (node.f === 'mul' && (!a || !c)) return [a*d+b*c,b*d];
  if (node.f === 'div' && !c && d) return [a/d,b/d];
}

// Only use low-degree polynomial structure to choose numerical probes.
// Coefficients are in ascending order. Unsupported expressions fall back
// to the ordinary sampler, never to a fitted replacement for the integrand.
function sampleQuadratic(node,ctx) {
  if (!node) return;
  const line = sampleLine(node,ctx);
  if (line) return [line[1],line[0],0];
  const square = node.f === 'sqr' || (node.f === 'pow' && node.b.t === 'num' &&
    !node.b.exp && Number(node.b.s) === 2);
  if (square) {
    const linear = sampleLine(node.a,ctx);
    if (linear) {
      const [a,b] = linear;
      return [b*b,2*a*b,a*a];
    }
    return;
  }
  if (node.t !== 'bin' && node.t !== 'neg') return;
  const left = sampleQuadratic(node.a,ctx);
  if (!left) return;
  if (node.t === 'neg') return left.map(x=>-x);
  const right = sampleQuadratic(node.b,ctx);
  if (!right) return;
  const [a,b,c] = left, [d,e,f] = right;
  if (node.f === 'add' || node.f === 'sub')
    return left.map((x,i)=>decimalAdd(x,node.f === 'add' ? right[i] : -right[i]));
  if (node.f === 'div' && !e && !f && d) return left.map(x=>x/d);
  if (node.f === 'mul' && !(c && (e || f)) && !(f && b))
    return [a*d,a*e+b*d,a*f+b*e+c*d];
}

function sampleZeros([c,b,a]) {
  if (!a) return b ? [-c/b] : [];
  const delta = b*b - 4*a*c;
  if (delta < 0) return [];
  if (delta === 0) return [-b/(2*a)];
  // Form the larger numerator first, then use the product of the roots.
  const q = -(b + (b < 0 ? -1 : 1)*Math.sqrt(delta))/2;
  return [q/a,c/q];
}

// A small literal exponent bounds the cost of each numerical probe.
// Fractional, negative and variable exponents keep native domain handling.
function sampleDegree(n) {
  if (n?.f === 'cube') return 3;
  if (n?.f !== 'pow' || n.b.t !== 'num' || n.b.exp) return 0;
  const k = Number(n.b.s);
  return Number.isInteger(k) && k >= 3 && k <= 32 ? k : 0;
}

// (x+u)^n - x^n without subtracting two nearly equal powers.
function powerIncrement(x,u,degree) {
  let delta = u, base = x;
  for (let i=1; i<degree; i++) {
    delta = (x+u)*delta + u*base;
    base *= x;
  }
  return delta;
}

// Recognise one scaled affine power only. Products may join identical
// factors, but unrelated roots are left to the general sampler.
function scaledPower(n,ctx) {
  const line = sampleLine(n,ctx);
  if (line) return {k:line[0], b:line[1], degree:line[0] ? 1 : 0, scale:line[0] ? 1 : line[1]};
  const degree = n.f === 'sqr' ? 2 : sampleDegree(n);
  if (!degree && n.t !== 'neg' && n.f !== 'mul' && n.f !== 'div') return;
  const a = scaledPower(n.a,ctx);
  if (!a) return;
  if (n.t === 'neg') return {...a,scale:-a.scale};
  if (degree) {
    if (a.degree*degree <= 32) return {...a,degree:a.degree*degree,scale:a.scale**degree};
    return;
  }
  const other = scaledPower(n.b,ctx);
  if (!other) return;
  if (n.f === 'div') {
    if (!other.degree && other.scale) return {...a,scale:a.scale/other.scale};
    return;
  }
  if (a.degree && other.degree && (a.k !== other.k || a.b !== other.b)) return;
  if (a.degree+other.degree <= 32)
    return {...(a.degree ? a : other),degree:a.degree+other.degree,scale:a.scale*other.scale};
}

// Compute c*x^n - target without rounding away the residual at a nearby
// root. Only used once per anchor, with bounded degree and decimal scale.
function powerResidual(x,degree,c,target) {
  if (![x,c,target].every(Number.isFinite)) return;
  const a = decimalParts(x), m = decimalParts(c), b = decimalParts(target);
  const digits = a.scale*degree+m.scale, scale = Math.max(digits,b.scale);
  if (Math.abs(digits-b.scale)>512) return decimalAdd(c*x**degree,-target);
  const value = m.coefficient*a.coefficient**BigInt(degree)*10n**BigInt(scale-digits)
    - b.coefficient*10n**BigInt(scale-b.scale);
  return Number(`${value}e${-scale}`);
}

// Locate both real roots for even powers, even when the power appears
// on the right of a subtraction. No changes to ordinary COMP arithmetic.
function powerBoundary(n,ctx) {
  if (!n || (n.f !== 'sub' && n.f !== 'add')) return;
  const v = sampleLine(n.b,ctx);
  const left = v && !v[0];
  const c = left ? v : sampleLine(n.a,ctx);
  if (!c || c[0]) return;
  const term = scaledPower(left ? n.a : n.b,ctx);
  if (!term || term.degree<3) return;
  const {k,b,degree,scale} = term, sign = n.f === 'sub' ? -1 : 1;
  const target = -sign*c[1], ratio = target/scale, even = degree%2 === 0;
  if (!k || !scale || ![k,b,scale,ratio].every(Number.isFinite) || (even && ratio<0)) return;
  let root = degree === 3 ? Math.cbrt(ratio) : Math.sign(ratio)*Math.abs(ratio)**(1/degree);
  const nearest = Math.round(root);
  if (nearest**degree === ratio) root = nearest;
  const roots = (even && root ? [root,-root] : [root]).map(r=>decimalAdd(r,-b)/k);
  let anchor, x, base;
  return {roots, shifted(origin,h) {
    if (origin !== anchor) {
      anchor = origin;
      x = decimalAdd(k*origin,b);
      base = powerResidual(x,degree,scale,target);
    }
    if (base === undefined) return;
    return (left ? 1 : sign)*decimalAdd(base,scale*powerIncrement(x,k*h,degree));
  }};
}

function samplingHints(node, ctx) {
  const points = new Set(), poles = new Set(), polynomials = new Map();
  let edge = false, random = false, waves = false;
  function mark(n, target) {
    const p = sampleQuadratic(n,ctx);
    if (!p) {
      const power = powerBoundary(n,ctx);
      if (!power) return false;
      for (const x of power.roots) if (Number.isFinite(x)) target.add(x);
      polynomials.set(n,power);
      return true;
    }
    if (!p.every(Number.isFinite)) return false;
    for (const x of sampleZeros(p)) if (Number.isFinite(x)) target.add(x);
    if ((p[1] || p[2]) && (n.f === 'add' || n.f === 'sub')) polynomials.set(n,p);
    return true;
  }
  // Derivatives depend on the zeros of the entire denominator or domain
  // boundary. A zero of X in 1+X² is a useful integration probe only.
  function roots(n) {
    if (!n || mark(n,poles)) return;
    if (n.t === 'neg' || ['sqr','cube','pow'].includes(n.f)) roots(n.a);
    else if (n.f === 'mul') { roots(n.a); roots(n.b); }
    else if (n.f === 'Abs' || n.f === 'sqrt') roots(n.args?.[0]);
  }
  function visit(n, sensitive) {
    if (!n) return;
    if (n.tok?.id === 'Ran') random = true;
    if (n.f === 'sin' || n.f === 'cos') waves = true;
    if (['sqrt','cbrt','ln','log','pow'].includes(n.f)) edge = true;
    if (['sqrt','cbrt','ln','log','Abs'].includes(n.f)) roots(n.args?.at(-1));
    if (n.f === 'div') roots(n.b);
    if (n.f === 'recip') roots(n.a);
    if (n.f === 'pow') {
      const exponent = sampleLine(n.b,ctx);
      if (!exponent || exponent[0] || !Number.isInteger(exponent[1]) || exponent[1] < 0)
        roots(n.a);
    }
    if (sensitive) mark(n,points);
    const inside = sensitive || ['expe','exp10','sqrt','cbrt','ln','log','pow','Abs','recip'].includes(n.f);
    visit(n.a,inside);
    visit(n.b,inside || n.f === 'div');
    for (const child of n.args ?? n.parts ?? []) visit(child,inside);
  }
  visit(node,false);
  if (!random && (node.f === 'add' || node.f === 'sub')) {
    const p = sampleQuadratic(node,ctx);
    if (p?.[2] && p.every(Number.isFinite)) polynomials.set(node,p);
  }
  return {edge,random,waves,points:[...points],poles:random ? [] : [...poles],polynomials};
}

// Compute the value at the anchor from the original factored expression.
// Expanding 1+(X-1E8)^2 in floating point would first lose the 1. Only
// run this bounded decimal evaluation when the anchor changes, never
// inside each quadrature step. Unsupported nodes use ordinary evaluation.
function polynomialAt(n,x,ctx) {
  if (n.tok?.v === 'X') return x;
  if (n.t === 'num' || n.t === 'val') {
    const line = sampleLine(n,ctx);
    return line ? scalarRational(line[1]) : null;
  }
  if (!n.a) return null;
  const u = polynomialAt(n.a,x,ctx);
  if (!u) return null;
  if (n.t === 'neg') return qneg(u);
  if (n.f === 'sqr' || (n.f === 'pow' && n.b.t === 'num' && !n.b.exp && Number(n.b.s)===2))
    return qmul(u,u);
  if (!n.b) return null;
  const v = polynomialAt(n.b,x,ctx);
  if (n.f === 'add') return qadd(u,v);
  if (n.f === 'sub') return qsub(u,v);
  if (n.f === 'mul') return qmul(u,v);
  if (n.f === 'div') return qdiv(u,v);
  return null;
}

function sampledPolynomial(node,p,ctx) {
  const origin=ctx.sampleOrigin, h=ctx.sampleStep;
  if (p.shifted) return p.shifted(origin,h);
  if (p.origin !== origin) {
    const exact = polynomialAt(node,scalarRational(origin),ctx);
    if (!exact) return;
    p.origin = origin;
    p.base = Number(exact.n)/Number(exact.d);
    p.slope = decimalAdd(2*p[2]*origin,p[1]);
  }
  return decimalAdd(p.base,h*(p.slope + p[2]*h));
}

// A term [k,c,s] is c cos(k t) + s sin(k t), where t measures distance
// from the start of the interval, in the machine's current angle unit.
// Use the evaluator for the initial phase (including exact axes). Forming
// k*t separately keeps a small step visible after a very large angle.
function waveTerm(node,ctx,a,sample) {
  if (node.f !== 'sin' && node.f !== 'cos') return;
  const line = sampleLine(node.args[0],ctx);
  if (!line?.[0] || !line.every(Number.isFinite)) return;
  const c = sample(a,node);
  const other = sample(a,{...node,f:node.f === 'sin' ? 'cos' : 'sin'});
  return [line[0],c,node.f === 'sin' ? other : -other];
}
function waveValue([k,c,s],t,unit) {
  const arc = toRad(k*t,unit);
  return c*Math.cos(arc) + s*Math.sin(arc);
}

// Only finite sums, products and small powers of affine sine/cosine
// waves can use period reduction. Cap the number of terms before taking
// products. A varying amplitude or nonlinear phase stays on normal GK15.
function waveTerms(node,ctx,a,sample) {
  const term = waveTerm(node,ctx,a,sample);
  if (term) return [term];
  const line = sampleLine(node,ctx);
  if (line) return line[0] === 0 ? [[0,sample(a,node),0]] : undefined;
  function product(left,right) {
    if (left.length*right.length > 16) return;
    const result = [];
    for (const [k,c,s] of left) for (const [j,u,v] of right) {
      if (!j) result.push([k,c*u,s*u]);
      else if (!k) result.push([j,c*u,c*v]);
      else {
        result.push([k+j,(c*u-s*v)/2,(s*u+c*v)/2]);
        result.push([k-j,(c*u+s*v)/2,(s*u-c*v)/2]);
      }
    }
    return result;
  }
  const power = node.f === 'sqr' ? 2 : node.f === 'cube' ? 3 :
    node.f === 'pow' && node.b.t === 'num' && !node.b.exp ? Number(node.b.s) : 0;
  if (power === 2 || power === 3) {
    const t = waveTerm(node.a,ctx,a,sample);
    if (!t) return;
    const squared = product([t],[t]);
    return power === 2 ? squared : product(squared,[t]);
  }
  if (node.t === 'neg') return waveTerms(node.a,ctx,a,sample)?.map(([k,c,s])=>[k,-c,-s]);
  if (!['add','sub','mul','div'].includes(node.f)) return;
  const left = waveTerms(node.a,ctx,a,sample);
  if (!left) return;
  const right = waveTerms(node.b,ctx,a,sample);
  if (!right) return;
  if (node.f === 'mul') return product(left,right);
  if (node.f === 'div') {
    if (right.length !== 1 || right[0][0] || !right[0][1]) return;
    return left.map(([k,c,s])=>[k,c/right[0][1],s/right[0][1]]);
  }
  if (left.length + right.length > 32) return;
  return left.concat(node.f === 'add' ? right : right.map(([k,c,s])=>[k,-c,-s]));
}

// Reduce a single harmonic with an affine weight, an integer power or
// an absolute value. Measure one period in turns, so neither the number of
// cycles nor the initial X consumes the resolution of the quadrature.
function repeatedShape(body,ctx,a,b,sample,tolerance,turn) {
  let node = body, slope = 0, start = 1;
  if (node.f === 'mul') {
    const left = sampleLine(node.a,ctx), weight = left ?? sampleLine(node.b,ctx);
    if (weight) {
      slope=weight[0];
      start=sample(a,left ? node.a : node.b);
      node=left ? node.b : node.a;
    }
  }
  const absolute = node.f === 'Abs';
  const power = node.f === 'sqr' ? 2 : node.f === 'cube' ? 3 :
    node.f === 'pow' && node.b.t === 'num' && !node.b.exp ? Number(node.b.s) : 1;
  if (!Number.isInteger(power) || power<1 || power>32 ||
      (node.f === 'pow' && power===1)) return;
  const inner = absolute ? node.args[0] : power>1 ? node.a : node;
  if (inner === body) return;
  const terms = waveTerms(inner,ctx,a,sample);
  const k = Math.abs(terms?.[0]?.[0]), span = decimalAdd(b,-a);
  if (!k || !Number.isFinite(k) || Math.abs(k*span)<16*turn ||
      !terms.every(t=>Math.abs(t[0])===k && t.every(Number.isFinite))) return;
  let cosine = 0, sine = 0;
  for (const [freq,c,s] of terms) {
    cosine+=c;
    sine+=Math.sign(freq)*s;
  }
  sample(a); sample(b);
  const amp = Math.hypot(cosine,sine);
  if (!amp) return 0;
  const peak = amp**power;
  if (!Number.isFinite(peak) || peak*Math.max(Math.abs(start),Math.abs(start+slope*span))>=1e100)
    return;
  const period = turn/k, tail = span%period, whole = span-tail;
  const tau = 2*Math.PI;
  const value = t=>{
    const y = cosine*Math.cos(tau*t)+sine*Math.sin(tau*t);
    return absolute ? Math.abs(y) : y**power;
  };
  // The integral over all the full cycles is the integral over one cycle
  // weighted by the average of the translated affine factors. This identity
  // also holds for a negative whole count. Split Abs at its actual zeros.
  const zero = Math.atan2(-cosine,sine)/tau;
  const eps = Math.min(tolerance/(8*Math.max(1,Math.abs(span))),1e-12);
  function segment(end,weight) {
    const cuts = [0,end];
    if (absolute) {
      for (let i=-3;i<=3;i++) {
        const x=zero+i/2;
        if (x>Math.min(0,end) && x<Math.max(0,end)) cuts.push(x);
      }
      cuts.sort((x,y)=>end>0 ? x-y : y-x);
    }
    let total=0;
    for (let i=1;i<cuts.length;i++)
      total+=integrate(t=>value(t)*weight(t),cuts[i-1],cuts[i],eps);
    return total;
  }
  // A plain sine/cosine has zero mean and a known first moment. Removing
  // the zero-mean component avoids magnifying roundoff on long intervals.
  const cycle = !absolute && power===1 ? -sine*slope*period/tau :
    segment(1,t=>start+slope*(whole/2+period*(t-.5)));
  const partial = tail ? segment(tail/period,t=>start+slope*(whole+period*t)) : 0;
  return whole*cycle+period*partial;
}

function repeatedWave(body,ctx,a,b,sample,tolerance) {
  const terms = waveTerms(body,ctx,a,sample);
  const turn = ctx.angle === 'Rad' ? 2*Math.PI : 4*quarterTurn(ctx.angle);
  if (!terms) return repeatedShape(body,ctx,a,b,sample,tolerance,turn);
  if (!terms.every(t=>t.every(Number.isFinite))) return;
  const span = decimalAdd(b,-a);
  if (!terms.some(([k])=>Math.abs(span*k) >= 16*turn)) return;
  // The original expression must still satisfy angle and arithmetic limits.
  sample(a); sample(b);
  let sum = 0;
  for (const term of terms) {
    const [k,c] = term;
    if (!k) { sum += c*span; continue; }
    const period = turn/Math.abs(k);
    const remainder = span % period;
    if (remainder) sum += integrate(t=>waveValue(term,t,ctx.angle),0,remainder,
      Math.min(tolerance/terms.length,1e-12));
  }
  return sum;
}

function sampledIntegral(body,ctx,sample,a,b,tolerance,hints) {
  if (a === b) return 0;
  if (hints.waves && !hints.random) {
    const folded = repeatedWave(body,ctx,a,b,sample,tolerance);
    if (folded !== undefined) return folded;
  }
  // Make the centre of each potential narrow peak a panel boundary.
  // Test both sides of every join independently for integrable singularities.
  const cuts = hints.random ? [] : hints.points.filter(x=>x>Math.min(a,b) && x<Math.max(a,b));
  cuts.sort((x,y)=>a<b ? x-y : y-x);
  const tol = tolerance/(cuts.length+1);
  function singular(x) {
    if (!hints.edge || hints.random) return false;
    try { sample(x); return false; }
    catch (error) {
      if (error instanceof CalcError && error.kind === 'Math') return true;
      throw error;
    }
  }
  function piece(lo,hi,left,right) {
    const span = decimalAdd(hi,-lo);
    const onAxis = (base,step) => {
      ctx.sampleOrigin = base;
      return sample(decimalAdd(base,step), body, step);
    };
    // Anchor at the singular end. The Jacobian for x = end ± width*u²
    // cancels an inverse square root even when x rounds to the endpoint.
    if (left || right) {
      const part = (base,width,epsilon) => integrate(
        u=>2*width*u*onAxis(base,width*u*u),0,1,epsilon);
      if (left && right) return part(lo,span/2,tol/2) - part(hi,-span/2,tol/2);
      return left ? part(lo,span,tol) : -part(hi,-span,tol);
    }
    if (Math.abs(span) < Math.abs(lo)/2)
      return integrate(t=>onAxis(lo,t),0,span,tol);
    return integrate(sample,lo,hi,tol);
  }
  let total = 0, lo = a, left = singular(a);
  for (const hi of [...cuts,b]) {
    if (hi !== b && !hints.edge) sample(hi);
    const right = singular(hi);
    total += piece(lo,hi,left,right);
    left = right;
    lo = hi;
  }
  return total;
}

function calculus(f, args, ctx, real) {
  if (ctx.mode !== 'COMP' || ctx.model !== 'fx-3650P II') err('Syntax');
  let periodic = false;
  function validate(node, body) {
    if (!node || typeof node !== 'object') return;
    if (body && ['sin','cos','tan'].includes(node.f)) periodic = true;
    if (node.f === 'integral' || node.f === 'derivative' ||
        (body && (node.f === 'Pol' || node.f === 'Rec'))) err('Syntax');
    for (const child of Object.values(node)) validate(child, body);
  }
  args.forEach((node, index) => validate(node, index === 0));
  const integral = f === 'integral', a = real(args[1]), b = integral ? real(args[2]) : undefined;
  const tol = args[integral ? 3 : 2];
  const tolerance = tol ? real(tol) : integral ? 1e-5 : 1e-10;
  if (tolerance < 1e-14) err('Math');
  const local = {...ctx, vars: {...ctx.vars}, sampleOrigin:a};
  let remaining = 16000;
  function sample(x, body = args[0], step) {
    if (--remaining < 0) err('Time Out');
    local.vars.X = x;
    local.sampleStep = step;
    const z = checkedEvaluate(body, local, false);
    if (!isReal(z)) err('Math');
    return z.re;
  }
  // Only deterministic subexpressions independent of X can be removed
  // from the difference. Never cache random samples or skip domain checks.
  function constant(node) {
    if (!node || typeof node !== 'object') return true;
    if (node.t === 'val') return node.tok.v !== 'X' && node.tok.id !== 'Ran';
    return Object.values(node).every(constant);
  }
  let body = args[0], sign = 1;
  if (!integral) {
    while (body.t === 'bin' && (body.f === 'add' || body.f === 'sub')) {
      if (constant(body.b)) body = body.a;
      else if (constant(body.a)) {
        if (body.f === 'sub') sign = -sign;
        body = body.b;
      } else break;
    }
    if (body !== args[0]) sample(a); // validate the original at the requested point
  }
  const hints = samplingHints(body,ctx);
  local.samplePolynomials = hints.polynomials;
  const centered = !integral && !hints.random ? centeredSamples(body,ctx,a,sample) : {limit:Infinity};
  function derivativeSample(x,h) {
    const raw = sample(x,body,h); // validate the original argument on every probe
    if (!centered.delta) return raw;
    const v = centered.delta(h);
    if (!Number.isFinite(v)) err('Math');
    return v;
  }
  const result = integral ? sampledIntegral(body,local,sample,a,b,tolerance,hints)
    : sign * differentiate(derivativeSample, a, tolerance, periodic, !tol, hints.poles, centered.limit);
  // Complete at the same decimal boundary as arithmetic before Program
  // comparisons. Do not relax equality or round arbitrary small values to zero.
  return C(numeric.mul(numeric.roundSignificant(result), 1));
}

function rawCallFn({ f, args, argumentEnd }, ctx, E, real) {
  const one = () => E(args[0]);
  const oneR = () => real(args[0]);

  switch (f) {
    case 'sin': case 'cos': case 'tan': {
      const z = one();
      if (!isReal(z)) err('Math');
      requireTrigAngle(z.re, ctx.angle);
      // Recognize exact axis angles in their original units. Converting 180°
      // to binary radians first leaves a false sin/tan remainder. Do not use
      // a result epsilon: nearby angles must keep their nonzero values.
      const axis = originAxis(f, args[0], ctx) ?? exactAxis(f, z.re, ctx.angle);
      if (axis !== undefined) return C(axis);
      const x = reducedRadians(z.re, ctx, args[0]);
      const local = nearAxis(f, z.re, ctx, args[0]);
      if (local !== undefined && !(f === 'cos' && ctx.mode === 'COMP' && Math.abs(local) > 0.99))
        return C(r15(local));
      if (f === 'cos' && ctx.mode === 'COMP') {
        const cosine = Math.cos(x);
        if (Math.abs(cosine) < 1 - 1e-13) return C(cosine);
        // NP4a confirmed the lower 15-digit magnitude near +1. Compute
        // 1-|cos(x)| without subtracting two nearly equal binary values.
        const gapInLastPlaces = Math.sin(x) ** 2 / (1 + Math.abs(cosine)) * 1e15;
        // Limit the measured rule to the existing 13-place cancellation
        // range. Preserve rounding below half a place and outside the range.
        if (gapInLastPlaces < 0.5 || gapInLastPlaces > 100) return C(cosine);
        const magnitude = (1e15 - Math.ceil(gapInLastPlaces)) / 1e15;
        return C(Math.sign(cosine) * magnitude);
      }
      if (f === 'tan' && ctx.angle === 'Rad') {
        const q = Math.round(z.re / quarterTurn('Rad'));
        const delta = decimalAdd(z.re, -numeric.mul(quarterTurn('Rad'), q));
        // Exact poles were rejected above. Near them, decimal subtraction
        // before the cotangent identity avoids binary-pi cancellation; never
        // turn a finite neighbouring angle into a domain error.
        if (q % 2 !== 0 && Math.abs(delta) < 1e-8) return C(r15(-1 / Math.tan(delta)));
      }
      return C(r15(Math[f](x)));
    }
    case 'asin': case 'acos': {
      const x = oneR();
      if (Math.abs(x) > 1) err('Math');
      // Inverse-function endpoints and explicit angle-unit suffixes must
      // produce the same exact quarter turns as the calculator pi token.
      if (f === 'asin' && Math.abs(x) === 1) return C(x * quarterTurn(ctx.angle));
      if (f === 'acos' && x === 0) return C(quarterTurn(ctx.angle));
      if (f === 'acos' && x === -1) return C(2 * quarterTurn(ctx.angle));
      // Near either endpoint work with its decimal distance before taking
      // the half-angle. Both inverse functions depend on that same distance.
      if (Math.abs(x) > 0.5) {
        const distance = decimalAdd(1, -Math.abs(x));
        const angle = 2 * Math.asin(Math.sqrt(distance / 2));
        if (f === 'asin') {
          return C(r15(Math.sign(x) * decimalAdd(quarterTurn(ctx.angle), -fromRad(angle, ctx.angle))));
        }
        return C(r15(fromRad(x < 0 ? Math.PI - angle : angle, ctx.angle)));
      }
      return C(r15(fromRad(Math[f](x), ctx.angle)));
    }
    case 'atan': return C(r15(fromRad(Math.atan(oneR()), ctx.angle)));
    case 'sinh': {
      const x = oneR();
      if (Math.abs(x) > 230.2585092) err('Math');
      return C(r15(Math.sinh(x)));
    }
    case 'cosh': {
      const x = oneR();
      if (Math.abs(x) > 230.2585092) err('Math');
      return C(r15(Math.cosh(x)));
    }
    case 'tanh': return C(r15(Math.tanh(oneR())));
    // Casio's function input ranges can be narrower than their mathematical domains.
    case 'asinh': {
      const x = oneR();
      if (Math.abs(x) > 4.999999999e99) err('Math');
      return C(r15(Math.asinh(x)));
    }
    case 'acosh': {
      const x = oneR();
      if (x < 1 || x > 4.999999999e99) err('Math');
      return C(r15(numeric.acosh(x)));
    }
    case 'atanh': { const x = oneR(); if (Math.abs(x) >= 1) err('Math'); return C(r15(numeric.atanh(x))); }
    case 'log': {
      if (args.length === 2) {
        const b = real(args[0]), x = real(args[1]);
        if (b <= 0 || b === 1 || x <= 0) err('Math');
        return C(r15(numeric.ln(x) / numeric.ln(b)));
      }
      const x = oneR();
      if (x <= 0) err('Math');
      return C(r15(numeric.log10(x)));
    }
    case 'ln': {
      const x = oneR();
      if (x <= 0) err('Math');
      if (args.length !== 1) err('Arg');
      return C(r15(numeric.ln(x)));
    }
    case 'exp10': {
      const x = oneR();
      if (x >= 100) err('Math');
      const v = numeric.pow(10, x);
      if (!isFinite(v)) err('Math');
      return C(r15(v));
    }
    case 'expe': {
      const x = oneR();
      if (x > 230.2585092) err('Math');
      const v = Math.exp(x);
      if (!isFinite(v)) err('Math');
      return C(r15(v));
    }
    case 'sqrt': {
      const z = one();
      if (isReal(z)) {
        if (z.re < 0) {
          if (ctx.mode !== 'CMPLX') {
            const error = new CalcError('Math');
            error.expressionEnd = argumentEnd;
            throw error;
          }
          return C(0, r15(numeric.sqrt(-z.re)));
        }
        return C(r15(numeric.sqrt(z.re)));
      }
      err('Math');
      return null;
    }
    case 'cbrt': return C(r15(numeric.cbrt(oneR())));
    case 'Abs': {
      const z = one();
      const mixed = ctx.mode === 'CMPLX' ? numeric.dominantMagnitude(z.re, z.im) : null;
      const result = C(r15(mixed ?? numeric.hypot(z.re, z.im)));
      if (mixed !== null) axisMagnitudes.set(result, mixedMagnitude);
      const q = ctx.mode === 'CMPLX' && imaginaryFraction(z);
      if (q) axisMagnitudes.set(result, q);
      return result;
    }
    case 'arg': {
      if (ctx.mode !== 'CMPLX') err('Syntax');
      const z = one();
      if (z.re === 0 && z.im === 0) err('Math');
      return C(cartesianAngle(z.re, z.im, ctx.angle));
    }
    case 'Conjg': {
      const z = one(), result = C(z.re, -z.im);
      const guard=quotientGuards.get(z);
      if(guard)quotientGuards.set(result,{...guard,re:guard.re,im:qneg(guard.im)});
      if (z.complexFraction) result.complexFraction = { ...z.complexFraction };
      return result;
    }
    case 'integral': case 'derivative': return calculus(f, args, ctx, real);
    case 'Pol': {
      const x = real(args[0]), y = real(args[1]);
      if (x === 0 && y === 0) err('Math');
      const r = r15(numeric.hypot(x, y));
      const th = cartesianAngle(x, y, ctx.angle);
      return coordinateResult(r, th, ctx);
    }
    case 'Rec': {
      const r = real(args[0]), angle = real(args[1]);
      if (r < 0) err('Math');
      // Rec uses the same input-angle range as sin (Casio E-74).
      requireTrigAngle(angle, ctx.angle);
      const z = rectangularParts(r, angle, ctx, args[1]);
      return coordinateResult(z.re, z.im, ctx);
    }
    case 'Rnd': {
      const z = one();
      if (z.im !== 0 && ctx.mode !== 'CMPLX') err('Math');
      // CMPLX rounds each displayed component, not the complex magnitude.
      return C(ctx.roundToDisplay(z.re), ctx.roundToDisplay(z.im));
    }
    case 'Not': {
      const base = ctx.mode === 'BASE' ? ctx.base : 10;
      const bits = WORD_BITS[base] || 32;
      return C(wrapWord(2 ** bits - 1 - toWord(oneR(), base), base));
    }
    case 'Neg': {
      const base = ctx.mode === 'BASE' ? ctx.base : 10;
      const value = -oneR(), bits = WORD_BITS[base] || 32;
      // Physical BIN Neg(minimum) is Math ERROR: the positive counterpart
      // does not fit. Validate before a parent expression can hide overflow.
      if (value < -(2 ** (bits - 1)) || value > 2 ** (bits - 1) - 1) err('Math');
      return C(value);
    }
  }
  err('Syntax');
  return null;
}

// ---------------------------------------------------------------------------
// Sexagesimal helpers used by the °′″ key and the decimal/DMS toggle.
export function dmsToDecimal(d, m, s) {
  const sign = d < 0 ? -1 : 1;
  const magnitude = Math.abs(d) + m / 60 + s / 3600;
  const candidate = numeric.roundSignificant(magnitude);
  if (candidate === magnitude || !Number.isFinite(candidate)) return sign * magnitude;

  // Only substitute a decimal when the total arcseconds verify it exactly.
  const parts = [Math.abs(d), m, s, candidate].map(decimalParts);
  const scale = Math.max(...parts.map(part => part.scale));
  const [degrees, minutes, seconds, rounded] = parts.map(part =>
    part.coefficient * 10n ** BigInt(scale - part.scale));
  const exact = 3600n * degrees + 60n * minutes + seconds === 3600n * rounded;
  return sign * (exact ? candidate : magnitude);
}
export function decimalToDms(x, secondsDigits = 2) {
  const sign = x < 0 ? -1 : 1;
  if (!Number.isFinite(x)) return { d: x, m: NaN, s: NaN, sign };
  // Round the whole angle before splitting so 60 seconds carries correctly.
  // Decimal arithmetic preserves ties such as 2.0013875 degrees.
  const { coefficient, scale } = decimalParts(Math.abs(x));
  const unit = 10n ** BigInt(secondsDigits);
  const scaled = coefficient * 3600n * unit;
  const divisor = 10n ** BigInt(Math.max(0, scale));
  const ticks = scale < 0
    ? scaled * 10n ** BigInt(-scale)
    : (scaled + divisor / 2n) / divisor;
  return {
    d: Number(ticks / (3600n * unit)) * sign,
    m: Number(ticks / (60n * unit) % 60n),
    s: Number(ticks % (60n * unit)) / Number(unit),
    sign
  };
}

// Decimal -> fraction, used when toggling a result to fraction form.
export function toFraction(x, maxElems = 10) {
  if (!isFinite(x)) return null;
  const sign = x < 0 ? -1 : 1;
  let v = Math.abs(x);
  let bestN = 0, bestD = 1;
  let h1 = 1, h2 = 0, k1 = 0, k2 = 1, b = v;
  for (let i = 0; i < 32; i++) {
    const a = Math.floor(b);
    const h = a * h1 + h2, k = a * k1 + k2;
    if (k > 1e9) break;
    h2 = h1; h1 = h; k2 = k1; k1 = k;
    bestN = h; bestD = k;
    if (Math.abs(h / k - v) < 1e-11 * Math.max(1, v)) break;
    const f = b - a;
    if (f < 1e-12) break;
    b = 1 / f;
  }
  if (!bestD || Math.abs(bestN / bestD - v) > 1e-9 * Math.max(1, v)) return null;
  const int = Math.floor(bestN / bestD);
  const num = bestN - int * bestD;
  const elems = (int ? String(int).length + 1 : 0) + String(num || bestN).length +
    String(bestD).length + 1;
  if (elems > maxElems) return null;
  return { sign, n: bestN, d: bestD, int, num };
}
