const $ = id => document.getElementById(id);

// ---------- saved state ----------
const MODES = ['Calculate', 'Complex', 'Base-N', 'Matrix', 'Vector', 'Statistics', 'Distribution', 'Spreadsheet',
  'Table', 'Equation', 'Inequality', 'Ratio'];
const SETTINGS = {
  io: ['Input and output', ['MathI/MathO', 'MathI/DecimalO', 'LineI/LineO', 'LineI/DecimalO']],
  angle: ['Angle unit', ['Deg', 'Rad', 'Gra']],
  number: ['Number format', ['Norm 1', 'Norm 2', ...[...'0123456789'].map(n => 'Fix ' + n), ...[...'0123456789'].map(n => 'Sci ' + n)]],
  engineer: ['Engineering symbols', ['Off', 'On']],
  fraction: ['Fraction result', ['d/c', 'ab/c']],
  complex: ['Complex result', ['a+bi', 'r∠θ']],
  frequency: ['Statistics frequency column', ['Off', 'On']],
  autoCalc: ['Spreadsheet recalculates itself', ['On', 'Off']],
  showCell: ['Spreadsheet edit box shows', ['Formula', 'Value']],
  complexRoots: ['Complex roots in Equation', ['On', 'Off']],
  tableFunctions: ['Table functions', ['f(x), g(x)', 'f(x)']],
  decimalMark: ['Decimal mark in answers', ['Dot', 'Comma']],
  separator: ['Thousands separator', ['Off', 'On']],
};
const defaults = () => ({
  mode: 'Calculate', settings: Object.fromEntries(Object.entries(SETTINGS).map(([k, [, options]]) => [k, options[0]])),
  memory: {}, tape: {}, forms: {},
});
let state = { ...defaults(), ...JSON.parse(localStorage.calculator || '{}') };
state.settings = { ...defaults().settings, ...state.settings };
const save = () => { localStorage.calculator = JSON.stringify(state); };
const set = name => state.settings[name];
const isLine = () => set('io').startsWith('Line');
const form = initial => (state.forms[state.mode] ??= initial);

// ---------- helpers ----------
function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  for (const name in props) if (name.includes('-')) node.setAttribute(name, props[name]);
  node.append(...children.flat().filter(c => c != null));
  return node;
}
function tex(latex, tag = 'span', props = {}) {
  const expanded = latex.replace(/\\([A-Za-z]+)/g, (all, name) => MACROS[name] ?? all);
  return el(tag, { ...props, innerHTML: MathLive.convertLatexToMarkup(expanded) });
}
async function ask(op, request = {}) {
  const [format, digits] = set('number').split(' ');
  const setup = { ...state.settings, format, digits, engineer: set('engineer') === 'On',
    separator: set('separator') === 'On', frequency: set('frequency') === 'On' };
  return JSON.parse(await webkit.messageHandlers.calc.postMessage(
    JSON.stringify({ op, setup, memory: state.memory, ...request })));
}

