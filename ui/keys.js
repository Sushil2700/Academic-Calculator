// Text shown on a key or button: plain words, or maths when it starts with $
// Function keys: [what the key shows, what goes in the maths editor, what goes in one-line input, name, how to type it]
// #@ is whatever comes before the cursor, #? is an empty box.
const DEGREES = ['° ′ ″', '#@\\degree#?\\prime#?\\doubleprime', '°', 'Degrees, minutes, seconds'];
const func = (name, typed = name, line = name) => [`$\\${name}`, `\\${name}\\left(#?\\right)`, `${line}(`, '', typed];
const inverse = name => [`$\\${name}^{-1}`, `\\${name}^{-1}\\left(#?\\right)`, `a${name}(`, `Inverse ${name}`, `a${name}`];

// Two rows of [key, its second function]. SHIFT and OPTN go in front of them.
const PAD = [[
  [['$\\textstyle\\frac{□}{□}', '\\frac{#@}{#?}', '/', 'Fraction', '/'],
    ['$□\\,{}^{□}\\!/\\!{}_{□}', '#@\\dfrac{#?}{#?}', '', 'Mixed fraction']],
  [['$\\sqrt{□}', '\\sqrt{#?}', 'sqrt(', 'Square root', 'sqrt'], ['$\\sqrt[3]{□}', '\\sqrt[3]{#?}', 'cbrt(', 'Cube root', 'cbrt']],
  [['$x^2', '#@^{2}', '^2', 'Square', '^2'], ['$x^{-1}', '#@^{-1}', '^-1', 'Reciprocal']],
  [['$x^{□}', '#@^{#?}', '^', 'Power', '^'], ['$\\sqrt[□]{□}', '\\sqrt[#?]{#?}', '^(1/', 'Any root']],
  [['${\\times}10^{□}', '\\EE^{#?}', 'E', 'Standard form', 'EE']],
  [func('log'), ['$\\log_{□}', '\\log_{#?}\\left(#?\\right)', 'log(', 'Log to any base. One-line input: log(base, value)', 'log_']],
  [func('ln'), ['$e^{□}', 'e^{#?}', 'e^', 'Exponential', 'e^']],
  [['$\\textstyle\\int_{□}^{□}', '\\int_{#?}^{#?}#?\\,dx', 'int(', 'Integral between limits', 'int'],
    ['$\\textstyle\\int\\!□\\,dx', '\\int #?\\,dx', 'int(', 'General integral, + c']],
  [['$\\textstyle\\frac{d}{dx}|_{x=□}', '\\frac{d}{dx}\\left(#?\\right)\\Big|_{x=#?}', '', 'Gradient at a point', 'ddx'],
    ['$d/dx', '\\frac{d}{dx}\\left(#?\\right)', '', 'Derivative as a formula']],
], [
  ...['sin', 'cos', 'tan'].map(f => [func(f), inverse(f)]),
  [['$\\pi', '\\pi', 'pi', 'Pi', 'pi']],
  [['$x!', '#@!', '!', 'Factorial', '!'], ['$\\%', '\\%', '%', 'Percent', '%']],
  [['$n\\mathrm{C}r', '\\nCr', 'nCr', 'Combinations, as in 5 nCr 2', 'nCr'], ['$n\\mathrm{P}r', '\\nPr', 'nPr', 'Permutations, as in 5 nPr 2', 'nPr']],
  [['$|x|', '\\left|#?\\right|', 'Abs(', 'Absolute value', '|'], ['$\\div', '\\div', '÷', 'Divide, on one line', ':/']],
  [['$\\Sigma', '\\sum_{x=#?}^{#?}\\left(#?\\right)', 'sum(', 'Sum of a series', 'sum'],
    ['$\\Pi', '\\prod_{x=#?}^{#?}\\left(#?\\right)', 'prod(', 'Product of a series', 'prod']],
  [['Ans', '\\Ans', 'Ans', 'Last answer', 'Ans'], ['Pre', '\\PreAns', 'PreAns', 'The answer before last', 'PreAns']],
]];

const named = (name, label = name, about) => [label, `\\operatorname{${name}}\\left(#?\\right)`, `${name}(`, about];
const pair = (name, label = name, about) => [label, `\\operatorname{${name}}\\left(#?,#?\\right)`, `${name}(`, about];
const unit = (symbol, name) => [`$\\mathrm{${symbol}}`, `\\mathrm{${symbol}}`, '', name];

const OPTN = {
  Hyperbolic: ['sinh', 'cosh', 'tanh'].flatMap(f => [func(f), inverse(f)]),
  Units: [['$°', '#@\\degree', '°', 'Degrees'], unit('rad', 'Radians'), unit('gra', 'Gradians')],
  'Engineering symbols': [unit('k', 'Kilo, 10³'), unit('M', 'Mega, 10⁶'), unit('G', 'Giga, 10⁹'),
    unit('T', 'Tera, 10¹²'), unit('P', 'Peta, 10¹⁵'), unit('E', 'Exa, 10¹⁸'), unit('m', 'Milli, 10⁻³'),
    unit('\\mu', 'Micro, 10⁻⁶'), unit('n', 'Nano, 10⁻⁹'), unit('p', 'Pico, 10⁻¹²'), unit('f', 'Femto, 10⁻¹⁵')],
  Other: [pair('GCD', 'GCD', 'Highest common factor'), pair('LCM', 'LCM', 'Lowest common multiple'),
    ['÷R', '\\operatorname{divR}', 'divR', 'Quotient and remainder'],
    ['Ran#', '\\Ran', 'Ran#', 'Random number from 0 to 0.999'],
    pair('RanInt', 'RanInt#', 'Random whole number between two values'),
    named('Int', 'Int', 'Whole number part'), named('Intg', 'Intg', 'Largest whole number not above the value'),
    named('Rnd', 'Rnd', 'Round to the displayed digits'),
    ['Pol', 'Pol\\left(#?,#?\\right)', 'Pol(', 'x, y to r, θ'], ['Rec', 'Rec\\left(#?,#?\\right)', 'Rec(', 'r, θ to x, y'],
    named('P', 'P', 'Normal area below t'), named('Q', 'Q', 'Normal area from 0 to t'), named('R', 'R', 'Normal area above t')],
};

