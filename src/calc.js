/* ============ Константы модели хранилища данных ============ */
const _raw = [
  7185,2996,3816,2711,1167,3777,1978,4944,1873,2248,1741,5124,7835,1125,
  8294,7345,5647,3546,6945,9566,6376,5147,8153,3566,2127,6814,3234,6353,
  9557,8846,2832,6927,6759,8266,5268,3198,3358,5534,1242,2328,9421,6755,
  5442,9716,6878,7545,9192,7279,6493,5366,2395,7285,1687,7771,3932,8685,
  3317,2628,1479,7481,8245,9762,9431,1753,4837,9581,7525,5668,5372,3499,
  3373,2691,9653,5676,5849,4471,7669,8698,3489,2816,2272,9238,9915,1366,
  6229,5775,7486,7322,5227,7413,6512
];
const F = _raw.map(x => x / 1000.0);
/** Весовые коэффициенты fₖ модели (доступны для UI формул) */
export const MODEL_F = F;

export const L_STAR = [7, 8, 9, 8, 7, 9, 8, 7, 9, 8, 7, 8, 9, 8];
export const L_MIN  = [0.15, 0.20, 0.18, 0.22, 0.20, 0.18, 0.16, 0.20,
                       0.18, 0.20, 0.22, 0.18, 0.15, 0.18];

/* ============ Функции возмущений ============ */
const q1 = (t, a, b, c, d) => a + b * Math.sin(c * t + d);
const q2 = (t, a, b, c, d) => a + b * Math.sin(c * t + d);
const q3 = (t, a, b)       => a * t + b;
const q4 = (t, a, b, c)    => a * t * t + b * t + c;
const q5 = (t, a, b)       => a * Math.sqrt(Math.max(t, 0)) + b;

/**
 * Сбалансированные производные:
 * - заметная нелинейная динамика (не прямые)
 * - естественный «пол» через ослабление убыли при малых L (без clamp-плато у нуля)
 */
