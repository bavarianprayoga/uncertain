import { nextTradingDays } from './model.js';

const CURRENCIES = {
  AUD: 'Australian dollar', BRL: 'Brazilian real', CAD: 'Canadian dollar', CHF: 'Swiss franc', CNY: 'Chinese yuan',
  CZK: 'Czech koruna', DKK: 'Danish krone', EUR: 'Euro', GBP: 'British pound', HKD: 'Hong Kong dollar',
  HUF: 'Hungarian forint', IDR: 'Indonesian rupiah', ILS: 'Israeli shekel', INR: 'Indian rupee', JPY: 'Japanese yen',
  KRW: 'South Korean won', MXN: 'Mexican peso', MYR: 'Malaysian ringgit', NOK: 'Norwegian krone',
  NZD: 'New Zealand dollar', PHP: 'Philippine peso', PLN: 'Polish zloty', RON: 'Romanian leu', SEK: 'Swedish krona',
  SGD: 'Singapore dollar', THB: 'Thai baht', TRY: 'Turkish lira', USD: 'US dollar', ZAR: 'South African rand',
};
const TIME_FRAMES = { '1 day': 1, '1 week': 5, '2 weeks': 10, '1 month': 21 }; // in trading days
const CONFIDENCE = { '50%': 0.5, '80%': 0.8, '95%': 0.95 };
const FIRST_DAY = '2010-01-04';
const API = 'https://api.frankfurter.dev/v2/providers/ecb/rates.csv';
const MARGIN = { top: 28, bottom: 44 };

const $ = (id) => document.getElementById(id);
const stage = $('stage');
let euroRates; // { dates, columns: { USD: [...], ... } }, against the euro
let settings; // the pair, time frame and confidence on screen; a new object after every change
let day; // index of the forecast's day in settings.dates
let likely; // the newest range from the model: { settings, ranges }
let view; // the part of the chart on screen: days `from` to `to`, values `low` to `high`
let framed; // whether `view` was fitted around this day's own range yet
let amount = 1000;

// --- rates ---

async function loadSaved() {
  const [header, ...rows] = (await (await fetch('ecb_rates.csv')).text()).trim().split('\n').map((row) => row.split(','));
  const columns = {};
  header.slice(1).forEach((code, i) => { columns[code] = rows.map((row) => (row[i + 1] ? Number(row[i + 1]) : NaN)); });
  return { dates: rows.map((row) => row[0]), columns };
}

/** Adds the days published since the rates were saved. */
async function addNewRates({ dates, columns }) {
  const query = new URLSearchParams({ base: 'EUR', quotes: Object.keys(columns).join(), from: dates.at(-1) });
  const response = await fetch(`${API}?${query}`, { signal: AbortSignal.timeout(15000) });
  if (!response.ok) throw new Error(response.status);
  const known = dates.at(-1);
  for (const row of (await response.text()).trim().split('\n').slice(1)) {
    const [date, , quote, rate] = row.split(',');
    if (date <= known) continue;
    if (date !== dates.at(-1)) {
      dates.push(date);
      for (const column of Object.values(columns)) column.push(NaN);
    }
    columns[quote][dates.length - 1] = Number(rate);
  }
}

function pairRates(base, quote) {
  const one = euroRates.dates.map(() => 1);
  const from = euroRates.columns[base] ?? one, to = euroRates.columns[quote] ?? one;
  const dates = [], rates = [];
  euroRates.dates.forEach((date, i) => {
    const rate = to[i] / from[i];
    if (!Number.isNaN(rate)) { dates.push(date); rates.push(rate); }
  });
  return {
    dates, rates,
    moves: Float64Array.from(rates.slice(1), (rate, i) => 100 * Math.log(rate / rates[i])), // in percent
    years: Int16Array.from(dates.slice(1), (date) => date.slice(0, 4)),
  };
}

// --- the model, in the background ---