// The extra row of keys in some modes
const registers = kind => [...'ABCD', 'Ans'].map(end => [kind + end, `\\${kind}${end}`, kind + end]);
const MODE_KEYS = {
  Complex: [['$i', 'i', 'i', 'Imaginary unit', 'i'], ['$\\angle', '\\angle', '∠', 'Polar form, as in 2∠45', '<'],
    named('Arg'), named('Conjg'), named('ReP'), named('ImP')],
  Matrix: [...registers('Mat'), ...['Det', 'Trn', 'Identity', 'Ref', 'Rref'].map(n => named(n))],
  Vector: [...registers('Vct'), ['$\\bullet', '\\cdot', '•', 'Dot product'],
    ['$\\times', '\\times', '×', 'Cross product', '*'], pair('Angle'), named('UnitV')],
  Spreadsheet: ['Sum', 'Mean', 'Min', 'Max'].map(n => named(n)),
};

const MACROS = { EE: '{\\times}10', Ans: '\\text{Ans}', PreAns: '\\text{PreAns}', Ran: '\\text{Ran#}',
  nCr: '\\mathbf{C}', nPr: '\\mathbf{P}' };
for (const kind of ['Mat', 'Vct'])
  for (const end of ['A', 'B', 'C', 'D', 'Ans']) MACROS[kind + end] = `\\text{${kind}${end}}`;

// Words that turn into symbols as you type
const TYPED = {
  '*': '\\times', '<': '\\angle', ':/': '\\div', pi: '\\pi', sqrt: '\\sqrt{#?}', cbrt: '\\sqrt[3]{#?}', EE: '\\EE^{#?}',
  int: '\\int_{#?}^{#?}#?\\,dx', sum: '\\sum_{x=#?}^{#?}\\left(#?\\right)', prod: '\\prod_{x=#?}^{#?}\\left(#?\\right)',
  ddx: '\\frac{d}{dx}\\left(#?\\right)\\Big|_{x=#?}', ln: '\\ln', log: '\\log', deg: '\\degree', '°': '\\degree',
  nCr: '\\nCr', nPr: '\\nPr', Ans: '\\Ans', PreAns: '\\PreAns',
  GCD: '\\operatorname{GCD}', LCM: '\\operatorname{LCM}', Det: '\\operatorname{Det}', Trn: '\\operatorname{Trn}',
  Arg: '\\operatorname{Arg}', Conjg: '\\operatorname{Conjg}', RanInt: '\\operatorname{RanInt}',
};
for (const f of ['sin', 'cos', 'tan', 'sinh', 'cosh', 'tanh']) { TYPED[f] = `\\${f}`; TYPED['a' + f] = `\\${f}^{-1}`; }
for (const name in MACROS) if (/^(Mat|Vct)/.test(name)) TYPED[name] = '\\' + name;

// Modes in order, each with its icon: maths, or a path in a 24 by 24 box
const ICONS = {
  Calculate: 'M3.5 7.5h6M6.5 4.5v6M14.5 7.5h6M4.4 14.9l4.2 4.2M8.6 14.9l-4.2 4.2M14.5 17h6M17.5 13.9v.1M17.5 20v.1',
  Complex: '$i', 'Base-N': '$10_2',
  Matrix: 'M7 4H4v16h3M17 4h3v16h-3M9.5 9v.1M14.5 9v.1M9.5 15v.1M14.5 15v.1',
  Vector: 'M5 19L19 5M11.5 5H19v7.5',
  Statistics: 'M3 20h18M4.5 20v-6h5v6M9.5 20V5h5v15M14.5 20V10h5v10',
  Distribution: 'M2.5 20h19M3 18c5 0 5.5-12.5 9-12.5S16 18 21 18',
  Spreadsheet: 'M3.5 4.5h17v15h-17zM3.5 9.5h17M3.5 14.5h17M9 4.5v15M14.8 4.5v15',
  Table: 'M3.5 8.5h17M10 4v16M5.5 12.5h1.5M5.5 17h1.5M13.5 12.5h5M13.5 17h5',
  Equation: '$x{=}', Inequality: '$x{>}', Ratio: '$a{:}b',
  Settings: 'M3.5 7h9M17.5 7h3M3.5 17h3M11.5 17h9M12.5 7a2.5 2.5 0 1 0 5 0a2.5 2.5 0 1 0-5 0M6.5 17a2.5 2.5 0 1 0 5 0a2.5 2.5 0 1 0-5 0',
};
