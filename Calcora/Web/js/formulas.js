// formulas.js — the 23 built-in mathematics and physics formulas reached with
// the FMLA key.  Each entry lists the variables in the order the machine
// prompts for them, the symbol shown at the left of the result, and the
// reference expression.

import {decimalAdd, decimalParts, numeric} from './numeric-backend.js';

// Form b²−4ac before conversion to binary. Rounding the products separately
// can split an exact decimal double root or make its discriminant negative.
function quadraticDiscriminant(a, b, c) {
  const A = decimalParts(a), B = decimalParts(b), C = decimalParts(c);
  const squareScale = 2 * B.scale, productScale = A.scale + C.scale;
  const scale = Math.max(squareScale, productScale);
  const square = B.coefficient ** 2n * 10n ** BigInt(scale - squareScale);
  const product = 4n * A.coefficient * C.coefficient * 10n ** BigInt(scale - productScale);
  return Number(`${square - product}e${-scale}`);
}

// Sort once and form each Heron factor in matching decimal units. This
// keeps the triangle inequality and a zero area consistent for 0.1+0.2,
// and preserves a very short third side when two long sides are equal.
function triangleArea(a,b,c) {
  const parts = [a,b,c].sort((x,y)=>y-x).map(decimalParts);
  const scale = Math.max(...parts.map(p=>p.scale));
  const [x,y,z] = parts.map(p=>p.coefficient * 10n ** BigInt(scale-p.scale));
  if (y+z < x) E('r');
  if (y+z === x) return 0;
  // Take square roots before multiplying. The four-factor product itself
  // can underflow even when its square root is representable.
  const factors = [x+y+z, y+z-x, x+z-y, x+y-z];
  return factors.reduce((v,f)=>v*Math.sqrt(Number(f+'e'+(-scale))),0.25);
}

const G = 9.80665;                 // standard acceleration of gravity
const EPS0 = 8.854187817e-12;      // electric constant
const RGAS = 8.314472;             // molar gas constant

const E = (m) => { const e = new Error(m); e.mathError = true; throw e; };

function angleLimit(toRadians, degrees) {
  // Convert each unit's exact endpoint through the same context as the input.
  // The Rad endpoint uses the calibrated pi token (expr.js), not an epsilon:
  // that token is slightly larger than JavaScript's Math.PI. Gra conversion
  // can likewise put 200g one binary step above Math.PI.
  const unit = toRadians(1);
  const halfTurn = unit === 1 ? 3.14159265358980 : unit === Math.PI / 200 ? 200 : 180;
  return toRadians(halfTurn * (degrees / 180));
}

function normalProbability(x, centered = false) {
  if (x === 0) return centered ? 0 : 0.5;
  // Oct21 fx-50FH II compatibility model: Hastings structure, calibrated
  // coefficients, existing working arithmetic, independently rounded P/Q.
  // These constants reproduce the measured cases; their ROM provenance and
  // the suspected C1 digit transposition have not been established.
  // Independent holdout: Q(1.405E-6)*1E9=.13001 (binary-only gives .13002),
  // Q(1.41E-6)*1E9=2.1247, Q(.7)=.25804. See formula-normal.js.
  const b = [0.319381503, -0.356563782, 1.78147937, -1.821255978, 1.330274429];
  const t = numeric.div(1, numeric.add(1, numeric.mul(0.2316419, x)));
  let sum = 0, power = t;
  for (const c of b) {
    sum = numeric.add(sum, numeric.mul(c, power));
    power = numeric.mul(power, t);
  }
  const z = numeric.div(Math.exp(numeric.div(-numeric.mul(x, x), 2)),
    numeric.sqrt(numeric.mul(2, Math.PI)));
  // Subtract directly from .5 for Q, before the five-digit rounding. Clamp
  // the approximation's small negative residue, measured at Q(1.4E-6).
  const result = numeric.sub(centered ? 0.5 : 1, numeric.mul(z, sum));
  return Number(Math.max(0, result).toPrecision(5));
}