/** Runs one of the model's functions in a worker. If it's busy, only the newest request waits. */
function background(name, onResult) {
  const worker = new Worker('worker.js', { type: 'module' });
  let running, waiting;
  const send = (request) => {
    running = request;
    worker.postMessage({ name, args: request.args });
  };
  worker.onmessage = ({ data }) => {
    const done = running;
    running = null;
    if (waiting) send(waiting);
    waiting = null;
    if (done.settings === settings) onResult(data);
  };
  return (...args) => {
    const request = { args, settings };
    if (running) waiting = request;
    else send(request);
  };
}

const requestForecast = background('forecast', (ranges) => {
  likely = { settings, ranges };
  if (!framed) view = viewAround(day);
  framed = true;
  draw();
});

const requestRecord = background('trackRecord', (record) => {
  const percent = (share) => `${Math.round(share * 100)}%`;
  $('held').textContent = `${percent(settings.confidence)} ranges held ${percent(record.all)} of the time`;
  $('periods').textContent = `Calm ${percent(record.calm)}, Normal ${percent(record.normal)}, Volatile ${percent(record.volatile)}`;
  $('years').style.setProperty('--target', settings.confidence);
  $('years').replaceChildren(...record.years.map(({ year, held }) => {
    const item = document.createElement('li');
    item.title = `${year}: ${percent(held)}`;
    item.style.setProperty('--held', held);
    const label = document.createElement('span');
    label.textContent = year;
    item.append(label);
    return item;
  }));
  $('record').classList.remove('busy');
});

// --- what's on screen ---

function changeSettings() {
  const date = settings && day < settings.dates.length - 1 ? settings.dates[day] : null; // null: the latest day
  const base = $('base').value, quote = $('quote').value;
  settings = {
    ...pairRates(base, quote), base, quote,
    days: Number(document.querySelector('[name="days"]:checked').value),
    confidence: Number(document.querySelector('[name="confidence"]:checked').value),
  };
  settings.first = dayAt(FIRST_DAY);
  settings.last = settings.dates.length - 1;
  settings.allDates = [...settings.dates, ...nextTradingDays(settings.dates.at(-1), settings.days)];
  $('split').min = settings.first;
  $('split').max = settings.last;
  $('day').min = FIRST_DAY;
  $('day').max = settings.dates.at(-1);
  $('record').classList.add('busy');
  requestRecord(settings.moves, settings.years, settings.days, settings.confidence);
  goTo(date ? dayAt(date) : settings.last);
}

/** Index of the last day with a rate, up to and including `date`. */
const dayAt = (date) => settings.dates.findLastIndex((known) => known <= date);

function goTo(index) {
  day = index;
  view = viewAround(day);
  framed = false;
  showDay();
}

function showDay() {
  $('day').value = settings.dates[day];
  $('split').value = day;
  $('split').setAttribute('aria-valuetext', longDate(settings.dates[day]));
  requestForecast(settings.moves.slice(0, day), settings.days, settings.confidence);
  draw();
}

/** The latest day sits near the right edge. Older days sit in the middle, with what came next beside them. */
function viewAround(index) {
  const { days, last } = settings, width = 4 * days + 20;
  const to = Math.min(last + days, index + width / 2), from = to - width;
  const values = settings.rates.slice(from, to + 1);
  for (const range of rangeEnds()) values.push(range.low, range.high);
  const low = Math.min(...values), high = Math.max(...values), space = (high - low) * 0.06;
  return { from, to, low: low - space, high: high + space };
}

/** The range as rates. While you drag, the newest one is moved along until its replacement is ready. */
function rangeEnds() {
  if (likely?.settings !== settings) return [];
  const now = settings.rates[day];
  return likely.ranges.map(({ low, high }) => ({ low: now * Math.exp(low / 100), high: now * Math.exp(high / 100) }));
}

// --- drawing ---

const number = (value, digits = value >= 1000 ? 0 : value >= 1 ? 2 : 6) =>
  value.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits });
const formatDate = (options) => (date) => new Date(date).toLocaleDateString('en-GB', { ...options, timeZone: 'UTC' });
const longDate = formatDate({ day: 'numeric', month: 'long', year: 'numeric' });
const shortDate = formatDate({ day: 'numeric', month: 'short' });

