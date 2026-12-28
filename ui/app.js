const $ = id => document.getElementById(id);

// ---------- saved state ----------
const MODES = Object.keys(ICONS).filter(name => name !== 'Settings');
const same = (...names) => Object.fromEntries(names.map(name => [name, name]));
// [label, default, {saved value: what its button says}, the mode it belongs to]
const SETTINGS = {
  io: ['Input and output', 'MathI/MathO', same('MathI/MathO', 'MathI/DecimalO', 'LineI/LineO', 'LineI/DecimalO')],
  angle: ['Angle unit', 'Deg', same('Deg', 'Rad', 'Gra')],
  number: ['Number format', 'Norm 1', same('Norm 1', 'Norm 2', 'Fix', 'Sci')], // Fix and Sci are saved with their digits, as in Fix 2
  fraction: ['Fraction result', 'd/c', { 'ab/c': 'a b/c', 'd/c': 'd/c' }],
  complex: ['Complex result', 'a+bi', { 'a+bi': '$a+bi', 'r∠θ': '$r\\angle\\theta' }],
  decimalMark: ['Decimal mark in answers', 'Dot', { Dot: '1.5', Comma: '1,5' }],
  separator: ['Thousands separator', 'Off', { Off: '1000', On: '1,000' }],
  engineer: ['Engineering symbols', 'Off', same('Off', 'On')],
  frequency: ['Frequency column', 'Off', same('Off', 'On'), 'Statistics'],
  autoCalc: ['Auto recalculate', 'On', same('Off', 'On'), 'Spreadsheet'],
  showCell: ['Edit box shows', 'Formula', { Formula: '=A1', Value: '12.1' }, 'Spreadsheet'],
  complexRoots: ['Complex roots', 'On', same('Off', 'On'), 'Equation'],
  tableFunctions: ['Functions', 'f(x), g(x)', { 'f(x)': '$f(x)', 'f(x), g(x)': '$f(x),\\,g(x)' }, 'Table'],
};
const defaults = () => ({
  mode: 'Calculate', settings: Object.fromEntries(Object.entries(SETTINGS).map(([k, [, value]]) => [k, value])),
  memory: {}, tape: {}, forms: {},
});
let state = { ...defaults(), ...JSON.parse(localStorage.calculator || '{}') };
state.settings = { ...defaults().settings, ...state.settings };
let undo = null; // the saved state from before AC, until something else changes
const save = () => { undo = null; localStorage.calculator = JSON.stringify(state); };
const set = name => state.settings[name];
function form(initial) {
  const f = state.forms[state.mode] ??= {};
  for (const name in initial) f[name] ??= initial[name];
  return f;
}
const isBase = () => state.mode === 'Base-N';
const isLine = () => isBase() || set('io').startsWith('Line');
const base = () => form({}).base ?? 'DEC';
const mathMode = () => (state.mode === 'Complex' ? 'complex' : 'calculate');
const isWorksheet = () => ['Calculate', 'Complex', 'Base-N', 'Matrix', 'Vector'].includes(state.mode);

// ---------- helpers ----------
function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  for (const name in props) if (name.includes('-') && props[name] != null) node.setAttribute(name, props[name]);
  node.append(...children.flat(Infinity).filter(c => c != null && c !== false));
  return node;
}
function tex(latex, tag = 'span', props = {}) {
  let expanded = latex.replace(/\\([A-Za-z]+)/g, (all, name) => MACROS[name] ?? all);
  if (latex.includes('\\frac')) expanded = expanded.replaceAll('\\\\', '\\\\[.5em]'); // room for fractions in a matrix
  return el(tag, { ...props, innerHTML: MathLive.convertLatexToMarkup(expanded) });
}
const face = text => (text[0] === '$' ? tex(text.slice(1)) : text);
const svg = (box, path) => el('span', { innerHTML: `<svg viewBox="0 0 ${box}" aria-hidden="true">${path}</svg>` }).firstChild;
const icon = name => el('span', { className: 'ic' }, ICONS[name][0] === '$' ? face(ICONS[name]) : svg('24 24', `<path d="${ICONS[name]}"/>`));
// The window is WebKitGTK on Linux and pywebview elsewhere. On a Mac window.webkit exists too, but without calc
async function send(request) {
  if (window.webkit?.messageHandlers.calc) return webkit.messageHandlers.calc.postMessage(request);
  if (!window.pywebview?.api?.calc) await new Promise(ready => addEventListener('pywebviewready', ready, { once: true }));
  return pywebview.api.calc(request);
}
async function ask(op, request = {}) {
  const [format, digits] = set('number').split(' ');
  const setup = { ...state.settings, format, digits, engineer: set('engineer') === 'On',
    separator: set('separator') === 'On', frequency: set('frequency') === 'On' };
  return JSON.parse(await send(JSON.stringify({ op, setup, memory: state.memory, ...request })));
}

// ---------- answers: one is always selected, and the command keys work on it ----------
let selected = null;
function select(answer) {
  selected?.node.classList.remove('selected');
  selected = answer;
  answer?.node.classList.add('selected');
}
function answerButton(reply, record = {}) {
  const node = tex(reply.latex, reply.value ? 'button' : 'span', { className: 'out' });
  const answer = { node, value: reply.value, latex: reply.latex, view: 'std', shift: 0, record };
  if (reply.value) node.onclick = () => select(answer);
  return answer;
}
async function show(view, shift = 0) {
  if (!selected) return;
  const reply = await ask('reformat', { value: selected.value, view, shift });
  if (reply.error) return complain(reply.error);
  Object.assign(selected, { view, shift, latex: reply.latex });
  selected.record.latex = reply.latex;
  selected.node.replaceChildren(...tex(reply.latex).childNodes);
  save();
}
const toggle = view => async () => {
  const before = selected?.latex;
  await show(selected?.view === view ? 'std' : view);
  // Pressing S⇔D on something already in decimals should go the other way
  if (selected && view === 'decimal' && selected.latex === before) await show('exact');
};
const clearMessage = () => { $('screen').querySelector('.passing')?.remove(); ENTRY.classList.remove('wrong'); };
const errorText = message => message.replace('ERROR', 'error');
function complain(message) {
  clearMessage();
  const box = el('span', { className: 'msg passing', role: 'alert', textContent: errorText(message) });
  if (!ENTRY.isConnected) return $('status').querySelector('.space').after(box);
  ENTRY.append(box);
  ENTRY.classList.add('wrong');
}
async function addToMemory(sign) {
  if (!selected) return;
  const reply = await ask('calculate', { mode: mathMode(), text: `M${sign}(Ans)`, memory: { ...state.memory, Ans: selected.value } });
  if (reply.error) return complain(reply.error);
  state.memory.M = reply.answers[0].value;
  save(); drawStatus();
}

