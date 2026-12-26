// Function keys: [label, what goes in the maths editor, what goes in one-line input, name, how to type it]
// #@ is whatever comes before the cursor, #? is an empty box.
const KEYS = {
  'Powers and roots': [
    ['\\textstyle\\frac{□}{□}', '\\frac{#@}{#?}', '/', 'Fraction', '/'],
    ['\\textstyle□\\frac{□}{□}', '#@\\dfrac{#?}{#?}', '', 'Mixed fraction'],
    ['\\sqrt{□}', '\\sqrt{#?}', 'sqrt(', 'Square root', 'sqrt'],
    ['\\sqrt[3]{□}', '\\sqrt[3]{#?}', 'cbrt(', 'Cube root', 'cbrt'],
    ['\\sqrt[□]{□}', '\\sqrt[#?]{#?}', '^(1/', 'Any root'],
    ['x^2', '#@^{2}', '^2', 'Square', '^2'],
    ['x^{□}', '#@^{#?}', '^', 'Power', '^'],
    ['x^{-1}', '#@^{-1}', '^-1', 'Reciprocal'],
    ['{\\times}10^{□}', '\\EE^{#?}', 'E', 'Standard form', 'EE'],
    ['e^{□}', 'e^{#?}', 'e^', 'Exponential', 'e^'],
  ],
  'Calculus and logs': [
    ['\\textstyle\\int_{□}^{□}', '\\int_{#?}^{#?}#?\\,dx', 'int(', 'Integral between limits. Clear both limits for the general integral', 'int'],
    ['\\int dx', '\\int #?\\,dx', 'int(', 'General integral, + c'],
    ['\\textstyle\\frac{d}{dx}|_{□}', '\\frac{d}{dx}\\left(#?\\right)\\Big|_{x=#?}', '', 'Gradient at a point', 'ddx'],
    ['\\textstyle\\frac{d}{dx}', '\\frac{d}{dx}\\left(#?\\right)', '', 'Derivative as a formula'],
    ['\\textstyle\\sum_{x=□}^{□}', '\\sum_{x=#?}^{#?}\\left(#?\\right)', 'sum(', 'Sum of a series', 'sum'],
    ['\\textstyle\\prod_{x=□}^{□}', '\\prod_{x=#?}^{#?}\\left(#?\\right)', 'prod(', 'Product of a series', 'prod'],
    ['\\ln', '\\ln\\left(#?\\right)', 'ln(', 'Natural log', 'ln'],
    ['\\log', '\\log\\left(#?\\right)', 'log(', 'Log base 10', 'log'],
    ['\\log_{□}', '\\log_{#?}\\left(#?\\right)', 'log(', 'Log to any base. One-line input: log(base, value)', 'log_'],
    ['|x|', '\\left|#?\\right|', 'Abs(', 'Absolute value', '|'],
  ],
  'Trigonometry': [
    ['\\sin', '\\sin\\left(#?\\right)', 'sin(', 'Sine', 'sin'],
    ['\\cos', '\\cos\\left(#?\\right)', 'cos(', 'Cosine', 'cos'],
    ['\\tan', '\\tan\\left(#?\\right)', 'tan(', 'Tangent', 'tan'],
    ['\\sin^{-1}', '\\sin^{-1}\\left(#?\\right)', 'asin(', 'Inverse sine', 'asin'],
    ['\\cos^{-1}', '\\cos^{-1}\\left(#?\\right)', 'acos(', 'Inverse cosine', 'acos'],
    ['\\tan^{-1}', '\\tan^{-1}\\left(#?\\right)', 'atan(', 'Inverse tangent', 'atan'],
    ['\\text{hyp}', 'menu:hyp', '', 'Hyperbolic functions'],
    ['°\\,′\\,″', '#@\\degree#?\\prime#?\\doubleprime', '°', 'Degrees, minutes, seconds'],
    ['\\text{units}', 'menu:angle', '', 'Mark a value as degrees, radians or gradians'],
    ['\\pi', '\\pi', 'pi', 'Pi', 'pi'],
  ],
  'Counting and numbers': [
    ['x!', '#@!', '!', 'Factorial', '!'],
    ['\\mathbf{C}', '\\nCr', 'nCr', 'Combinations, as in 5 nCr 2', 'nCr'],
    ['\\mathbf{P}', '\\nPr', 'nPr', 'Permutations, as in 5 nPr 2', 'nPr'],
    ['\\%', '\\%', '%', 'Percent', '%'],
    ['\\div', '\\div', '÷', 'Divide, on one line', ':/'],
    ['\\text{more}', 'menu:numbers', '', 'Random numbers, factors, rounding, coordinates'],
    ['\\text{k, µ}', 'menu:engineer', '', 'Engineering symbols'],
    ['\\text{Ans}', '\\Ans', 'Ans', 'Last answer', 'Ans'],
    ['\\text{Pre}', '\\PreAns', 'PreAns', 'The answer before last'],
    ['\\text{Mem}', 'menu:memory', '', 'Memories: see, use or clear'],
  ],
};