/** Round values to label on an axis from `low` to `high`. */
function roundValues(low, high, count) {
  const rough = (high - low) / count, power = 10 ** Math.floor(Math.log10(rough));
  const step = power * [1, 2, 5, 10].find((n) => n * power >= rough);
  const values = [];
  for (let i = Math.ceil(low / step); i * step <= high; i++) values.push(i * step);
  return { values, digits: Math.max(0, -Math.floor(Math.log10(step) + 1e-9)) };
}

function draw() {
  const { rates, allDates, days, last, base, quote } = settings;
  const width = stage.clientWidth, height = stage.clientHeight, bottom = height - MARGIN.bottom;
  const ends = rangeEnds();

  // Dragging can move the range out of view, so make room for it.
  for (const { low, high } of ends) {
    view.low = Math.min(view.low, low);
    view.high = Math.max(view.high, high);
  }
  const { from, to } = view;
  const { values, digits } = roundValues(view.low * amount, view.high * amount, height / 70);
  const labels = values.map((value) => number(value, digits));
  const left = Math.max(...labels.map((label) => label.length)) * 8 + 10;
  const x = (index) => left + ((index - from) / (to - from)) * (width - left);
  const y = (rate) => bottom - ((rate - view.low) / (view.high - view.low)) * (bottom - MARGIN.top);
  view.dayAtPixel = (pixel) => Math.round(from + ((pixel - left) / (width - left)) * (to - from));

  const line = (start, end) => {
    let path = '';
    for (let i = Math.max(0, start); i <= end; i++) path += `${path ? 'L' : 'M'}${x(i).toFixed(1)} ${y(rates[i]).toFixed(1)}`;
    return path;
  };
  const edge = (side) => ends.map((range, k) => `L${x(day + k + 1).toFixed(1)} ${y(range[side]).toFixed(1)}`);
  const every = Math.ceil(80 / ((width - left) / (to - from)));
  const dates = [];
  for (let i = Math.ceil(from / every) * every; i <= to; i += every) {
    if (x(i) > left + 20 && x(i) < width - 20) dates.push(`<text x="${x(i)}" y="${height - 4}" text-anchor="middle">${shortDate(allDates[i])}</text>`);
  }
  const split = x(day), now = rates[day], end = day + days, known = end <= last;

  $('chart').innerHTML = `
    ${values.map((value, i) => `<path class="grid" d="M${left} ${y(value / amount)}H${width}"/><text x="${left - 10}" y="${y(value / amount) + 4}" text-anchor="end">${labels[i]}</text>`).join('')}
    ${dates.join('')}
    <path class="likely" d="M${split} ${y(now)}${edge('low').join('')}${edge('high').reverse().join('')}Z"/>
    <path class="before" d="${line(Math.ceil(from), day)}"/>
    <path class="after" d="${line(day, Math.min(to, last))}"/>
    ${known ? `<circle class="end" cx="${x(end)}" cy="${y(rates[end])}" r="6"/>` : ''}
    <circle class="now" cx="${split}" cy="${y(now)}" r="6"/>
    <text class="day" x="${split}" y="16" text-anchor="${split > width / 2 ? 'end' : 'start'}">${longDate(allDates[day])}: <tspan>${number(now * amount)}</tspan></text>`;
  Object.assign($('handle').style, { left: `${split}px`, top: `${MARGIN.top - 6}px`, height: `${bottom - MARGIN.top + 6}px` });
  $('handle').hidden = false;

  if (!ends.length) return;
  const { low, high } = ends.at(-1);
  $('range').textContent = `${number(low * amount)} to ${number(high * amount)} ${quote}`;
  const result = known ? `: ${number(rates[end] * amount)}, ${low <= rates[end] && rates[end] <= high ? 'inside' : 'outside'} the range` : '';
  $('outcome').textContent = `${amount.toLocaleString('en-US')} ${base} on ${longDate(allDates[end])}${result}`;
}