// ---------- typing ----------
// The editor writes x^2 for a one-character power; x^{2} leaves no doubt where it ends
const braced = text => text.replace(/([\^_])([^{\\])/g, '$1{$2}');
const LOG = el('div', { className: 'log', 'aria-live': 'polite' }), ENTRY = el('div', { className: 'entry' });
let entry = null;  // the worksheet's own field
let target = null; // where the keys type
function mathField(value, onChange, onEnter) {
  const field = new MathfieldElement();
  field.value = value || '';
  field.addEventListener('mount', () => {
    Object.assign(field, { macros: { ...field.macros, ...MACROS }, inlineShortcuts: TYPED, menuItems: [],
      mathVirtualKeyboardPolicy: 'manual', smartFence: true, smartSuperscript: false, popoverPolicy: 'off' });
  }, { once: true });
  field.addEventListener('input', () => onChange(braced(field.value)));
  field.addEventListener('keydown', event => {
    if (event.key === 'Enter') { event.preventDefault(); event.stopPropagation(); onEnter(event); }
  }, { capture: true });
  return field;
}
function lineField(value, onChange, onEnter) {
  const field = el('input', { className: 'line', value: value || '', spellcheck: false, autocomplete: 'off' });
  field.oninput = () => onChange(field.value);
  field.onkeydown = event => { if (event.key === 'Enter') onEnter(event); };
  return field;
}
const inputField = (...args) => (isLine() ? lineField : mathField)(...args);

function press([, math, line]) {
  if (!target?.isConnected) return;
  target.focus();
  if (target.tagName === 'MATH-FIELD') target.insert(math, { selectionMode: 'placeholder', focus: true });
  else if (line) {
    const start = state.mode === 'Spreadsheet' && !target.value ? '=' : '';
    target.setRangeText(start + line, target.selectionStart, target.selectionEnd, 'end');
  }
  target.dispatchEvent(new Event('input', { bubbles: true }));
}

let replay = 0;
function openEntry() {
  const mode = state.mode;
  const field = entry = inputField(form({}).draft, text => { form({}).draft = text; save(); }, event => equals(event.shiftKey));
  field.ariaLabel = 'Calculation';
  const back = step => {
    const past = (state.tape[mode] || []).filter(sum => sum.line === isLine());
    const next = Math.min(past.length, Math.max(0, replay + step));
    if (next === replay) return;
    replay = next;
    if (replay) return reuse(past[past.length - replay]);
    field.value = '';
    clearMessage();
  };
  field.addEventListener('move-out', e => {
    if (e.detail.direction === 'upward') { e.preventDefault(); back(1); }
    if (e.detail.direction === 'downward') { e.preventDefault(); back(-1); }
  });
  if (isLine()) field.addEventListener('keydown', e => {
    if (e.key === 'ArrowUp') { e.preventDefault(); back(1); }
    if (e.key === 'ArrowDown') { e.preventDefault(); back(-1); }
  });
  ENTRY.classList.remove('wrong');
  ENTRY.replaceChildren(field);
  target = field;
  requestAnimationFrame(() => field.focus());
}
function reuse(sum) {
  clearMessage();
  entry.value = form({}).draft = sum.text;
  if (sum.base && sum.base !== base()) setBase(sum.base);
  save();
}
function setBase(name) {
  form({}).base = name;
  save(); drawDeck(); drawTape();
}
const entryText = () => (isLine() ? entry.value : braced(entry.value)).trim();

// The = key
function equals(decimal) {
  if (!ENTRY.isConnected) return work?.();
  if (entryText()) run(entryText(), decimal ? 'decimal' : 'std');
}
async function calculate(text, view, memory) {
  if (!isBase()) return ask('calculate', { text, view, line: isLine(), mode: state.mode.toLowerCase(), memory: { ...state.memory, ...memory }, matrices: matrices() });
  const reply = await ask('base_n', { text, base: base() });
  return reply.error ? reply : { answers: [{ value: reply.bases.DEC, bases: reply.bases }] };
}
async function run(text, view = 'std', memory = {}) {
  const mode = state.mode, tape = (state.tape[mode] ??= []), sum = { text, line: isLine(), base: isBase() ? base() : undefined };
  const reply = await calculate(text, view, memory);
  replay = 0;
  if (reply.error) {
    if (state.mode === mode) complain(reply.error);
    return;
  }
  for (const answer of reply.answers) {
    const [previous, isArray] = [state.memory.Ans, answer.value?.startsWith('Matrix')];
    if (isArray) state.memory[mode === 'Vector' ? 'VctAns' : 'MatAns'] = answer.value;
    else if (answer.value) Object.assign(state.memory, { PreAns: previous ?? '0', Ans: answer.value });
    Object.assign(state.memory, answer.store);
  }
  tape.push({ ...sum, answers: reply.answers });
  tape.splice(0, tape.length - 100);
  (state.forms[mode] ??= {}).draft = '';
  save();
  if (state.mode !== mode) return;
  clearMessage();
  entry.value = '';
  drawTape();
}

// Base-N answers follow whichever base is held down
const inBase = bases => `\\text{${bases[base()]}}_{${{ DEC: 10, HEX: 16, BIN: 2, OCT: 8 }[base()]}}`;
function drawTape() {
  select(null);
  LOG.replaceChildren(...(state.tape[state.mode] || []).map(sum => {
    const asked = el('button', { className: 'in', title: 'Use this again', onclick: () => {
      if (sum.line !== isLine()) return complain('This was typed with a different input setting');
      reuse(sum);
      entry.focus();
    } }, sum.line ? sum.text : tex(sum.text));
    return el('div', { className: 'e' }, asked, sum.answers.map(a => {
      const answer = answerButton(a.bases ? { ...a, latex: inBase(a.bases) } : a, a);
      if (a.value) select(answer);
      return [answer.node, a.note && el('p', { className: 'note', textContent: a.note })];
    }));
  }));
  LOG.scrollTop = LOG.scrollHeight;
}

// ---------- small form pieces ----------
function cell(label, value, onChange, props = {}) {
  const input = el('input', { value: value ?? '', spellcheck: false, autocomplete: 'off', 'aria-label': label, ...props,
    className: `cell ${props.className ?? 'f'}` });
  input.oninput = () => { onChange(input.value); save(); };
  return input;
}
function choice(label, options, value, onChange, after = draw) {
  const box = el('select', { 'aria-label': label }, options.map(o => el('option', { textContent: o, value: o })));
  box.value = value;
  box.onchange = () => { onChange(box.value); save(); after(); };
  return el('span', { className: 'pick' }, box, svg('10 6', '<path d="M1 1l4 4 4-4"/>'));
}
// Buttons with one held down. Options are a list, or {saved value: what the button says}
function seg(label, options, value, onChange, look = '') {
  const pairs = Array.isArray(options) ? options.map(o => [o, o]) : Object.entries(options);
  return el('div', { className: `seg ${look}`, role: 'group', 'aria-label': label }, pairs.map(([saved, shown]) =>
    el('button', { 'aria-pressed': String(saved === String(value)), onclick: () => {
      onChange(saved); save(); draw();
      if (page) $('page').querySelector(`[aria-label="${label}"] [aria-pressed=true]`).focus();
    } }, face(shown))));
}
const equation = (...parts) => el('div', { className: 'eq' }, parts);
const term = (...parts) => el('span', { className: 'term' }, parts);
const resize = (old, rows, cols) => Array.from({ length: rows }, (_, r) => Array.from({ length: cols }, (_, c) => old?.[r]?.[c] ?? ''));
const bar = (...parts) => el('div', { className: 'bar' }, parts);
const pane = (...parts) => el('div', { className: 'pane' }, parts);
const split = (look, left, right) => $('view').append(el('div', { className: `split ${look}` }, left, right));

let work = null; // what = does in the current form
$('view').addEventListener('keydown', event => {
  const input = event.target;
  if (!input.matches('input.cell')) return;
  const inputs = [...$('view').querySelectorAll('input.cell')];
  const { row, col } = input.dataset;
  const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
  if (step && row != null) {
    const next = inputs.find(i => +i.dataset.row === +row + step && i.dataset.col === col);
    if (next) { event.preventDefault(); next.focus(); next.select(); }
  } else if (event.key === 'Enter') {
    // Enter moves to the next empty box and the last Enter works out the answer
    const next = inputs[inputs.indexOf(input) + 1];
    if (next && !event.ctrlKey && !next.value) { next.focus(); next.select(); } else if (ENTRY.isConnected) entry.focus(); else work?.();
  }
});

const errorRow = message => el('div', { className: 'r msg', role: 'alert', textContent: errorText(message) });
const messageRow = message => el('div', { className: 'r message' }, el('span', { textContent: message }));
// Shows rows of answers and selects the first
function results(reply, box, look = '') {
  select(null);
  if (reply.error) return box.replaceChildren(errorRow(reply.error));
  const list = rows => el('div', { className: look }, rows.map(row => {
    const answer = answerButton(row);
    if (!selected && row.value) select(answer);
    return el('div', { className: 'r' }, tex(row.label), answer.node);
  }));
  box.replaceChildren(...[reply.message && messageRow(reply.message), reply.fit && list(reply.fit), list(reply.rows ?? [])].filter(Boolean));
  if (selected) state.memory.Ans = selected.value;
  save();
}
function solver(op, request) {
  const box = pane();
  work = async () => results(await ask(op, request()), box);
  return box;
}

// ---------- modes ----------
const arrayMode = kind => () => {
  const f = form({}), isMatrix = kind === 'Mat';
  f.which ??= 'A'; f.arrays ??= {};
  const shape = f.arrays[f.which] ??= resize(null, isMatrix ? 2 : 3, isMatrix ? 2 : 1), name = kind + f.which;
  const change = (rows, cols) => { f.arrays[f.which] = resize(shape, rows, cols); };
  const size = (label, value, onChange) => choice(label, ['1', '2', '3', '4'], String(value), v => onChange(+v));
  split('reg', pane(
    bar(seg(isMatrix ? 'Matrix' : 'Vector', [...'ABCD'].map(l => kind + l), name, v => { f.which = v.slice(-1); }, 'fill')),
    el('div', { className: 'work' },
      isMatrix ? el('div', { className: 'size' }, size('Rows', shape.length, n => change(n, shape[0].length)), '×',
        size('Columns', shape[0].length, n => change(shape.length, n)))
        : seg('Dimensions', { 2: '$2', 3: '$3' }, shape.length, n => change(+n, 1)),
      el('div', { className: 'mx', style: `grid-template-columns: repeat(${shape[0].length}, auto)` }, shape.map((row, r) => row.map((value, c) =>
        cell(`${name} row ${r + 1} column ${c + 1}`, value, v => { shape[r][c] = v; }, { 'data-row': r, 'data-col': c })))))),
  pane(LOG, ENTRY));
};
function matrices() {
  const out = {};
  for (const [mode, kind] of [['Matrix', 'Mat'], ['Vector', 'Vct']])
    for (const [letter, rows] of Object.entries(state.forms[mode]?.arrays || {}))
      if (rows.flat().some(v => v)) out[kind + letter] = rows;
  return out;
}

const power = n => (n ? 'x' + (n > 1 ? `^${n}` : '') : '');
const DEGREE = { 2: '$x^2', 3: '$x^3', 4: '$x^4' };
// Boxes for the coefficients of a polynomial, ending in something like = 0
function polynomial(f, end) {
  f.coefs = resize([f.coefs[0] || []], 1, f.size + 1);
  return equation(f.coefs[0].map((value, i) => term(cell('abcde'[i], value, v => { f.coefs[0][i] = v; }),
    tex(power(f.size - i) + (i < f.size ? '+' : end)))));
}

// Small pictures of each distribution, with what it works out filled in
const height = x => 31 - 28 * Math.exp(-(((x - 38) / 11) ** 2) / 2);
const curve = (from, to) => Array.from({ length: 25 }, (_, i) => from + (to - from) * i / 24).map(x => `${x},${height(x).toFixed(1)}`).join(' ');
const sketch = shapes => svg('76 34', shapes + '<path d="M1 31h74"/>');
const bell = (from, to, mark = '') => sketch(`<polygon class="full" points="${from},31 ${curve(from, to)} ${to},31"/><polyline points="${curve(2, 74)}"/>${mark}`);
const bars = (heights, full) => sketch(heights.map((h, i) =>
  `<rect ${full(i) ? 'class="full"' : ''} x="${1.4 + 8.4 * i}" y="${31 - h}" width="6" height="${h}"/>`).join(''));
const BINOMIAL = [.4, 3.2, 11.2, 22.4, 28, 22.4, 11.2, 3.2, .4], POISSON = [11.6, 25.5, 28, 20.5, 11.3, 5, 1.8, .6];
// type: [button, picture, lines of boxes]
const DISTRIBUTIONS = {
  Normal: {
    'Normal PD': ['PD', () => bell(48, 48, `<path d="M48 31V${height(48)}"/><circle class="full" cx="48" cy="${height(48)}" r="2.6"/>`), [['μ', 'σ'], ['x']]],
    'Normal CD': ['CD', () => bell(30, 49), [['μ', 'σ'], ['Lower', 'Upper']]],
    'Inverse Normal': ['Inverse', () => bell(2, 46, `<path stroke-width="2.5" d="M46 33V${height(46)}"/>`), [['μ', 'σ'], ['Area']]],
  },
  Binomial: {
    'Binomial PD': ['PD', () => bars(BINOMIAL, i => i === 5), [['N', 'p'], ['x']]],
    'Binomial CD': ['CD', () => bars(BINOMIAL, i => i <= 5), [['N', 'p'], ['x']]],
    'Binomial critical region': ['Critical region', () => bars(BINOMIAL, i => i < 2 || i > 6), [['N', 'p'], ['α']]],
  },
  Poisson: {
    'Poisson PD': ['PD', () => bars(POISSON, i => i === 3), [['λ'], ['x']]],
    'Poisson CD': ['CD', () => bars(POISSON, i => i <= 3), [['λ'], ['x']]],
  },
};

const SCREENS = {
  Matrix: arrayMode('Mat'),
  Vector: arrayMode('Vct'),

  Statistics() {
    const f = form({ type: '1-Variable', data: [], estimate: '' });
    const two = f.type !== '1-Variable', freq = set('frequency') === 'On';
    f.data = resize(f.data, Math.max(13, f.data.length), 3);
    const heads = ['$x', '$y', 'Freq'], used = [0, ...(two ? [1] : []), ...(freq ? [2] : [])];
    const body = el('tbody');
    const addRow = r => body.append(el('tr', {}, el('th', { textContent: r + 1 }), used.map(c => el('td', {},
      cell(`${['x', 'y', 'Freq'][c]} ${r + 1}`, f.data[r][c], v => {
        f.data[r][c] = v;
        if (r === f.data.length - 1 && r < 159) { f.data.push(['', '', '']); addRow(r + 1); }
      }, { className: '', 'data-row': r, 'data-col': c })))));
    f.data.forEach((_, r) => addRow(r));

    // Standardising (t) and estimating (x̂, ŷ) sit in a line of their own next to the box they start from
    const box = el('div'), found = el('span', { className: 'found' });
    const start = cell(two ? 'Estimate from' : 'x to standardise', f.estimate, v => { f.estimate = v; });
    const line = el('div', { className: 'work estimate' }, two ? equation(el('span', { className: 'step', textContent: 'Estimate from' }), start, found)
      : equation(tex('t='), el('span', { className: 'frac' }, el('span', {}, start, tex('-\\bar{x}')), tex('\\sigma_x')), found));
    const isExtra = row => /^(t|P\(t\)|\\hat.*)$/.test(row.label);
    work = async () => {
      const reply = await ask('statistics', f), all = [...reply.fit ?? [], ...reply.rows ?? []];
      results({ ...reply, fit: reply.fit?.filter(r => !isExtra(r)), rows: reply.rows?.filter(r => !isExtra(r)) }, box, 'rs');
      found.replaceChildren(...all.filter(isExtra).map(row => term(tex(row.label === 't' ? '=' : row.label + '='), answerButton(row).node)));
    };
    split('half stats', pane(
      bar(choice('Calculation', ['1-Variable', 'y=a+bx', 'y=a+bx+cx²', 'y=a+b ln x', 'y=ae^(bx)', 'y=ab^x', 'y=ax^b', 'y=a+b/x'],
        f.type, v => { f.type = v; }),
      el('button', { className: 'btn', textContent: 'Freq', 'aria-pressed': String(freq),
        onclick: () => { state.settings.frequency = freq ? 'Off' : 'On'; save(); draw(); } })),
      el('table', { className: 't data' }, el('thead', {}, el('tr', {}, el('th'), used.map(c => el('th', { className: c === 2 ? 'word' : '' }, face(heads[c]))))), body)),
    pane(two ? [line, box] : [box, line]));
  },

  Distribution() {
    const f = form({ type: 'Normal CD', values: { σ: '1', μ: '0' }, tail: 'Left' });
    const [, , lines] = Object.values(DISTRIBUTIONS).find(types => f.type in types)[f.type], names = lines.flat();
    const isCount = /Binomial|Poisson/.test(f.type);
    const before = {
      Lower: '', Upper: '\\le X\\le', x: !isCount ? 'x=' : f.type.endsWith('CD') ? 'X\\le' : 'X=',
      Area: { Left: 'P(X<x)=', Right: 'P(X>x)=', Centre: 'P(x_1<X<x_2)=' }[f.tail],
      μ: '\\mu=', σ: '\\sigma=', α: '\\alpha=', λ: '\\lambda=', N: 'N=', p: 'p=',
    };
    const hint = { Lower: '−∞', Upper: '∞' };
    const right = solver('distribution', () => ({ type: f.type, tail: f.tail,
      fields: Object.fromEntries(names.map(n => [n, f.values[n] ?? ''])) }));
    split('half', pane(
      Object.entries(DISTRIBUTIONS).map(([family, types]) => el('div', { className: 'fam' }, el('span', { textContent: family }),
        Object.entries(types).map(([type, [label, picture]]) => el('button', { className: 'dt', 'aria-pressed': String(type === f.type),
          onclick: () => { f.type = type; save(); draw(); } }, picture(), label)))),
      el('div', { className: 'work' }, lines.map(line => equation(line.map(n => term(before[n] && tex(before[n]),
        cell(n, f.values[n], v => { f.values[n] = v; }, { placeholder: hint[n] ?? '', title: n === 'x' ? 'Separate several values with commas' : '',
          className: n === 'x' && isCount ? 'f wide' : 'f' }))))),
      f.type === 'Inverse Normal' && el('div', {}, seg('Tail', ['Left', 'Right', 'Centre'], f.tail, v => { f.tail = v; })))), right);
  },

  Spreadsheet() {
    const f = form({ cells: {}, at: 'A1', fill: '' }), COLS = [...'ABCDE'], ROWS = Array.from({ length: 45 }, (_, i) => i + 1);
    const shown = {}, inputs = {}, heads = {};
    const at = el('span', { className: 'at' }), formula = el('span', { className: 'formula' });
    const write = (name, text) => { if (text) f.cells[name] = text; else delete f.cells[name]; save(); };
    const recalculate = () => { if (set('autoCalc') === 'On') work(); };
    const edit = el('input', { className: 'f code', spellcheck: false, 'aria-label': 'Formula', onchange: recalculate,
      oninput: () => { write(f.at, edit.value); inputs[f.at].value = edit.value; },
      onkeydown: e => { if (e.key === 'Enter') { inputs[f.at].focus(); work(); } } });
    formula.append(edit);
    // The line above the sheet, and the range its formula uses
    const describe = () => {
      const reply = shown[f.at], text = f.cells[f.at] || '';
      const [, c1, r1, c2, r2] = text.toUpperCase().match(/\$?([A-E])\$?(\d+):\$?([A-E])\$?(\d+)/) ?? [];
      at.textContent = f.at;
      edit.value = text;
      edit.nextSibling?.remove();
      if (set('showCell') === 'Value' && reply) edit.after(tex(reply.latex, 'span', { className: 'shown' }));
      for (const name in heads) heads[name].classList.toggle('hot', name === f.at[0] || name === f.at.slice(1));
      for (const name in inputs) inputs[name].parentNode.classList.toggle('range',
        name[0] >= c1 && name[0] <= c2 && +name.slice(1) >= +r1 && +name.slice(1) <= +r2);
      clearMessage();
      if (reply?.error) complain(reply.error);
    };
    work = async () => {
      const reply = await ask('spreadsheet', { cells: f.cells });
      if (reply.error) return complain(reply.error);
      for (const name in inputs) {
        inputs[name].nextSibling?.remove();
        shown[name] = reply.cells[name];
        if (shown[name]) inputs[name].after(tex('\\textstyle ' + shown[name].latex, 'span', { className: 'shown' }));
      }
      describe();
    };
    const move = (name, step) => inputs[name[0] + (+name.slice(1) + step)]?.focus();
    const makeCell = name => {
      const input = inputs[name] = el('input', { value: f.cells[name] || '', spellcheck: false, 'aria-label': name, onchange: recalculate });
      input.oninput = () => { write(name, input.value); edit.value = input.value; };
      input.onfocus = () => {
        f.at = name;
        describe();
        select(shown[name]?.value ? { ...shown[name], view: 'std', shift: 0, node: input.nextSibling, record: {} } : null);
      };
      input.onkeydown = e => {
        const step = { Enter: 1, ArrowDown: 1, ArrowUp: -1 }[e.key];
        if (step) { e.preventDefault(); move(name, step); }
      };
      return el('td', {}, input);
    };
    // Fill copies a formula over a range, shifting references that are not fixed with $
    const doFill = () => {
      const range = f.fill.toUpperCase().match(/^([A-E])(\d+):([A-E])(\d+)$/), source = f.cells[f.at];
      if (!range || !source || +range[4] > 45) return complain('Pick a cell with something in it, then a range such as B2:B10');
      const [c1, r1, c2, r2] = [range[1].charCodeAt(0), +range[2], range[3].charCodeAt(0), +range[4]];
      for (let c = c1; c <= c2; c++) for (let r = r1; r <= r2; r++)
        f.cells[String.fromCharCode(c) + r] = !source.startsWith('=') ? source
          : source.replace(/(\$?)([A-E])(\$?)(\d+)/g, (_, fixC, col, fixR, row) =>
            fixC + (fixC ? col : String.fromCharCode(col.charCodeAt(0) + c - f.at.charCodeAt(0)))
            + fixR + (fixR ? row : +row + r - +f.at.slice(1)));
      save(); draw();
    };
    const fill = el('input', { className: 'f code range', value: f.fill, placeholder: 'B2:B10', spellcheck: false, 'aria-label': 'Range to fill',
      oninput: () => { f.fill = fill.value; save(); }, onkeydown: e => { if (e.key === 'Enter') doFill(); } });
    $('view').append(bar(at, formula, fill, el('button', { className: 'btn', textContent: 'Fill', onclick: doFill })),
      el('div', { className: 'sheet' }, el('table', { className: 't' },
        el('thead', {}, el('tr', {}, el('th'), COLS.map(c => heads[c] = el('th', { textContent: c })))),
        el('tbody', {}, ROWS.map(r => el('tr', {}, heads[r] = el('th', { textContent: r }), COLS.map(c => makeCell(c + r))))))));
    work();
    inputs[f.at].focus();
  },

  Table() {
    const f = form({ start: '1', end: '5', step: '1' });
    const two = set('tableFunctions') !== 'f(x)', key = isLine() ? 'line' : 'math';
    const text = (f[key] ??= { f: '', g: '' });
    const box = pane();
    work = async () => {
      const reply = await ask('table', { ...f, line: isLine(), f: text.f, g: two ? text.g : '' });
      box.replaceChildren(reply.error ? errorRow(reply.error)
        : el('table', { className: 't ans' }, el('thead', {}, el('tr', {}, reply.head.map(h => tex(h, 'th')))),
          el('tbody', {}, reply.table.map(row => el('tr', {}, row.map(v => tex(v, 'td')))))));
    };
    const editor = name => el('div', { className: 'entry' }, tex(`${name}(x)=`), inputField(text[name], v => { text[name] = v; save(); }, () => work()));
    const limit = name => cell(name[0].toUpperCase() + name.slice(1), f[name], v => { f[name] = v; });
    const first = editor('f');
    split('half functions', pane(first, two && editor('g'), el('div', { className: 'work' },
      equation(limit('start'), tex('\\le x\\le'), limit('end'), el('span', { className: 'step', textContent: 'step' }), limit('step')))), box);
    target = first.lastChild;
    setTimeout(() => first.lastChild.focus(), 50);
  },

  Equation() {
    const f = form({ type: 'Polynomial', size: 2, coefs: [], grid: [] });
    const isPoly = f.type === 'Polynomial', letters = [...'xyzt'].slice(0, f.size);
    f.grid = resize(f.grid, f.size, f.size + 1);
    const box = isPoly ? solver('polynomial', () => ({ coefs: f.coefs[0] })) : solver('simultaneous', () => ({ grid: f.grid }));
    const rows = isPoly ? polynomial(f, '=0') : f.grid.map((row, r) => equation(row.map((value, c) =>
      term(cell(c < f.size ? `${letters[c]} coefficient, equation ${r + 1}` : `Constant, equation ${r + 1}`, value, v => { row[c] = v; }, { 'data-row': r, 'data-col': c }),
        c < f.size && tex(letters[c] + (c < f.size - 1 ? '+' : '='))))));
    split('', pane(bar(seg('Equation type', ['Polynomial', 'Simultaneous'], f.type, v => { f.type = v; }),
      seg(isPoly ? 'Degree' : 'Unknowns', isPoly ? DEGREE : { 2: '$x\\,y', 3: '$x\\,y\\,z', 4: '$x\\,y\\,z\\,t' }, f.size, v => { f.size = +v; })),
    el('div', { className: `work ${f.size === 4 ? 'tight' : ''}` }, rows)), box);
  },

  Inequality() {
    const f = form({ size: 2, sign: '>', coefs: [] });
    const box = solver('inequality', () => ({ coefs: f.coefs[0], sign: f.sign }));
    split('', pane(bar(seg('Degree', DEGREE, f.size, v => { f.size = +v; }),
      seg('Relation', { '>': '$>', '<': '$<', '≥': '$\\ge', '≤': '$\\le' }, f.sign, v => { f.sign = v; })),
    el('div', { className: `work ${f.size === 4 ? 'tight' : ''}` },
      polynomial(f, f.sign.replace('≥', '\\ge ').replace('≤', '\\le ') + '0'))), box);
  },

  Ratio() {
    const f = form({ type: 'A:B = X:D', known: [['', '', '']] }), first = f.type === 'A:B = X:D';
    const box = solver('ratio', () => ({ type: f.type, known: f.known[0] }));
    const known = i => cell(['A', 'B', first ? 'D' : 'C'][i], f.known[0][i], v => { f.known[0][i] = v; });
    split('', pane(bar(seg('Unknown', { 'A:B = X:D': '$A:B=X:D', 'A:B = C:X': '$A:B=C:X' }, f.type, v => { f.type = v; })),
      el('div', { className: 'work' }, equation(known(0), tex(':'), known(1), tex('='),
        first ? [tex('X', 'span', { className: 'unknown' }), tex(':'), known(2)] : [known(2), tex(':'), tex('X', 'span', { className: 'unknown' })]))), box);
  },
};

// ---------- dialogs ----------
function openDialog(title, ...content) {
  $('dialog').replaceChildren(el('h2', { textContent: title }), ...content);
  $('dialog').onkeydown = null;
  $('dialog').showModal();
}
const closeDialog = () => $('dialog').close();
$('dialog').onclick = event => { if (event.target === $('dialog')) closeDialog(); };
$('dialog').onclose = () => target?.isConnected && target.focus();
const dialogButtons = (...more) => el('div', { className: 'buttons' }, el('button', { className: 'btn', textContent: 'Close', onclick: closeDialog }), more);

async function openMemory(storing) {
  if (storing && !selected) return;
  const value = selected?.value, names = [...'ABCDEFMxy'];
  const replies = await Promise.all(names.map(n => ask('reformat', { value: state.memory[n] || '0', view: 'std' })));
  const use = name => {
    closeDialog();
    if (!storing) return press([name, name, name]);
    state.memory[name] = value;
    save(); drawStatus();
  };
  openDialog(storing ? 'Store the answer in' : 'Memories', el('div', { className: 'choices' }, names.map((n, i) =>
    el('button', { className: 'btn', onclick: () => use(n) }, tex(n), tex(replies[i].latex || '0')))),
  dialogButtons(!storing && el('button', { className: 'btn', textContent: 'Clear all',
    onclick: () => { state.memory = {}; save(); closeDialog(); drawStatus(); } })));
  $('dialog').onkeydown = e => { if (names.includes(e.key)) { e.preventDefault(); use(e.key); } };
}
const variablesIn = async text => (await ask('variables', { text, line: isLine() })).names;
function askValues(names, values, go, title, button, extra) {
  openDialog(title, equation(extra, names.map(n => term(n.length > 1 ? n : tex(n + '='), cell(n, '', v => { values[n] = v; })))),
    dialogButtons(el('button', { className: 'btn main', textContent: button, onclick: go })));
  $('dialog').querySelector('input').focus();
  $('dialog').onkeydown = e => {
    if (e.key !== 'Enter' || e.target.tagName === 'BUTTON') return;
    const inputs = [...$('dialog').querySelectorAll('input')], next = inputs[inputs.indexOf(e.target) + 1];
    next ? next.focus() : go();
  };
}
async function openCalc() {
  const text = entryText(), names = await variablesIn(text), values = {};
  if (!names.length) return complain('CALC needs an expression with a letter in it');
  askValues(names, values, async () => {
    for (const n of names) {
      const reply = await ask('calculate', { text: values[n] || '0', line: true, mode: mathMode() });
      if (reply.error) return complain(`${n}: ${reply.error}`), closeDialog();
      state.memory[n] = reply.answers[0].value;
    }
    closeDialog();
    run(text);
  }, 'Values for the letters', 'Work out');
}
async function openSolve() {
  const text = entryText(), names = await variablesIn(text), values = {}, from = 'Start searching from';
  if (!names.length) return complain('SOLVE needs an equation with a letter in it');
  let variable = names.includes('x') ? 'x' : names[0];
  const go = async () => {
    const reply = await ask('solve', { text, line: isLine(), variable, start: values[from] || '0' });
    closeDialog();
    if (reply.error) return complain(reply.error);
    const [root, gap] = reply.rows;
    state.memory[variable] = state.memory.Ans = root.value;
    (state.tape.Calculate ??= []).push({ text, line: isLine(), answers: [{ ...root,
      note: `Solution for ${variable}.${gap.latex === '0' ? '' : ' The two sides still differ slightly, so check this answer.'} There may be others: try another starting value.` }] });
    entry.value = form({}).draft = '';
    save(); drawTape();
  };
  const find = choice('Find', names, variable, v => { variable = v; }, () => {});
  askValues([from], values, go, 'Solve', 'Solve', term('Find', find));
}

// ---------- key deck ----------
// Every key is a pair: what it does, and its second function on SHIFT
let shift = false; // SHIFT was pressed, or Shift has been held for a moment
function setShift(on) {
  shift = on;
  document.body.classList.toggle('shifted', on);
}
const typing = ([shown, math, line, name, typed]) => ({ shown, name, tip: (typed && isLine() ? line : typed) || name, off: isLine() && !line, run: () => press([shown, math, line]) });
function pressKey(main, alt, shifted) {
  const key = shifted && alt ? alt : main;
  setShift(false);
  if (!key.off) key.run();
}
function key(main, alt, look = '', legend = true) {
  return el('div', { className: 'k' },
    legend && (alt ? el('button', { className: 'alt', tabIndex: -1, disabled: !!alt.off, 'aria-label': alt.name || null, 'data-tip': alt.tip,
      onclick: () => pressKey(alt) }, face(alt.shown)) : el('span', { className: 'alt' })),
    el('button', { className: `cap ${look}`, tabIndex: -1, disabled: !!main.off, 'aria-label': main.name || null, 'data-tip': main.tip,
      'aria-pressed': main.held, onclick: event => pressKey(main, alt, shift || event.shiftKey) },
    face(main.shown), main.f && el('span', { className: 'fk', textContent: main.f })));
}
// Types a degree sign while there is something to put it on, otherwise converts the answer
function degrees() {
  const isTyping = target?.isConnected && target.value && !(selected && target.matches('.cell, .sheet input'));
  if (isTyping) press(DEGREES); else toggle('dms')();
}
function commands() {
  const off = isBase(), offCalc = !isWorksheet() || off;
  const command = (shown, name, run, isOff) => ({ shown, name, tip: name, run, off: isOff });
  return [
    [command('S⇔D', 'Exact or decimal', toggle('decimal'), off), command('a b/c', 'Mixed fraction', toggle('mixed'), off)],
    [command('° ′ ″', DEGREES[3], degrees, off), command('FACT', 'Prime factors', toggle('fact'), off)],
    [command('ENG', 'Powers of 1000, down', () => show('eng', selected?.view === 'eng' ? selected.shift + 1 : 0), off),
      command('←ENG', 'Powers of 1000, up', () => show('eng', selected?.view === 'eng' ? selected.shift - 1 : -1), off)],
    // In Base-N the letters are digits, so memories cannot be used there
    [command('STO', 'Store in a memory', () => openMemory(true)), command('Mem', 'Memories', () => openMemory(false), off)],
    [command('M+', 'Add to M', () => addToMemory('+')), command('M−', 'Subtract from M', () => addToMemory('-'))],
    [command('CALC', 'Put values into an expression', openCalc, offCalc), command('SOLVE', 'Solve an equation', openSolve, state.mode !== 'Calculate')],
  ].map(([main, alt], i) => [{ ...main, f: `F${i + 1}` }, alt]);
}
const hasPad = () => (isWorksheet() && !isBase()) || state.mode === 'Table';
function drawDeck() {
  const own = MODE_KEYS[state.mode], rows = [];
  if (isBase()) rows.push(el('div', { className: 'row' },
    Object.entries({ DEC: 'd', HEX: 'h', BIN: 'b', OCT: 'o' }).map(([name, letter]) => key(
      { shown: name, held: String(name === base()), run: () => setBase(name) },
      // In HEX, d and b are digits
      { shown: letter, off: base() === 'HEX' && 'db'.includes(letter), run: () => press([, , letter]) }, name === base() ? 'down' : '')),
    ['and', 'or', 'xor', 'xnor', 'not', 'neg'].map(word => key(typing([word, , ` ${word} `])))));
  if (own) rows.push(el('div', { className: `row flat ${state.mode}` }, own.map(k => key(typing(k), null, '', false))));
  rows.push(el('div', { className: 'row cmd' }, commands().map(pair => key(...pair))));
  if (hasPad()) {
    const front = [key({ shown: 'SHIFT', run: () => {} }, null, 'sh'), key({ shown: 'OPTN', tip: 'F7', run: toggleOptn }, null, 'op')];
    front[0].lastChild.onclick = () => setShift(!shift);
    PAD.forEach((row, i) => rows.push(el('div', { className: 'row' }, front[i], row.map(([main, alt]) => key(typing(main), alt && typing(alt))))));
  }
  $('deck').className = hasPad() ? '' : isBase() ? 'base' : 'one';
  $('deck').replaceChildren(el('div', { className: 'rows' }, rows), el('div', { className: 'side' }, key(...CLEAR, 'ac'), el('button', { className: 'go', tabIndex: -1, 'aria-label': 'Equals',
    onclick: event => { const decimal = shift || event.shiftKey; setShift(false); equals(decimal); } }, '=', svg('18 14', '<path d="M16 1.5v6H2.5M7 3L2.5 7.500 7 12"/>'))));
}

// ---------- OPTN: a list of groups, and the keys in the open group ----------
const PICKS = '123456789ABCD';
let optn = null; // the open group, and whether the next number picks a group or a key
function toggleOptn() {
  optn = !optn && hasPad() ? { group: 'Hyperbolic', inside: false } : null;
  drawOptn();
}
function pickOptn(i) {
  const group = Object.keys(OPTN)[i], item = OPTN[optn.group][i];
  if (!optn.inside) {
    if (group) optn = { group, inside: true };
  } else if (item && !typing(item).off) {
    optn = null;
    press(item);
  }
  drawOptn();
}
function drawOptn() {
  $('optn')?.remove();
  $('deck').querySelector('.op')?.classList.toggle('down', !!optn);
  if (!optn) return;
  const entryRow = ENTRY.isConnected && ENTRY;
  const item = (i, shown, props) => el('button', { tabIndex: -1, ...props }, el('span', { className: 'n', textContent: PICKS[i] }), face(shown));
  $('screen').append(el('div', { id: 'optn', style: `left: ${entryRow ? entryRow.offsetLeft : 0}px; bottom: ${entryRow ? entryRow.offsetHeight : 0}px` },
    el('div', {}, Object.keys(OPTN).map((group, i) => item(i, group, { className: group === optn.group ? 'on' : '',
      onclick: () => { optn = { group, inside: true }; drawOptn(); } }))),
    el('div', {}, OPTN[optn.group].map((k, i) => item(i, k[0], { title: k[3], disabled: typing(k).off,
      onclick: () => { optn.inside = true; pickOptn(i); } })))));
}

// ---------- MENU and Settings, which cover the display ----------
let page = null;
const PAGES = {
  Menu: () => el('nav', { className: 'tiles', 'aria-label': 'Modes' }, MODES.map((mode, i) => el('button', {
    className: `tile ${mode === state.mode ? 'on' : ''}`, onclick: () => go(mode) }, icon(mode), mode, el('span', { className: 'ix', textContent: PICKS[i] })))),
  Settings: () => {
    const digits = /^(Fix|Sci) (\d)/.exec(set('number'));
    const setting = ([name, [label, , options, mode]]) => el('div', { className: 'setrow' }, el('span', {}, mode && icon(mode), label),
      name !== 'number' ? seg(label, options, set(name), v => { state.settings[name] = v; }, name === 'io' ? 'two' : '')
        : term(digits && choice('Digits', [...'0123456789'], digits[2], v => { state.settings.number = `${digits[1]} ${v}`; }),
          seg(label, options, digits ? digits[1] : set('number'), v => { state.settings.number = /\d/.test(v) ? v : `${v} ${digits ? digits[2] : 2}`; })));
    const all = Object.entries(SETTINGS);
    return el('div', { className: 'sets' }, el('div', {}, all.filter(([, s]) => !s[3]).map(setting)), el('div', {}, all.filter(([, s]) => s[3]).map(setting)));
  },
};
function openPage(name) {
  page = name === page ? null : name;
  optn = null;
  drawOptn(); drawPage();
  if (!page && target?.isConnected) target.focus();
}
function drawPage() {
  $('page').hidden = !page;
  $('view').hidden = $('deck').hidden = !!page;
  $('page').replaceChildren(...page ? [PAGES[page]()] : []);
  $('rail').replaceChildren(el('button', { className: `menu ${page === 'Menu' ? 'on' : ''}`, onclick: () => openPage('Menu') }, 'MENU'),
    ...MODES.map((mode, i) => el('button', { className: !page && mode === state.mode ? 'on' : '', title: mode, 'aria-label': mode, onclick: () => go(mode) },
      icon(mode), el('span', { className: 'ix', textContent: PICKS[i] }))),
    el('button', { className: `cog ${page === 'Settings' ? 'on' : ''}`, title: 'Settings', 'aria-label': 'Settings', onclick: () => openPage('Settings') }, icon('Settings')));
  drawStatus();
}

// ---------- drawing ----------
// AC empties the current mode, keeping its choices, the matrices and the memories
const KEPT = ['type', 'size', 'sign', 'tail', 'base', 'which', 'arrays'];
function clearAll() {
  const before = undo ?? JSON.stringify(state); // a second AC must not lose what the first one cleared
  state.tape[state.mode] = [];
  state.forms[state.mode] = Object.fromEntries(Object.entries(form({})).filter(([name]) => KEPT.includes(name)));
  replay = 0;
  save(); draw();
  undo = before;
}
function undoClear() {
  if (!undo) return;
  state = JSON.parse(undo);
  save(); draw();
}
const CLEAR = [{ shown: 'AC', name: 'Clear everything', tip: 'Clear everything. Memories stay', f: 'Esc', run: clearAll },
  { shown: 'Undo', name: 'Undo clear', tip: 'Bring back what AC cleared', run: undoClear }];
function drawStatus() {
  const indicator = (text, title, onclick, look = '') => el('button', { className: `ind ${look}`, textContent: text, title, onclick });
  const word = (text, onclick) => indicator(text, '', onclick, 'word');
  const angles = Object.keys(SETTINGS.angle[2]), next = angles[(angles.indexOf(set('angle')) + 1) % 3];
  const space = el('span', { className: 'space' });
  const parts = page === 'Menu' ? [space, word('Settings', () => openPage('Settings'))]
    : page === 'Settings' ? [space, word('Restore defaults', () => { state.settings = defaults().settings; save(); draw(); }), word('Close', () => openPage(null))]
      : [!isBase() && [indicator(set('angle'), 'Change angle unit', () => { state.settings.angle = next; save(); drawStatus(); }),
        indicator(set('number'), 'Number format', () => openPage('Settings')), indicator(set('io'), 'Input and output', () => openPage('Settings')),
        state.memory.M && state.memory.M !== '0' && indicator('M', 'M holds a value', () => openMemory(false))],
      el('span', { className: 'shift-sign', textContent: 'S' })];
  $('status').replaceChildren(el('button', { className: 'menukey', 'aria-label': 'Menu', onclick: () => openPage('Menu') },
    svg('14 14', '<path d="M0 0h4v4H0zM5 0h4v4H5zM10 0h4v4h-4zM0 5h4v4H0zM5 5h4v4H5zM10 5h4v4h-4zM0 10h4v4H0zM5 10h4v4H5zM10 10h4v4h-4z"/>')),
  el('h1', { textContent: page ?? state.mode }), ...parts.flat().filter(Boolean));
}
function draw() {
  work = null;
  optn = null;
  select(null);
  $('view').replaceChildren();
  drawPage(); drawDeck(); drawOptn();
  if (SCREENS[state.mode]) SCREENS[state.mode](); else $('view').append(LOG, ENTRY);
  if (isWorksheet()) { openEntry(); drawTape(); }
  else $('view').querySelector('.pane input.cell')?.focus();
}
function go(mode) { state.mode = mode; page = null; replay = 0; save(); draw(); }

$('view').addEventListener('focusin', event => { if (event.target.matches('math-field, input:not([aria-label="Range to fill"])')) target = event.target; });
$('view').addEventListener('input', clearMessage);
// Clicking keys, or an empty part of the display, keeps the cursor where it was
for (const id of ['screen', 'deck']) $(id).addEventListener('mousedown', event => {
  if (!event.target.closest('math-field, input, select')) event.preventDefault();
});
addEventListener('mousedown', event => { if (optn && !event.target.closest('#optn, .op')) toggleOptn(); });

let holding = null;
const release = () => {
  clearTimeout(holding);
  if (holding) setShift(false);
  holding = null;
};
addEventListener('keyup', event => { if (event.key === 'Shift') release(); });
addEventListener('blur', release);
addEventListener('keydown', event => {
  if ($('dialog').open) return;
  const { key: name, code } = event, take = () => { event.preventDefault(); event.stopPropagation(); };
  if (name === 'Shift') {
    // Wait a moment, so typing ( does not flash the second functions
    if (!event.repeat && !shift) holding = setTimeout(() => setShift(true), 300);
    return;
  }
  const shifted = shift || event.shiftKey;
  release();
  const pick = PICKS.indexOf(code.replace(/Digit|Key|Numpad/, '')), plain = !event.ctrlKey && !event.altKey && !event.metaKey;
  if (event.altKey && MODES[pick]) { take(); go(MODES[pick]); }
  else if (name === 'F10') { take(); openPage('Menu'); }
  else if (name === 'Escape' && (page || optn)) { take(); page ? openPage(null) : toggleOptn(); }
  else if (page) { if (page === 'Menu' && plain && MODES[pick]) { take(); go(MODES[pick]); } }
  else if (name === 'F7') { take(); toggleOptn(); }
  else if (name === 'Escape') { take(); pressKey(...CLEAR, shifted); }
  else if (/^F[1-6]$/.test(name)) { take(); pressKey(...commands()[name[1] - 1], shifted); }
  else if (optn && plain && pick >= 0) { take(); pickOptn(pick); }
  else if (optn) toggleOptn();
}, { capture: true });

customElements.whenDefined('math-field').then(() => {
  MathfieldElement.fontsDirectory = new URL('mathlive/fonts', location).href;
  MathfieldElement.soundsDirectory = null;
  draw();
});