const named = (name, label = name) => [`\\text{${label}}`, `\\operatorname{${name}}\\left(#?\\right)`, `${name}(`];
const pair = (name, label = name) => [`\\text{${label}}`, `\\operatorname{${name}}\\left(#?,#?\\right)`, `${name}(`];
const unit = (symbol, name) => [`\\mathrm{${symbol}}`, `\\mathrm{${symbol}}`, '', name];

const MENUS = {
  hyp: ['Hyperbolic functions', ['sinh', 'cosh', 'tanh'].flatMap(f => [
    [`\\${f}`, `\\${f}\\left(#?\\right)`, `${f}(`], [`\\${f}^{-1}`, `\\${f}^{-1}\\left(#?\\right)`, `a${f}(`]])],
  angle: ['Angle units', [['°', '#@\\degree', '°', 'Degrees'], unit('rad', 'Radians'), unit('gra', 'Gradians')]],
  engineer: ['Engineering symbols', [unit('k', 'Kilo, 10³'), unit('M', 'Mega, 10⁶'), unit('G', 'Giga, 10⁹'),
    unit('T', 'Tera, 10¹²'), unit('P', 'Peta, 10¹⁵'), unit('E', 'Exa, 10¹⁸'), unit('m', 'Milli, 10⁻³'),
    unit('\\mu', 'Micro, 10⁻⁶'), unit('n', 'Nano, 10⁻⁹'), unit('p', 'Pico, 10⁻¹²'), unit('f', 'Femto, 10⁻¹⁵')]],
  numbers: ['Numbers', [
    [...pair('GCD'), 'Highest common factor'], [...pair('LCM'), 'Lowest common multiple'],
    ['\\text{÷R}', '\\operatorname{divR}', 'divR', 'Quotient and remainder'],
    ['\\text{Ran#}', '\\Ran', 'Ran#', 'Random number from 0 to 0.999'],
    [...pair('RanInt', 'RanInt#'), 'Random whole number between two values'],
    [...named('Int'), 'Whole number part'], [...named('Intg'), 'Largest whole number not above the value'],
    [...named('Rnd'), 'Round to the displayed digits'],
    ['\\text{Pol}', 'Pol\\left(#?,#?\\right)', 'Pol(', 'x, y to r, θ'],
    ['\\text{Rec}', 'Rec\\left(#?,#?\\right)', 'Rec(', 'r, θ to x, y'],
    [...named('P'), 'Normal area below t'], [...named('Q'), 'Normal area from 0 to t'], [...named('R'), 'Normal area above t'],
  ]],
};

// Extra keys that only make sense in one mode
const MODE_KEYS = {
  complex: [['i', 'i', 'i', 'Imaginary unit', 'i'], ['\\angle', '\\angle', '∠', 'Polar form, as in 2∠45', '<'],
    named('Arg'), named('Conjg'), named('ReP'), named('ImP')],
  matrix: [...'ABCD'].map(l => [`\\text{Mat${l}}`, `\\Mat${l}`, `Mat${l}`]).concat(
    [['\\text{MatAns}', '\\MatAns', 'MatAns']], ['Det', 'Trn', 'Identity', 'Ref', 'Rref'].map(n => named(n))),
  vector: [...'ABCD'].map(l => [`\\text{Vct${l}}`, `\\Vct${l}`, `Vct${l}`]).concat(
    [['\\text{VctAns}', '\\VctAns', 'VctAns'], ['\\bullet', '\\cdot', '•', 'Dot product'],
      ['\\times', '\\times', '×', 'Cross product', '*']], [pair('Angle'), named('UnitV')]),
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
