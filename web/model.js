// The same model as model.py, so the page can run it in the browser.
// `moves` are daily moves in percent. Variances below are of the moves times 100, as in model.py.

const WARMUP = 60; // skip the first days, before the volatility estimates settle
const FIRST_TEST_YEAR = 2010;

// --- GARCH(1,1) with Student's t errors ---

function logGamma(x) {
  const c = [76.18009172947146, -86.50532032941677, 24.01409824083091, -1.231739572450155, 0.1208650973866179e-2, -0.5395239384953e-5];
  let sum = 1.000000000190015;
  for (let i = 0; i < 6; i++) sum += c[i] / (x + 1 + i);
  return (x + 0.5) * Math.log(x + 5.5) - (x + 5.5) + Math.log(2.5066282746310005 * sum / x);
}

function startingVariance(squares) {
  let sum = 0, weights = 0;
  for (let i = 0, w = 1; i < 75; i++, w *= 0.94) { sum += w * squares[i]; weights += w; }
  return sum / weights;
}

/** The parameters under which the first `n` moves are most likely. */
function fit(squares, n) {
  const start = startingVariance(squares);
  let mean = 0;
  for (let i = 0; i < n; i++) mean += squares[i] / n;

  // Unbounded numbers in, valid parameters out.
  const unpack = ([a, b, c, d]) => {
    const persistence = 1 / (1 + Math.exp(-b)), alpha = persistence / (1 + Math.exp(-c));
    return { omega: mean * Math.exp(Math.max(a, -18.4)), alpha, beta: persistence - alpha, nu: Math.min(2.05 + Math.exp(d), 500) };
  };
  const unlikeliness = (x) => {
    const { omega, alpha, beta, nu } = unpack(x);
    let variance = omega + (alpha + beta) * start, logs = 0, tails = 0;
    for (let i = 0; i < n; i++) {
      logs += Math.log(variance);
      tails += Math.log(1 + squares[i] / (variance * (nu - 2)));
      variance = omega + alpha * squares[i] + beta * variance;
    }
    return (logs + (nu + 1) * tails) / 2 - n * (logGamma((nu + 1) / 2) - logGamma(nu / 2) - Math.log(Math.PI * (nu - 2)) / 2);
  };

  const logit = (p) => Math.log(p / (1 - p));
  let best = { f: Infinity };
  for (const persistence of [0.5, 0.7, 0.9, 0.98]) {
    for (const alpha of [0.01, 0.05, 0.1, 0.2]) {
      const x = [Math.log(1 - persistence), logit(persistence), logit(alpha / persistence), Math.log(6)];
      const f = unlikeliness(x);
      if (f < best.f) best = { x, f };
    }
  }
  let previous; // the search can stall, so start it again from where it stopped until that no longer helps
  do {
    previous = best.f;
    best = minimize(unlikeliness, best.x, 1);
  } while (previous - best.f > 1e-4);
  return unpack(best.x);
}

/** Nelder-Mead. */
function minimize(f, x0, step) {
  const point = (x) => ({ x, f: f(x) });
  const simplex = [point(x0), ...x0.map((_, i) => point(x0.map((v, j) => (i === j ? v + step : v))))];
  const size = x0.length;
  for (let round = 0; round < 400; round++) {
    simplex.sort((a, b) => a.f - b.f);
    const worst = simplex[size];
    if (worst.f - simplex[0].f < 1e-7) break;
    const center = x0.map((_, j) => simplex.slice(0, size).reduce((sum, p) => sum + p.x[j], 0) / size);
    const along = (t) => point(center.map((c, j) => c + t * (worst.x[j] - c)));
    let next = along(-1);
    if (next.f < simplex[0].f) {
      const further = along(-2);
      if (further.f < next.f) next = further;
    } else if (next.f >= simplex[size - 1].f) {
      next = along(next.f < worst.f ? -0.5 : 0.5);
      if (next.f >= worst.f) {
        for (let i = 1; i <= size; i++) simplex[i] = point(simplex[i].x.map((v, j) => (v + simplex[0].x[j]) / 2));
        continue;
      }
    }
    simplex[size] = next;
  }
  return simplex.sort((a, b) => a.f - b.f)[0];
}

// --- ranges ---

const square = (moves) => Float64Array.from(moves, (move) => (move * 100) ** 2);

/** Each day's variance for the day after it. */
function nextVariance(squares, { omega, alpha, beta }) {
  const result = new Float64Array(squares.length);
  let variance = startingVariance(squares);
  variance = omega + (alpha + beta) * variance;
  for (let i = 0; i < squares.length; i++) result[i] = variance = omega + alpha * squares[i] + beta * variance;
  return result;
}

/** Turns each day's variance for the next day into the volatility, in percent, of the total move over `days` days. */
function totalVolatility(variances, { omega, alpha, beta }, days) {
  let scale = 0, constant = 0; // total = scale * next day's variance + constant
  for (let k = 0, s = 1, c = 0; k < days; k++) {
    scale += s;
    constant += c;
    c = omega + (alpha + beta) * c;
    s *= alpha + beta;
  }
  return variances.map((variance) => Math.sqrt(scale * variance + constant) / 100);
}