export const FORMULAS = [
  {
    no: 1, name: 'Quadratic', vars: ['a', 'b', 'c'], result: 'x1',
    look: 'ax²+bx+c=0',
    run: ({ a, b, c }) => {
      if (a === 0) E('a');
      const d = quadraticDiscriminant(a, b, c);
      if (d < 0) E('d');
      const s = Math.sqrt(d);
      if (d === 0) return { x1: -b / (2*a), x2: -b / (2*a) };
      // Compute the non-cancelling numerator and use x1*x2=c/a for
      // the other root. x1 is always the +sqrt branch, even for a<0.
      const q = -0.5 * (b < 0 ? b - s : b + s);
      const other = c === 0 ? 0 : c / q;
      return b < 0 ? { x1:q/a, x2:other } : { x1:other, x2:q/a };
    },
    extra: ['x2']
  },
  {
    no: 2, name: 'CosineTheorem', vars: ['b', 'c', 'θ'], result: 'a',
    look: 'a=√(b²+c²-2bc cosθ)',
    run: ({ b, c, θ }, deg) => {
      const t = deg(θ);
      if (b <= 0 || c <= 0 || t <= 0 || t > angleLimit(deg, 180)) E('r');
      return { a: Math.hypot(decimalAdd(b,-c), 2*Math.sqrt(b*c)*Math.sin(t/2)) };
    }
  },
  {
    no: 3, name: 'HeronFormula', vars: ['a', 'b', 'c'], result: 's',
    look: 'S=√(s(s-a)(s-b)(s-c))',
    run: ({ a, b, c }) => {
      return { s: triangleArea(a,b,c) };
    }
  },
  {
    no: 4, name: 'Normal P(x)', vars: ['x'], result: 'P',
    look: 'P(x)=∫e^(-t²/2)dt/√(2π)',
    run: ({ x }) => { if (x < 0 || x >= 1e50) E('r'); return { P: normalProbability(x) }; }
  },
  {
    no: 5, name: 'Normal Q(x)', vars: ['x'], result: 'Q',
    look: 'Q(x)=∫0..|x| e^(-t²/2)dt/√(2π)',
    run: ({ x }) => { if (x < 0 || x >= 1e50) E('r'); return { Q: normalProbability(x, true) }; }
  },
  {
    no: 6, name: 'Coulomb', vars: ['Q', 'q', 'r'], result: 'F',
    look: 'F=Qq/(4πε0r²)',
    run: ({ Q, q, r }) => { if (r <= 0) E('r'); return { F: Q * q / (4 * Math.PI * EPS0 * r * r) }; }
  },
  {
    no: 7, name: 'Resistance', vars: ['ρ', 'ℓ', 'S'], result: 'R',
    look: 'R=ρℓ/S',
    run: ({ ρ, ℓ, S }) => { if (ρ <= 0 || ℓ <= 0 || S <= 0) E('r'); return { R: ρ * ℓ / S }; }
  },
  {
    no: 8, name: 'MagneticForce', vars: ['I', 'B', 'ℓ', 'θ'], result: 'F',
    look: 'F=IBℓsinθ',
    run: ({ I, B, ℓ, θ }, deg) => {
      const t = deg(θ);
      if (ℓ <= 0 || Math.abs(t) > angleLimit(deg, 90)) E('r');
      return { F: I * B * ℓ * Math.sin(t) };
    }
  },
  {
    no: 9, name: 'RC Circuit', vars: ['V', 'C', 'R', 't'], result: 'v',
    look: 'VR=V·e^(-t/CR)',
    run: ({ V, C, R, t }) => {
      if (C <= 0 || R <= 0 || t <= 0) E('r');
      return { v: V * Math.exp(-t / (C * R)) };
    }
  },
  {
    no: 10, name: 'VoltageGain', vars: ['E', "E'"], result: 'G',
    look: "G=20log10(E'/E)",
    run: (v) => {
      const r = v["E'"] / v.E;
      if (!(r > 0)) E('r');
      const gain = Math.abs(r-1) < 0.5
        ? Math.log1p(decimalAdd(v["E'"], -v.E) / v.E) / Math.LN10
        : Math.log10(r);
      return { G: 20 * gain };
    }
  },
  {
    no: 11, name: 'LRC Series', vars: ['R', 'f', 'L', 'C'], result: 'Z',
    look: 'Z=√(R²+(2πfL-1/2πfC)²)',
    run: ({ R, f, L, C }) => {
      if (R <= 0 || f <= 0 || L <= 0 || C <= 0) E('r');
      const w = 2 * Math.PI * f;
      return { Z: Math.sqrt(R * R + (w * L - 1 / (w * C)) ** 2) };
    }
  },
  {
    no: 12, name: 'LRC Parallel', vars: ['R', 'f', 'L', 'C'], result: 'Z',
    look: 'Z=1/√(1/R²+(2πfC-1/2πfL)²)',
    run: ({ R, f, L, C }) => {
      if (R <= 0 || f <= 0 || L <= 0 || C <= 0) E('r');
      const w = 2 * Math.PI * f;
      return { Z: 1 / Math.sqrt(1 / (R * R) + (w * C - 1 / (w * L)) ** 2) };
    }
  },
  {
    no: 13, name: 'Oscillation', vars: ['L', 'C'], result: 'f',
    look: 'f1=1/(2π√(LC))',
    run: ({ L, C }) => {
      if (L <= 0 || C <= 0) E('r');
      return { f: 1 / (2 * Math.PI * Math.sqrt(L * C)) };
    }
  },
  {
    no: 14, name: 'DropDistance', vars: ['v', 't'], result: 's',
    look: 'S=v1t+gt²/2',
    run: ({ v, t }) => { if (t <= 0) E('r'); return { s: v * t + G * t * t / 2 }; }
  },
  {
    no: 15, name: 'Pendulum', vars: ['ℓ'], result: 't',
    look: 'T=2π√(ℓ/g)',
    run: ({ ℓ }) => { if (ℓ <= 0) E('r'); return { t: 2 * Math.PI * Math.sqrt(ℓ / G) }; }
  },
  {
    no: 16, name: 'SpringPend', vars: ['m', 'k'], result: 't',
    look: 'T=2π√(m/k)',
    run: ({ m, k }) => { if (m <= 0 || k <= 0) E('r'); return { t: 2 * Math.PI * Math.sqrt(m / k) }; }
  },
  {
    no: 17, name: 'Doppler', vars: ['f', 'v', 'u', 'v1'], result: 'f',
    look: 'f=f1(v-u)/(v-v1)',
    run: (o) => {
      const { f, v, u } = o, v1 = o.v1;
      const observer = decimalAdd(v,-u), source = decimalAdd(v,-v1);
      if (source === 0 || f <= 0 || observer/source <= 0) E('r');
      return { f: f * observer / source };
    }
  },
  {
    no: 18, name: 'IdealGas', vars: ['n', 'T', 'V'], result: 'P',
    look: 'P=nRT/V',
    run: ({ n, T, V }) => { if (n <= 0 || T <= 0 || V <= 0) E('r'); return { P: n * RGAS * T / V }; }
  },
  {
    no: 19, name: 'Centrifugal', vars: ['m', 'v', 'r'], result: 'F',
    look: 'F=mv²/r',
    run: ({ m, v, r }) => { if (m <= 0 || v <= 0 || r <= 0) E('r'); return { F: m * v * v / r }; }
  },
  {
    no: 20, name: 'ElasticEnergy', vars: ['K', 'x'], result: 'u',
    look: 'U=Kx²/2',
    run: ({ K, x }) => { if (K <= 0 || x <= 0) E('r'); return { u: K * x * x / 2 }; }
  },
  {
    no: 21, name: 'Bernoulli', vars: ['v', 'z', 'ρ', 'P'], result: 'c',
    look: 'C=v²/2+P/ρ+gz',
    run: ({ v, z, ρ, P }) => {
      if (v <= 0 || z <= 0 || ρ <= 0 || P <= 0) E('r');
      return { c: v * v / 2 + P / ρ + G * z };
    }
  },
  {
    no: 22, name: 'StadiaHeight', vars: ['K', 'C', 'ℓ', 'θ'], result: 'h',
    look: 'h=Kℓsin2θ/2+Csinθ',
    run: ({ K, C, ℓ, θ }, deg) => {
      const t = deg(θ);
      if (ℓ <= 0 || t <= 0 || t >= angleLimit(deg, 90)) E('r');
      return { h: K * ℓ * Math.sin(2 * t) / 2 + C * Math.sin(t) };
    }
  },
  {
    no: 23, name: 'StadiaDist', vars: ['K', 'C', 'ℓ', 'θ'], result: 's',
    look: 'S=Kℓcos²θ+Ccosθ',
    run: ({ K, C, ℓ, θ }, deg) => {
      const t = deg(θ);
      if (ℓ <= 0 || t <= 0 || t >= angleLimit(deg, 90)) E('r');
      return { s: K * ℓ * Math.cos(t) ** 2 + C * Math.cos(t) };
    }
  }
];

export function formulaTitle(f) {
  // Display spellings transcribed from the owner's fx-50FH II photographs.
  const names = [
    'QuadEquation', 'CosineTheorm', 'HeronFormula', 'Normal_PD_Px',
    'Normal_PD_Qx', "Coulomb'sLaw", 'ConductResis', 'Magn_Force',
    'R_T-VoltChng', 'Voltage_Gain', 'LRC_S-CirImp', 'LRC_P-CirImp',
    'ElecOsciFreq', 'DropDistance', 'SimpPend_Cyc', 'SprngpendCyc',
    'Doppler', 'IdlGasStaEq', 'CentriForce', 'Elastic_Enr',
    'Bernoulli', 'Stadia_Ht', 'Stadia_Dist'
  ];
  return String(f.no).padStart(2, '0') + ':' + names[f.no - 1];
}