// ---------- answers: one is always selected, and the action bar works on it ----------
let selected = null;
function select(answer) {
  selected?.node.classList.remove('selected');
  selected = answer;
  answer?.node.classList.add('selected');
}
function answerButton(reply, record = {}) {
  const node = tex(reply.latex, 'button', { className: 'answer', tabIndex: -1 });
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
function complain(message) {
  const where = document.body.classList.contains('form') ? $('panel') : $('tape');
  where.querySelector('.error.passing')?.remove();
  where.append(el('p', { className: 'error passing', textContent: message }));
  where.scrollTop = where.scrollHeight;
}
async function addToMemory(sign) {
  if (!selected) return;
  const reply = await ask('calculate', { mode: 'calculate', text: `M${sign}(Ans)`, memory: { ...state.memory, Ans: selected.value } });
  if (reply.error) return complain(reply.error);
  state.memory.M = reply.answers[0].value;
  save(); drawStatus();
}
const ACTIONS = [
  ['S⇔D', 'Exact or decimal', toggle('decimal')], ['a b/c', 'Mixed fraction', toggle('mixed')],
  ['° ′ ″', 'Degrees, minutes, seconds', toggle('dms')],
  ['ENG', 'Powers of 1000, down', () => show('eng', selected?.view === 'eng' ? selected.shift + 1 : 0)],
  ['←ENG', 'Powers of 1000, up', () => show('eng', selected?.view === 'eng' ? selected.shift - 1 : -1)],
  ['FACT', 'Prime factors', toggle('fact')], ['STO', 'Store in a memory', () => selected && openMemory(true)],
  ['M+', 'Add to M', () => addToMemory('+')], ['M−', 'Subtract from M', () => addToMemory('-')],
  ['CALC', 'Put values into an expression', openCalc], ['SOLVE', 'Solve an equation', openSolve],
];

// ---------- the entry field ----------
// The editor writes x^2 for a one-character power; x^{2} leaves no doubt where it ends
const braced = text => text.replace(/([\^_])([^{\\])/g, '$1{$2}');
let target = null; // where the function keys type
function mathField(value, onChange, onEnter) {
  const field = new MathfieldElement();
  field.value = value || '';
  field.addEventListener('mount', () => {
    Object.assign(field, { macros: { ...field.macros, ...MACROS }, inlineShortcuts: TYPED, menuItems: [],
      mathVirtualKeyboardPolicy: 'manual', smartFence: true, smartSuperscript: false, popoverPolicy: 'off' });
  }, { once: true });
  field.addEventListener('input', () => onChange?.(braced(field.value)));
  field.addEventListener('focusin', () => { target = field; });
  field.addEventListener('keydown', event => {
    if (event.key === 'Enter') { event.preventDefault(); event.stopPropagation(); onEnter(event); }
  }, { capture: true });
  return field;
}
function lineField(value, onChange, onEnter) {
  const field = el('input', { className: 'line', value: value || '', spellcheck: false, autocomplete: 'off' });
  field.oninput = () => onChange?.(field.value);
  field.onfocus = () => { target = field; };
  field.onkeydown = event => { if (event.key === 'Enter') onEnter(event); };
  return field;
}
const inputField = (...args) => (isLine() ? lineField : mathField)(...args);

function press([label, math, line]) {
  if (math.startsWith('menu:')) return openMenu(math.slice(5));
  if (!target?.isConnected) return;
  target.focus();
  if (target.tagName === 'MATH-FIELD') target.insert(math, { selectionMode: 'placeholder', focus: true });
  else if (line) target.setRangeText(line, target.selectionStart, target.selectionEnd, 'end');
  target.dispatchEvent(new Event('input'));
}

let replay = 0;
function openEntry() {
  const mode = state.mode;
  const field = inputField(form({}).draft, text => { form({}).draft = text; save(); }, event => {
    if (field.value.trim()) run(isLine() ? field.value : braced(field.value), event.shiftKey ? 'decimal' : 'std');
  });
  const back = step => {
    const past = (state.tape[mode] || []).filter(entry => entry.line === isLine());
    const next = Math.min(past.length, Math.max(0, replay + step));
    if (next === replay) return;
    replay = next;
    field.value = replay ? past[past.length - replay].text : '';
  };
  field.addEventListener('move-out', e => {
    if (e.detail.direction === 'upward') { e.preventDefault(); back(1); }
    if (e.detail.direction === 'downward') { e.preventDefault(); back(-1); }
  });
  if (isLine()) field.addEventListener('keydown', e => {
    if (e.key === 'ArrowUp') { e.preventDefault(); back(1); }
    if (e.key === 'ArrowDown') { e.preventDefault(); back(-1); }
  });
  $('entry').replaceChildren(field);
  target = field;
  requestAnimationFrame(() => field.focus());
}

async function run(text, view = 'std', memory = {}) {
  const mode = state.mode, tape = (state.tape[mode] ??= []);
  const reply = await ask('calculate', { text, view, mode: mode.toLowerCase(), memory: { ...state.memory, ...memory }, matrices: matrices() });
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
  tape.push({ text, line: isLine(), answers: reply.answers });
  tape.splice(0, tape.length - 100);
  form({}).draft = '';
  save();
  if (state.mode !== mode) return;
  $('entry').firstChild.value = '';
  drawTape();
}

function drawTape() {
  const tape = state.tape[state.mode] || [];
  select(null);
  $('tape').replaceChildren(...tape.map(entry => {
    const asked = entry.line ? el('div', { className: 'asked', textContent: entry.text }) : tex(entry.text, 'div', { className: 'asked' });
    asked.title = 'Use this again';
    asked.onclick = () => {
      if (entry.line !== isLine()) return complain('This was typed with a different input setting');
      $('entry').firstChild.value = form({}).draft = entry.text;
      $('entry').firstChild.focus();
    };
    const answers = entry.answers.map(a => {
      const answer = answerButton(a, a);
      if (a.value) select(answer);
      return [answer.node, a.note && el('p', { className: 'note', textContent: a.note })];
    });
    return el('article', { className: 'sum' }, asked, ...answers);
  }));
  if (!tape.length) $('tape').append(el('p', { className: 'empty', textContent: isLine()
    ? 'Type a calculation on one line, such as sqrt(2)/3 or int(x^2,0,1), and press Enter.'
    : 'Type a calculation and press Enter. / makes a fraction, ^ a power (press → to leave it), and words like sqrt, sin and int become symbols. Shift+Enter gives a decimal. The up arrow brings back earlier lines.' }));
  $('tape').scrollTop = $('tape').scrollHeight;
}

// ---------- small form pieces ----------
function cell(value, onChange, props = {}) {
  const input = el('input', { className: 'cell', value: value ?? '', spellcheck: false, autocomplete: 'off', ...props });
  input.oninput = () => { onChange(input.value); save(); };
  return input;
}
const field = (label, input) => el('label', { className: 'field' }, label, input);
function choice(options, value, onChange) {
  const box = el('select', {}, options.map(o => el('option', { textContent: o, value: o })));
  box.value = value;
  box.onchange = () => { onChange(box.value); save(); };
  return box;
}
function buttons(options, value, onChange) {
  return el('div', { className: 'bar tight' }, options.map(o => el('button', { className: 'plain', textContent: o,
    'aria-pressed': String(o === value), onclick: () => { onChange(o); save(); draw(); } })));
}
// A grid of cells. Enter moves to the next one and the last Enter works out the answer.
function grid(data, heads, sides) {
  return el('table', { className: 'grid' },
    heads && el('tr', {}, sides && el('th'), heads.map(h => tex(h, 'th'))),
    data.map((row, r) => el('tr', {}, sides && tex(sides[r], 'th'), row.map((value, c) => el('td', {},
      cell(value, v => { data[r][c] = v; }, { 'data-row': r, 'data-col': c, 'aria-label': `Row ${r + 1}, column ${c + 1}` }))))));
}
const resize = (old, rows, cols) => Array.from({ length: rows }, (_, r) => Array.from({ length: cols }, (_, c) => old?.[r]?.[c] ?? ''));
const HINT = 'Boxes take expressions too, such as 2/3, sqrt(2) or pi/4.';

let work = null; // what Enter does in the current form
const goButton = text => el('button', { className: 'do', textContent: text, onclick: () => work() });
$('panel').addEventListener('keydown', event => {
  const input = event.target;
  if (!input.matches('input.cell')) return;
  const inputs = [...$('panel').querySelectorAll('input.cell')];
  const { row, col } = input.dataset;
  const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
  if (step && row != null) {
    const next = inputs.find(i => +i.dataset.row === +row + step && i.dataset.col === col);
    if (next) { event.preventDefault(); next.focus(); next.select(); }
  } else if (event.key === 'Enter') {
    const next = inputs[inputs.indexOf(input) + 1];
    if (next && !event.ctrlKey && !next.value) { next.focus(); next.select(); } else work?.();
  }
});

function results(reply, box) {
  box.replaceChildren();
  if (reply.error) return box.append(el('p', { className: 'error', textContent: reply.error }));
  if (reply.message) box.append(el('p', { className: 'message', textContent: reply.message }));
  const list = rows => el('table', { className: 'results' }, rows.map(row => {
    const answer = answerButton(row);
    if (!selected && row.value) select(answer);
    return el('tr', {}, tex(row.label, 'td'), el('td', {}, answer.node));
  }));
  select(null);
  if (reply.fit) box.append(list(reply.fit));
  if (reply.rows?.length) box.append(list(reply.rows));
  if (selected) state.memory.Ans = selected.value;
  save();
}
function solver(op, request) {
  const box = el('div', { className: 'columns' });
  work = async () => results(await ask(op, request()), box);
  return box;
}

// ---------- modes ----------
const arrayMode = (kind, sizes) => () => {
  const f = form({ which: 'A', arrays: {} });
  f.which ??= 'A'; f.arrays ??= {};
  const shape = f.arrays[f.which] ??= resize(null, 2, kind === 'Mat' ? 2 : 1);
  const change = (rows, cols) => { f.arrays[f.which] = resize(shape, rows, cols); save(); draw(); };
  const size = (label, value, onChange) => field(label, choice(sizes, String(value), v => onChange(+v)));
  $('panel').append(el('div', { className: 'bar' },
    buttons([...'ABCD'].map(l => kind + l), kind + f.which, v => { f.which = v.slice(-1); }),
    size(kind === 'Mat' ? 'Rows' : 'Dimensions', shape.length, n => change(n, shape[0].length)),
    kind === 'Mat' && size('Columns', shape[0].length, n => change(shape.length, n)) || null,
    grid(shape)));
  work = () => $('entry').firstChild.focus();
};
function matrices() {
  const out = {};
  for (const [mode, kind] of [['Matrix', 'Mat'], ['Vector', 'Vct']])
    for (const [letter, rows] of Object.entries(state.forms[mode]?.arrays || {}))
      if (rows.flat().some(v => v)) out[kind + letter] = rows;
  return out;
}

const SCREENS = {
  Matrix: arrayMode('Mat', ['1', '2', '3', '4']),
  Vector: arrayMode('Vct', ['2', '3']),

  'Base-N'() {
    const f = form({ base: 'DEC', text: '' });
    const box = el('table', { className: 'results' });
    const input = lineField(f.text, v => { f.text = v; save(); }, () => work());
    work = async () => {
      const reply = await ask('base_n', f);
      select(null);
      box.replaceChildren(...(reply.error ? [el('p', { className: 'error', textContent: reply.error })]
        : Object.entries(reply.bases).map(([base, text]) => el('tr', {}, el('td', { textContent: base }),
          el('td', { textContent: text, style: 'text-align:right;font-size:19px;color:var(--pen)' })))));
    };
    const word = w => el('button', { className: 'plain', textContent: w, onclick: () => press([w, w, ` ${w} `]) });
    $('panel').append(buttons(['DEC', 'HEX', 'BIN', 'OCT'], f.base, v => { f.base = v; }), el('div', { className: 'typed' }, input),
      el('div', { className: 'bar tight' }, ['and', 'or', 'xor', 'xnor', 'not', 'neg'].map(word), goButton('Work out')), box,
      el('p', { className: 'note', textContent: 'Mix bases by putting d, h, b or o in front of a number, as in d10 + h1F. In HEX, b and d are digits, so only h and o work there.' }));
    input.focus();
  },

  Statistics() {
    const f = form({ type: '1-Variable', data: [], estimate: '' });
    const two = f.type !== '1-Variable', freq = set('frequency') === 'On';
    f.data = resize(f.data, Math.max(8, f.data.length), 3);
    const used = [0, ...(two ? [1] : []), ...(freq ? [2] : [])];
    const heads = ['x', 'y', '\\text{Freq}'];
    const body = el('table', { className: 'grid' });
    const addRow = r => body.append(el('tr', {}, el('th', { textContent: r + 1 }), used.map(c => el('td', {},
      cell(f.data[r][c], v => {
        f.data[r][c] = v;
        if (r === f.data.length - 1 && r < 159) { f.data.push(['', '', '']); addRow(r + 1); }
      }, { 'data-row': r, 'data-col': c, 'aria-label': `${heads[c]} ${r + 1}` })))));
    body.append(el('tr', {}, el('th'), used.map(c => tex(heads[c], 'th'))));
    f.data.forEach((_, r) => addRow(r));
    const box = solver('statistics', () => f);
    $('panel').append(el('div', { className: 'bar' },
      field('Calculation', choice(['1-Variable', 'y=a+bx', 'y=a+bx+cx²', 'y=a+b ln x', 'y=ae^(bx)', 'y=ab^x', 'y=ax^b', 'y=a+b/x'],
        f.type, v => { f.type = v; draw(); })),
      field(two ? 'Estimate from (optional)' : 'Standardise x (optional)', cell(f.estimate, v => { f.estimate = v; })),
      goButton('Work out'),
      el('button', { className: 'plain', textContent: freq ? 'Hide frequency' : 'Add frequency',
        onclick: () => { state.settings.frequency = freq ? 'Off' : 'On'; save(); draw(); } }),
      el('button', { className: 'plain', textContent: 'Clear data', onclick: () => { f.data = []; save(); draw(); } })),
    el('div', { className: 'columns' }, body, box));
  },

  Distribution() {
    const TYPES = {
      'Normal PD': ['x', 'σ', 'μ'], 'Normal CD': ['Lower', 'Upper', 'σ', 'μ'], 'Inverse Normal': ['Area', 'σ', 'μ'],
      'Binomial PD': ['x', 'N', 'p'], 'Binomial CD': ['x', 'N', 'p'], 'Poisson PD': ['x', 'λ'], 'Poisson CD': ['x', 'λ'],
      'Binomial critical region': ['N', 'p', 'α'],
    };
    const HELP = {
      'Normal PD': 'Height of the normal curve at x.',
      'Normal CD': 'P(Lower < X < Upper). Leave Lower or Upper empty for a one-sided probability.',
      'Inverse Normal': 'Finds x from a probability. Left is P(X < x), as on the Casio.',
      'Binomial PD': 'P(X = x). Separate several x values with commas.',
      'Binomial CD': 'P(X ≤ x), and P(X ≥ x) for the upper tail. Separate several x values with commas.',
      'Poisson PD': 'P(X = x). Separate several x values with commas.',
      'Poisson CD': 'P(X ≤ x), and P(X ≥ x) for the upper tail. Separate several x values with commas.',
      'Binomial critical region': 'One-tailed regions at significance level α, such as 0.05. For a two-tailed test enter half of it.',
    };
    const f = form({ type: 'Normal CD', values: { σ: '1', μ: '0' }, tail: 'Left' });
    const names = TYPES[f.type];
    const box = solver('distribution', () => ({ type: f.type, tail: f.tail,
      fields: Object.fromEntries(names.map(n => [n, f.values[n] ?? ''])) }));
    $('panel').append(buttons(Object.keys(TYPES), f.type, v => { f.type = v; }),
      el('p', { className: 'note', textContent: HELP[f.type] }),
      el('div', { className: 'bar' }, names.map(n => field(n, cell(f.values[n], v => { f.values[n] = v; }))),
        f.type === 'Inverse Normal' ? field('Tail', choice(['Left', 'Right', 'Centre'], f.tail, v => { f.tail = v; })) : null,
        goButton('Work out')), box);
  },

  Spreadsheet() {
    const f = form({ cells: {}, at: 'A1', fill: '' }), COLS = [...'ABCDE'];
    const bar = el('span', { className: 'note' }), shown = {}, inputs = {};
    const describe = () => {
      const text = f.cells[f.at] || '';
      const value = shown[f.at]?.reply;
      bar.replaceChildren(`${f.at}: `, set('showCell') === 'Value' && value ? tex(value.latex) : text, value?.error ? ` (${value.error})` : '');
    };
    work = async () => {
      const reply = await ask('spreadsheet', { cells: f.cells });
      if (reply.error) return complain(reply.error);
      for (const name in inputs) {
        shown[name]?.node.remove();
        delete shown[name];
        const value = reply.cells[name];
        if (!value) continue;
        const node = tex('\\textstyle ' + value.latex, 'span', { className: 'shown' });
        shown[name] = { node, reply: value };
        inputs[name].after(node);
      }
      describe();
    };
    const move = (name, dc, dr) => inputs[String.fromCharCode(name.charCodeAt(0) + dc) + (+name.slice(1) + dr)]?.focus();
    const makeCell = name => {
      const input = inputs[name] = el('input', { value: f.cells[name] || '', spellcheck: false, 'aria-label': name });
      input.oninput = () => { if (input.value) f.cells[name] = input.value; else delete f.cells[name]; save(); };
      input.onfocus = () => { f.at = name; describe(); if (shown[name]?.reply.value) select({ ...shown[name], value: shown[name].reply.value, record: {} }); };
      input.onchange = () => { if (set('autoCalc') === 'On') work(); };
      input.onkeydown = e => {
        const step = { Enter: [0, 1], ArrowDown: [0, 1], ArrowUp: [0, -1] }[e.key];
        if (step) { e.preventDefault(); move(name, ...step); }
      };
      return el('td', {}, input);
    };
    // Fill copies a formula over a range, shifting references that are not fixed with $
    const fill = cell(f.fill, v => { f.fill = v; }, { placeholder: 'B2:B10' });
    fill.onkeydown = e => { if (e.key === 'Enter') { e.stopPropagation(); doFill(); } };
    const doFill = () => {
      const range = f.fill.toUpperCase().match(/^([A-E])(\d+):([A-E])(\d+)$/), source = f.cells[f.at];
      if (!range || !source || +range[4] > 45) return complain('Select a cell with something in it, then give a range such as B2:B10');
      const [c1, r1, c2, r2] = [range[1].charCodeAt(0), +range[2], range[3].charCodeAt(0), +range[4]];
      for (let c = c1; c <= c2; c++) for (let r = r1; r <= r2; r++)
        f.cells[String.fromCharCode(c) + r] = !source.startsWith('=') ? source
          : source.replace(/(\$?)([A-E])(\$?)(\d+)/g, (_, fixC, col, fixR, row) =>
            fixC + (fixC ? col : String.fromCharCode(col.charCodeAt(0) + c - f.at.charCodeAt(0)))
            + fixR + (fixR ? row : +row + r - +f.at.slice(1)));
      save(); draw();
    };
    $('panel').append(el('div', { className: 'bar' }, field('Copy the selected cell to', fill),
      el('button', { className: 'plain', textContent: 'Fill', onclick: doFill }),
      set('autoCalc') === 'Off' ? goButton('Recalculate') : null,
      el('button', { className: 'plain', textContent: 'Clear sheet', onclick: () => { f.cells = {}; save(); draw(); } }), bar),
    el('p', { className: 'note', textContent: 'Start a formula with =, as in =A1*2 or =Sum(A1:A5). Mean, Min and Max work too.' }),
    el('table', { className: 'sheet' }, el('tr', {}, el('th'), COLS.map(c => el('th', { textContent: c }))),
      Array.from({ length: 45 }, (_, i) => el('tr', {}, el('th', { textContent: i + 1 }), COLS.map(c => makeCell(c + (i + 1)))))));
    work();
  },

  Table() {
    const f = form({ start: '1', end: '5', step: '1' });
    const two = set('tableFunctions') !== 'f(x)', key = isLine() ? 'line' : 'math';
    const text = (f[key] ??= { f: '', g: '' });
    const box = el('div');
    work = async () => {
      const reply = await ask('table', { ...f, f: text.f, g: two ? text.g : '' });
      box.replaceChildren(reply.error ? el('p', { className: 'error', textContent: reply.error })
        : el('table', { className: 'grid values' }, el('tr', {}, reply.head.map(h => tex(h, 'th'))),
          reply.table.map(row => el('tr', {}, row.map(v => tex(v, 'td'))))));
    };
    const editor = name => el('div', { className: 'function' }, tex(`${name}(x)=`), inputField(text[name], v => { text[name] = v; save(); }, () => work()));
    const first = editor('f');
    $('panel').append(first, two ? editor('g') : null,
      el('div', { className: 'bar' }, ['start', 'end', 'step'].map(n => field(n[0].toUpperCase() + n.slice(1), cell(f[n], v => { f[n] = v; }))), goButton('Make table')), box);
    setTimeout(() => first.lastChild.focus(), 50);
  },

  Equation() {
    const f = form({ type: 'Polynomial', size: 2, coefs: [], grid: [] });
    const polynomial = f.type === 'Polynomial', letters = [...'abcde'];
    f.coefs = resize([f.coefs[0] || []], 1, f.size + 1);
    f.grid = resize(f.grid, f.size, f.size + 1);
    const power = n => (n ? 'x' + (n > 1 ? `^${n}` : '') : '');
    const box = polynomial ? solver('polynomial', () => ({ coefs: f.coefs[0] })) : solver('simultaneous', () => ({ grid: f.grid }));
    $('panel').append(el('div', { className: 'bar' },
      buttons(['Polynomial', 'Simultaneous'], f.type, v => { f.type = v; }),
      field(polynomial ? 'Degree' : 'Unknowns', choice(['2', '3', '4'], String(f.size), v => { f.size = +v; draw(); }))),
    ...polynomial
      ? [tex(letters.slice(0, f.size + 1).map((l, i) => l + power(f.size - i)).join('+') + '=0', 'p'), grid(f.coefs, letters.slice(0, f.size + 1))]
      : [grid(f.grid, [...[...'xyzt'].slice(0, f.size), '='])],
    el('div', { className: 'bar' }, goButton('Solve'), el('span', { className: 'note', textContent: HINT })), box);
  },

  Inequality() {
    const f = form({ size: 2, sign: '>', coefs: [] });
    f.coefs = resize([f.coefs[0] || []], 1, f.size + 1);
    const letters = [...'abcde'].slice(0, f.size + 1);
    const power = n => (n ? 'x' + (n > 1 ? `^${n}` : '') : '');
    const box = solver('inequality', () => ({ coefs: f.coefs[0], sign: f.sign }));
    $('panel').append(el('div', { className: 'bar' }, field('Degree', choice(['2', '3', '4'], String(f.size), v => { f.size = +v; draw(); })),
      buttons(['>', '<', '≥', '≤'], f.sign, v => { f.sign = v; })),
    tex(letters.map((l, i) => l + power(f.size - i)).join('+') + f.sign.replace('≥', '\\ge ').replace('≤', '\\le ') + '0', 'p'),
    grid(f.coefs, letters), el('div', { className: 'bar' }, goButton('Solve'), el('span', { className: 'note', textContent: HINT })), box);
  },

  Ratio() {
    const f = form({ type: 'A:B = X:D', known: [['', '', '']] });
    const heads = f.type === 'A:B = X:D' ? ['A', 'B', 'D'] : ['A', 'B', 'C'];
    const box = solver('ratio', () => ({ type: f.type, known: f.known[0] }));
    $('panel').append(buttons(['A:B = X:D', 'A:B = C:X'], f.type, v => { f.type = v; }), grid(f.known, heads),
      el('div', { className: 'bar' }, goButton('Find X')), box);
  },
};

// ---------- dialogs ----------
function openDialog(title, ...content) {
  $('dialog').replaceChildren(el('h2', { textContent: title }), ...content.flat().filter(Boolean));
  $('dialog').onkeydown = null;
  $('dialog').showModal();
}
const closeDialog = () => $('dialog').close();
$('dialog').onclick = event => { if (event.target === $('dialog')) closeDialog(); };
$('dialog').onclose = () => target?.isConnected && target.focus();
const closeButton = () => el('button', { className: 'plain', textContent: 'Close', onclick: closeDialog });

function keyButton(key, after) {
  const [label, , line, name, typed] = key;
  return el('button', { className: 'key', tabIndex: -1, title: name ? name + (typed ? `. Type ${typed}` : '') : '',
    onmousedown: e => e.preventDefault(), onclick: () => { after?.(); press(key); } },
  tex(label), after ? name && el('span', { textContent: name }) : typed && el('kbd', { textContent: isLine() ? line : typed }));
}
function openMenu(name) {
  if (name === 'memory') return openMemory(false);
  const [title, keys] = MENUS[name];
  const usable = keys.filter(k => !isLine() || k[2]);
  openDialog(title, el('div', { className: 'choices' }, usable.map(k => keyButton(k, closeDialog))),
    !usable.length && el('p', { textContent: 'These need textbook input. Change Input and output in Settings.' }),
    el('div', { className: 'bar' }, closeButton()));
}
async function openMemory(storing) {
  const value = selected?.value, names = [...'ABCDEFMxy'];
  const replies = await Promise.all(names.map(n => ask('reformat', { value: state.memory[n] || '0', view: 'std' })));
  const use = name => {
    closeDialog();
    if (!storing) return press([name, name, name]);
    state.memory[name] = value;
    save(); drawStatus();
  };
  openDialog(storing ? 'Store the answer in' : 'Memories', el('div', { className: 'choices' }, names.map((n, i) =>
    el('button', { className: 'key', onclick: () => use(n) }, tex(n), tex(replies[i].latex || '0')))),
  el('div', { className: 'bar' }, storing ? null : el('button', { className: 'plain', textContent: 'Clear all',
    onclick: () => { state.memory = {}; save(); closeDialog(); drawStatus(); } }), closeButton()));
  $('dialog').onkeydown = e => { if (names.includes(e.key)) { e.preventDefault(); use(e.key); } };
}
// Letters used as variables, ignoring commands such as \frac and names such as MatA
const variablesIn = text => [...new Set(text.replace(/\\(operatorname|mathrm)\{[^}]*\}|\\[A-Za-z]+|d\s*x\b|[A-Za-z]{2,}(?=\()|Pol|Rec|Ans/g, ' ').match(/[A-FMxy]/g) || [])];
const currentText = () => {
  const text = target?.isConnected && (isLine() ? target.value : braced(target.value)).trim();
  if (!text) complain('Type an expression first');
  return text;
};
function openCalc() {
  if (state.mode === 'Base-N') return;
  const text = currentText();
  if (!text) return;
  const names = variablesIn(text), values = {};
  if (!names.length) return complain('CALC needs an expression with a letter in it, such as x^2 + A');
  const go = async () => {
    for (const n of names) {
      const reply = await ask('calculate', { text: values[n] || '0', mode: 'calculate' });
      if (reply.error) return complain(`${n}: ${reply.error}`), closeDialog();
      state.memory[n] = reply.answers[0].value;
    }
    closeDialog();
    run(text);
  };
  ask4(names, values, go, 'Values for the letters', 'Work out');
}
function ask4(names, values, go, title, button, extra) {
  openDialog(title, el('div', { className: 'bar', style: 'justify-content:start;margin:0' }, extra, names.map(n => field(n, cell('', v => { values[n] = v; })))),
    el('div', { className: 'bar' }, closeButton(), el('button', { className: 'do', textContent: button, onclick: go })));
  $('dialog').querySelector('input').focus();
  $('dialog').onkeydown = e => {
    if (e.key !== 'Enter' || e.target.tagName === 'BUTTON') return;
    const inputs = [...$('dialog').querySelectorAll('input')], next = inputs[inputs.indexOf(e.target) + 1];
    next ? next.focus() : go();
  };
}
function openSolve() {
  if (state.mode !== 'Calculate') return complain('SOLVE works in Calculate mode');
  const text = currentText();
  if (!text) return;
  const names = variablesIn(text), values = {};
  if (!names.length) return complain('SOLVE needs an equation with a letter in it, such as x^2 = 2x + 3');
  let variable = names.includes('x') ? 'x' : names[0];
  const go = async () => {
    const reply = await ask('solve', { text, variable, start: values['Start searching from'] || '0' });
    closeDialog();
    if (reply.error) return complain(reply.error);
    const [root, gap] = reply.rows;
    state.memory[variable] = state.memory.Ans = root.value;
    (state.tape.Calculate ??= []).push({ text, line: isLine(), answers: [{ ...root, latex: root.latex,
      note: `Solution for ${variable}.${gap.latex === '0' ? '' : ' The two sides still differ slightly, so check this answer.'} There may be others: try another starting value.` }] });
    $('entry').firstChild.value = form({}).draft = '';
    save(); drawTape();
  };
  ask4(['Start searching from'], values, go, 'Solve', 'Solve', field('Find', choice(names, variable, v => { variable = v; })));
}
function openSettings() {
  openDialog('Settings', Object.entries(SETTINGS).map(([key, [label, options]]) => el('label', { className: 'setting' }, label,
    choice(options, set(key), v => { state.settings[key] = v; save(); draw(); }))),
  el('div', { className: 'bar' }, el('button', { className: 'plain', textContent: 'Restore defaults',
    onclick: () => { state.settings = defaults().settings; save(); draw(); openSettings(); } }), closeButton()));
}

// ---------- drawing ----------
function drawStatus() {
  const cycle = () => { const o = SETTINGS.angle[1]; state.settings.angle = o[(o.indexOf(set('angle')) + 1) % 3]; save(); drawStatus(); };
  $('status').replaceChildren(el('button', { textContent: set('angle'), title: 'Change angle unit', onclick: cycle }),
    el('button', { textContent: set('number'), title: 'Number format', onclick: openSettings }),
    el('button', { textContent: set('io'), title: 'Input and output', onclick: openSettings }),
    state.memory.M && state.memory.M !== '0' ? el('button', { textContent: 'M', title: 'M holds a value', onclick: () => openMemory(false) }) : '',
    SCREENS[state.mode] && !['Matrix', 'Vector'].includes(state.mode) ? ''
      : el('button', { className: 'clear', textContent: 'Clear history', onclick: () => { state.tape[state.mode] = []; save(); drawTape(); } }));
}
function drawKeys() {
  const typing = ['Calculate', 'Complex', 'Matrix', 'Vector', 'Table'].includes(state.mode);
  $('keys').hidden = !typing;
  $('keys').style.display = typing ? '' : 'none';
  const usable = keys => keys.filter(k => !isLine() || k[2] || k[1].startsWith('menu:'));
  const group = (title, keys, extra) => el('div', { className: extra ? 'extra' : '' }, title && el('h2', { textContent: title }),
    el('div', { className: 'pad' }, usable(keys).map(k => keyButton(k))));
  $('keys').replaceChildren(...(MODE_KEYS[state.mode.toLowerCase()] ? [group('', MODE_KEYS[state.mode.toLowerCase()], true)] : []),
    ...Object.entries(KEYS).map(([title, keys]) => group(title, keys)));
}
function draw() {
  const calculating = ['Calculate', 'Complex', 'Matrix', 'Vector'].includes(state.mode);
  document.body.className = calculating ? '' : 'form';
  $('modes').replaceChildren(...MODES.map((mode, i) => el('button', { onclick: () => go(mode), title: `Alt+${'123456789ABC'[i]}`,
    ...(mode === state.mode && { 'aria-current': 'page' }) }, mode, el('kbd', { textContent: '123456789ABC'[i] }))),
  el('button', { className: 'settings', onclick: openSettings }, 'Settings'));
  work = null;
  select(null);
  $('panel').replaceChildren();
  $('entry').replaceChildren();
  drawStatus();
  drawKeys();
  if (calculating) { openEntry(); drawTape(); }
  SCREENS[state.mode]?.();
  if (!calculating && !['Base-N', 'Table', 'Spreadsheet'].includes(state.mode)) $('panel').querySelector('input.cell')?.focus();
}
function go(mode) { state.mode = mode; replay = 0; save(); draw(); }

$('actions').append(...ACTIONS.map(([label, title, action], i) => el('button', { title, tabIndex: -1,
  onmousedown: e => e.preventDefault(), onclick: action }, label, el('kbd', { textContent: `F${i + 1}` }))));
// Clicking an empty part of the screen keeps the cursor where it was
$('screen').addEventListener('mousedown', event => {
  if (!event.target.closest('math-field, input, select, button, label')) event.preventDefault();
});
addEventListener('keydown', event => {
  const action = /^F(\d+)$/.exec(event.key);
  if (action && ACTIONS[action[1] - 1] && !$('dialog').open) { event.preventDefault(); ACTIONS[action[1] - 1][2](); }
  const mode = event.altKey && '123456789ABC'.indexOf(event.code.replace(/Digit|Key|Numpad/, ''));
  if (event.altKey && mode >= 0 && !$('dialog').open) { event.preventDefault(); event.stopPropagation(); go(MODES[mode]); }
}, { capture: true });

customElements.whenDefined('math-field').then(() => {
  MathfieldElement.fontsDirectory = new URL('mathlive/fonts', location).href;
  MathfieldElement.soundsDirectory = null;
  draw();
});