/** Total move over the `days` days after each day. The last `days` days have none yet. */
function futureMoves(moves, days) {
  const result = new Float64Array(moves.length - days);
  for (let i = 0; i < result.length; i++) for (let k = 1; k <= days; k++) result[i] += moves[i + k];
  return result;
}

function quantile(sorted, q) {
  const at = (sorted.length - 1) * q, i = Math.floor(at);
  return i + 1 < sorted.length ? sorted[i] + (at - i) * (sorted[i + 1] - sorted[i]) : sorted[i];
}

/** How many times the volatility the range reaches down and up, from the days in `WARMUP` to `end`. */
function reach(future, volatility, end, confidence) {
  const past = new Float64Array(end - WARMUP);
  for (let i = 0; i < past.length; i++) past[i] = future[i + WARMUP] / volatility[i + WARMUP];
  past.sort();
  return [quantile(past, (1 - confidence) / 2), quantile(past, 1 - (1 - confidence) / 2)];
}

/** The range, in percent, for each of the next `maxDays` days. */
export function forecast(moves, maxDays, confidence) {
  const squares = square(moves);
  const params = fit(squares, squares.length);
  const variances = nextVariance(squares, params);
  return Array.from({ length: maxDays }, (_, k) => {
    const volatility = totalVolatility(variances, params, k + 1);
    const [low, high] = reach(futureMoves(moves, k + 1), volatility, moves.length - k - 1, confidence);
    const now = volatility[moves.length - 1];
    return { low: low * now, high: high * now };
  });
}

// --- how often ranges held ---

/** Shares of days since 2010 on which the range held, with the model refitted every January on earlier days. */
export function trackRecord(moves, years, days, confidence) {
  const squares = square(moves), future = futureMoves(moves, days), held = new Map();
  for (let year = FIRST_TEST_YEAR; year <= years[years.length - 1]; year++) {
    const start = years.indexOf(year), end = years.lastIndexOf(year) + 1;
    const params = fit(squares, start);
    const volatility = totalVolatility(nextVariance(squares.subarray(0, end), params), params, days);
    // Stop `days` days early: later outcomes were not known yet when the year began.
    const [low, high] = reach(future, volatility, start - days, confidence);
    for (let i = start; i < Math.min(end, future.length); i++) {
      held.set(i, low * volatility[i] <= future[i] && future[i] <= high * volatility[i]);
    }
  }

  // Calm, normal and volatile: thirds of all days, by how much the rate moved in the 20 days before.
  const recent = new Map();
  for (let i = years.indexOf(FIRST_TEST_YEAR); i < moves.length; i++) {
    const last = moves.slice(i - 19, i + 1), mean = last.reduce((a, b) => a + b) / 20;
    recent.set(i, last.reduce((sum, move) => sum + (move - mean) ** 2, 0));
  }
  const sorted = Float64Array.from(recent.values()).sort();
  const calm = quantile(sorted, 1 / 3), normal = quantile(sorted, 2 / 3);
  const share = (test) => {
    const chosen = [...held].filter(([i]) => test(i));
    return chosen.filter(([, ok]) => ok).length / chosen.length;
  };
  return {
    all: share(() => true),
    calm: share((i) => recent.get(i) <= calm),
    normal: share((i) => recent.get(i) > calm && recent.get(i) <= normal),
    volatile: share((i) => recent.get(i) > normal),
    years: [...new Set([...held.keys()].map((i) => years[i]))].map((year) => ({ year, held: share((i) => years[i] === year) })),
  };
}

// --- dates ---

/** The next `count` days on which the ECB publishes rates, after `date` (YYYY-MM-DD). */
export function nextTradingDays(date, count) {
  const result = [], day = new Date(`${date}T00:00Z`);
  while (result.length < count) {
    day.setUTCDate(day.getUTCDate() + 1);
    if (![0, 6].includes(day.getUTCDay()) && !isHoliday(day)) result.push(day.toISOString().slice(0, 10));
  }
  return result;
}

function isHoliday(day) {
  if (['01-01', '05-01', '12-25', '12-26'].includes(day.toISOString().slice(5, 10))) return true;
  const year = day.getUTCFullYear(); // Easter Sunday, by the anonymous Gregorian algorithm
  const a = year % 19, b = Math.floor(year / 100), c = year % 100;
  const d = (19 * a + b - Math.floor(b / 4) - Math.floor((b - Math.floor((b + 8) / 25) + 1) / 3) + 15) % 30;
  const e = (32 + 2 * (b % 4) + 2 * Math.floor(c / 4) - d - (c % 4)) % 7;
  const f = d + e - 7 * Math.floor((a + 11 * d + 22 * e) / 451) + 114;
  const easter = Date.UTC(year, Math.floor(f / 31) - 1, (f % 31) + 1);
  const offset = (day - easter) / 864e5;
  return offset === -2 || offset === 1; // Good Friday and Easter Monday
}