function derivatives(L, q, f) {
  const [L1, L2, L3, L4, L5, L6, L7, L8, L9, L10, L11, L12, L13, L14] = L;
  const [q1v, q2v, q3v, q4v, q5v] = q;
  const d = new Array(14).fill(0);
  const S = 1.25;

  // коэффициент, ослабляющий убыль, когда показатель уже низкий
  // (при L≈0.15 убыль ~15% от полной, при L≈0.7 — почти полная)
  const soft = (x) => 0.12 + 0.88 * Math.max(0, Math.min(1, (x - 0.08) / 0.75));

  d[0]  = (S/L_STAR[0])  * (
    (f[0]*L2*L4 + f[1]*L5*L8) * (0.55 + 0.4*q1v)
    - soft(L1) * (f[2]*L11 + f[3]*Math.max(0, q3v) + 0.35*L1)
  );

  d[1]  = (S/L_STAR[1])  * (
    (f[6]*L3*L4 + f[7]*L10*L14) * (0.5 + 0.35*q5v)
    - soft(L2) * (f[8]*L11 + f[9]*Math.max(0, q2v) + 0.32*L2)
  );

  d[2]  = (S/L_STAR[2])  * (
    (f[12]*L7*L9 + f[13]*L14) * (0.5 + 0.3*q1v)
    - soft(L3) * (f[14]*Math.max(0, q2v) + f[15]*Math.max(0, q3v) + 0.3*L3)
  );

  d[3]  = (S/L_STAR[3])  * (
    (f[17]*L2*L5 + f[18]*L11) * (0.55 + 0.3*q5v)
    - soft(L4) * (f[19]*Math.max(0, q3v) + f[20]*Math.max(0, q4v) + 0.32*L4)
  );

  d[4]  = (S/L_STAR[4])  * (
    (f[22]*L4*L12 + f[23]*L13) * (0.5 + 0.35*q1v)
    - soft(L5) * (f[24]*Math.max(0, q3v) + f[25]*Math.max(0, q2v) + 0.33*L5)
  );

  d[5]  = (S/L_STAR[5])  * (
    (f[27]*L5*L10 + f[28]*L13) * (0.5 + 0.4*q4v)
    - soft(L6) * (f[29]*L11 + f[30]*Math.max(0, q3v) + 0.3*L6)
  );

  d[6]  = (S/L_STAR[6])  * (
    (f[32]*L9*L3 + f[33]*L2) * (0.5 + 0.3*q5v)
    - soft(L7) * (f[34]*Math.max(0, q2v) + f[35]*Math.max(0, q4v) + 0.3*L7)
  );

  d[7]  = (S/L_STAR[7])  * (
    (f[37]*L9*L10 + f[38]*L6) * (0.5 + 0.28*(q1v + q4v))
    - soft(L8) * (f[39]*Math.max(0, q3v) + f[40]*L11 + 0.32*L8)
  );

  d[8]  = (S/L_STAR[8])  * (
    (f[42]*L13*L7 + f[43]*L14) * (0.5 + 0.3*q5v)
    - soft(L9) * (f[44]*Math.max(0, q2v) + f[45]*Math.max(0, q3v) + 0.3*L9)
  );

  d[9]  = (S/L_STAR[9])  * (
    (f[47]*L8*L5 + f[48]*L14) * (0.55 + 0.28*q1v)
    - soft(L10) * (f[49]*Math.max(0, q4v) + f[50]*L11 + 0.32*L10)
  );

  d[10] = (S/L_STAR[10]) * (
    (f[52]*L3*L4 + f[53]*L2) * (0.55 + 0.35*q5v)
    - soft(L11) * (f[54]*Math.max(0, q1v) + f[55]*Math.max(0, q2v) + 0.33*L11)
  );

  d[11] = (S/L_STAR[11]) * (
    (f[57]*L5*L4 + f[58]*L6) * (0.5 + 0.3*q4v)
    - soft(L12) * (f[59]*Math.max(0, q3v) + f[60]*L11 + 0.32*L12)
  );

  d[12] = (S/L_STAR[12]) * (
    (f[62]*L10*L14 + f[63]*L9) * (0.5 + 0.3*q5v)
    - soft(L13) * (f[64]*Math.max(0, q3v) + f[65]*Math.max(0, q2v) + 0.3*L13)
  );

  d[13] = (S/L_STAR[13]) * (
    (f[67]*L7*L3 + f[68]*L2) * (0.5 + 0.3*q1v)
    - soft(L14) * (f[69]*Math.max(0, q4v) + f[70]*Math.max(0, q3v) + 0.32*L14)
  );

  return d;
}

/* ============ Метод Эйлера ============ */
export function solve(L0, qParams, tMax, dt) {
  const step = Math.min(dt, 0.01);
  const n = Math.floor(tMax / step) + 1;
  const t = new Array(n);
  const L = new Array(n);

  t[0] = 0;
  L[0] = [...L0];

  for (let i = 1; i < n; i++) {
    const tPrev = t[i - 1];

    const qRaw = [
      q1(tPrev, ...(qParams.q1 || [])),
      q2(tPrev, ...(qParams.q2 || [])),
      q3(tPrev, ...(qParams.q3 || [])),
      q4(tPrev, ...(qParams.q4 || [])),
      q5(tPrev, ...(qParams.q5 || []))
    ];
    const q = qRaw.map((v) => (Number.isFinite(v) ? v : 0));

    const dL = derivatives(L[i - 1], q, F);
    const next = new Array(14);
    for (let j = 0; j < 14; j++) {
      const stepVal = L[i - 1][j] + (Number.isFinite(dL[j]) ? dL[j] : 0) * step;
      next[j] = Math.min(1, Math.max(0, Number.isFinite(stepVal) ? stepVal : L[i - 1][j]));
    }
    L[i] = next;
    t[i] = Math.round(i * step * 1000) / 1000;
  }

  return { t, L, L_min: L_MIN, L_star: L_STAR };
}


/* ============ Решение ОДУ и построение формул / полиномов 2-й степени через функцию модели ============ */

const SUBSCRIPTS = ['₀','₁','₂','₃','₄','₅','₆','₇','₈','₉'];
export function toSubscript(num) {
  return String(num).split('').map(ch => SUBSCRIPTS[Number(ch)] ?? ch).join('');
}