/** Slides the chart to put the day back where there's room to drag. */
function slideTo(target) {
  const moving = view, start = { ...view }, began = performance.now();
  const time = matchMedia('(prefers-reduced-motion: reduce)').matches ? 1 : 400;
  const frame = (now) => {
    if (view !== moving || dragging) return;
    const t = 1 - (1 - Math.min((now - began) / time, 1)) ** 3;
    for (const key of ['from', 'to', 'low', 'high']) view[key] = start[key] + (target[key] - start[key]) * t;
    draw();
    if (t < 1) requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}

// --- dragging ---

let dragging = false;

function dragTo(event) {
  const { first, last, days } = settings;
  const index = view.dayAtPixel(event.clientX - stage.getBoundingClientRect().left);
  const next = Math.max(first, Math.ceil(view.from), Math.min(index, last, Math.floor(view.to) - days));
  if (next === day) return;
  day = next;
  showDay();
}

stage.addEventListener('pointerdown', (event) => {
  if (!settings || event.button) return;
  dragging = true;
  stage.setPointerCapture(event.pointerId);
  dragTo(event);
});
stage.addEventListener('pointermove', (event) => { if (dragging) dragTo(event); });
for (const type of ['pointerup', 'pointercancel']) {
  stage.addEventListener(type, () => {
    if (!dragging) return;
    dragging = false;
    const { from, to } = view, { last, days } = settings;
    const edge = (to - from) / 8;
    if (day - from < edge || (to < last + days && to - days - day < edge)) slideTo(viewAround(day));
  });
}

$('split').addEventListener('input', ({ target }) => { // with the arrow keys
  day = Number(target.value);
  if (day <= view.from || day + settings.days > view.to) view = viewAround(day);
  showDay();
});

// --- controls ---

for (const id of ['base', 'quote']) {
  $(id).append(...Object.entries(CURRENCIES).map(([code, name]) => new Option(`${code} - ${name}`, code)));
}
$('base').value = 'EUR';
$('quote').value = 'USD';

function addChoices(id, choices, chosen) {
  for (const [name, value] of Object.entries(choices)) {
    const label = document.createElement('label'), input = document.createElement('input'), text = document.createElement('span');
    Object.assign(input, { type: 'radio', name: id, value, checked: name === chosen });
    text.textContent = name;
    label.append(input, text);
    $(id).append(label);
  }
  $(id).addEventListener('change', changeSettings);
}
addChoices('days', TIME_FRAMES, '2 weeks');
addChoices('confidence', CONFIDENCE, '80%');

for (const [id, other] of [['base', 'quote'], ['quote', 'base']]) {
  $(id).addEventListener('change', () => {
    if ($(id).value === $(other).value) $(other).value = settings[id]; // picking the same currency twice swaps them
    changeSettings();
  });
}
$('amount').addEventListener('input', ({ target }) => {
  if (!(target.value > 0)) return;
  amount = Number(target.value);
  draw();
});
$('day').addEventListener('change', ({ target }) => { if (target.value && target.validity.valid) goTo(dayAt(target.value)); });
$('random').addEventListener('click', () => {
  goTo(settings.first + Math.floor(Math.random() * (settings.last - settings.first + 1)));
});
$('latest').addEventListener('click', () => goTo(settings.last));

$('guide-open').addEventListener('click', () => {
  $('guide').showModal();
  $('guide').scrollTop = 0;
});
$('guide-close').addEventListener('click', () => $('guide').close());
$('guide').addEventListener('click', ({ target }) => { if (target === $('guide')) $('guide').close(); }); // outside the box

euroRates = await loadSaved();
changeSettings();
new ResizeObserver(draw).observe(stage);
try {
  const saved = euroRates.dates.length;
  await addNewRates(euroRates);
  if (euroRates.dates.length > saved) changeSettings();
} catch {
  $('offline').textContent = `Offline: rates up to ${longDate(euroRates.dates.at(-1))}`;
  $('offline').hidden = false;
}