export function formatLIndex(index1Based) {
  return `L${toSubscript(index1Based)}`;
}

/**
 * Вычисляет правую часть системы ОДУ dL/dt через функцию модели derivatives(L, q, F)
 * и возвращает детализированные формулы производной dL_i/dt в момент t = 0 и t = tMax.
 */
export function evaluateModelODE(L0, qParams, tMax = 1.0, dt = 0.01) {
  const solution = solve(L0, qParams, tMax, dt);
  const q0 = [
    q1(0, ...qParams.q1),
    q2(0, ...qParams.q2),
    q3(0, ...qParams.q3),
    q4(0, ...qParams.q4),
    q5(0, ...qParams.q5),
  ];
  const d0 = derivatives(L0, q0, F);

  const lastIdx = solution.L.length - 1;
  const tLast = solution.t[lastIdx];
  const LLast = solution.L[lastIdx];
  const qLast = [
    q1(tLast, ...qParams.q1),
    q2(tLast, ...qParams.q2),
    q3(tLast, ...qParams.q3),
    q4(tLast, ...qParams.q4),
    q5(tLast, ...qParams.q5),
  ];
  const dLast = derivatives(LLast, qLast, F);

  const polynomials = getSolvedPolynomials(solution);

  const odeEquations = L0.map((_, idx) => {
    const k = idx + 1;
    const sub = toSubscript(k);
    return {
      index: idx,
      code: `L${sub}`,
      odeExpr: `dL${sub}/dt = (1 / ${L_STAR[idx]}) · G${sub}(L, q(t)) − D${sub}(L, q(t))`,
      dLdt0: Number(d0[idx].toFixed(5)),
      dLdtEnd: Number(dLast[idx].toFixed(5)),
      poly: polynomials[idx],
    };
  });

  return {
    ...solution,
    q0,
    qLast,
    d0,
    dLast,
    polynomials,
    odeEquations,
  };
}

/* ============ Аппроксимация решения L_i(t) полиномом 2-й степени: a*t^2 + b*t + c ============ */
export function fitQuadraticPolynomial(tArr, yArr) {
  const n = Math.min(tArr.length, yArr.length);
  if (n === 0) return { a: 0, b: 0, c: 0 };
  if (n === 1) return { a: 0, b: 0, c: Number(yArr[0].toFixed(4)) };

  let s0 = n, s1 = 0, s2 = 0, s3 = 0, s4 = 0;
  let sy = 0, sty = 0, st2y = 0;

  for (let i = 0; i < n; i++) {
    const t = tArr[i];
    const y = yArr[i];
    const t2 = t * t;
    s1 += t;
    s2 += t2;
    s3 += t2 * t;
    s4 += t2 * t2;
    sy += y;
    sty += t * y;
    st2y += t2 * y;
  }

  const M = [
    [s0, s1, s2, sy],
    [s1, s2, s3, sty],
    [s2, s3, s4, st2y],
  ];

  for (let col = 0; col < 3; col++) {
    let pivot = col;
    for (let row = col + 1; row < 3; row++) {
      if (Math.abs(M[row][col]) > Math.abs(M[pivot][col])) {
        pivot = row;
      }
    }
    [M[col], M[pivot]] = [M[pivot], M[col]];
    const div = M[col][col];
    if (Math.abs(div) < 1e-12) continue;
    for (let j = col; j < 4; j++) M[col][j] /= div;
    for (let row = 0; row < 3; row++) {
      if (row === col) continue;
      const factor = M[row][col];
      for (let j = col; j < 4; j++) {
        M[row][j] -= factor * M[col][j];
      }
    }
  }

  return {
    c: Number(M[0][3].toFixed(4)),
    b: Number(M[1][3].toFixed(4)),
    a: Number(M[2][3].toFixed(4)),
  };
}

export function getSolvedPolynomials(solution) {
  const { t, L } = solution;
  if (!L || !L.length || !L[0]) return [];
  return L[0].map((_, j) => {
    const series = t.map((_, i) => L[i][j]);
    return fitQuadraticPolynomial(t, series);
  });
}