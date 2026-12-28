"""Reads what is on the display, works it out, and formats the answer.

Input is either LaTeX from the maths editor or one-line text such as sqrt(2)/3.
Values are sympy numbers: exact where a Casio would stay exact, otherwise decimals.
"""
import math
import random
import re
from decimal import ROUND_HALF_UP, Decimal

import mpmath as mp
import sympy as sp

DIGITS = 25
mp.mp.dps = DIGITS
x_symbol = sp.Symbol('x', real=True)
constant = sp.Symbol('c', real=True)  # the + c of an antiderivative


class CalcError(Exception):
    pass


def math_error():
    raise CalcError('Math ERROR')


def syntax_error():
    raise CalcError('Syntax ERROR')


# ---------- numbers ----------

def to_float(v):
    return sp.N(v, DIGITS)


def to_mp(v):
    return mp.mpf(str(to_float(v)))


def surd_terms(v):
    """[(fraction, root)] when v looks like a/b, k*pi or a*sqrt(b) + c*sqrt(d); else None."""
    v = sp.expand(sp.radsimp(v))
    terms = []
    for term in sp.Add.make_args(v):
        coef, root = term.as_coeff_Mul()
        is_sqrt = root.is_Pow and root.exp == sp.S.Half and root.base.is_Integer
        if not (coef.is_Rational and (root == 1 or root == sp.pi or is_sqrt)):
            return None
        terms.append((coef, root))
    if len(terms) > 2 or (len(terms) == 2 and any(r == sp.pi for _, r in terms)):
        return None
    return terms


def tidy_real(v):
    if v.is_Rational:
        big = max(abs(v.p), v.q) > 10**40
        return to_float(v) if big and not v.is_Integer else v
    if not v.is_Float:
        terms = surd_terms(v)
        if terms:
            return sp.Add(*[c * r for c, r in terms])
        v = to_float(v)
    nearest = sp.Integer(round(v)) if abs(v) < 10**15 else None
    if nearest is not None and abs(v - nearest) <= sp.Float('1e-19') * abs(nearest):
        return nearest
    return v


def tidy(v, env):
    """Check a result is a legal calculator number and keep it in a simple form."""
    if isinstance(v, sp.MatrixBase):
        return v.applyfunc(lambda e: tidy(e, env))
    v = sp.sympify(v)
    if env.symbolic:
        return v
    if v.has(sp.nan, sp.zoo, sp.oo, -sp.oo):
        math_error()
    if v.is_Rational or v.is_Float:
        re_part, im_part = v, sp.Integer(0)
    elif v.has(sp.I) or v.is_real is not True:
        re_part, im_part = (v if v.is_Add or v.is_Mul else to_float(v)).as_real_imag()
        re_part, im_part = tidy_real(re_part), tidy_real(im_part)
        if abs(to_float(im_part)) < 1e-20 * abs(to_float(re_part)):
            im_part = sp.Integer(0)
    else:
        re_part, im_part = tidy_real(v), sp.Integer(0)
    if im_part != 0 and not env.complex:
        math_error()
    if max(abs(to_float(re_part)), abs(to_float(im_part))) >= 1e100:
        math_error()
    re_part, im_part = (0 if abs(to_float(part)) < 1e-99 else part for part in (re_part, im_part))
    return re_part + im_part * sp.I


# ---------- operations ----------

class Env:
    """Everything an expression needs to know about while it is evaluated."""

    def __init__(self, setup=None, names=None, mode='calculate', symbolic=False, cell=None):
        self.setup = setup or {}
        self.names = names or {}
        self.mode = mode
        self.complex = mode == 'complex'
        self.symbolic = symbolic
        self.cell = cell
        half_turn = {'Deg': 180, 'Rad': sp.pi, 'Gra': 200}[self.setup.get('angle', 'Deg')]
        self.to_rad = 1 if symbolic else sp.pi / half_turn  # algebra is always in radians

    def with_x(self, value, symbolic=False):
        env = Env(self.setup, {**self.names, 'x': value}, self.mode, symbolic, self.cell)
        return env


def is_matrix(v):
    return isinstance(v, sp.MatrixBase)


def add(a, b, env):
    if is_matrix(a) != is_matrix(b):
        math_error()
    if is_matrix(a) and a.shape != b.shape:
        raise CalcError('Dimension ERROR')
    total = a + b
    if is_matrix(a) or env.symbolic:
        return total
    # Hide rounding dust such as ln(e) - 1 = 1e-26
    parts = total.as_real_imag() if env.complex else (total, 0)
    real, imaginary = (0 if p and p.is_Float and abs(p) < abs(to_float(a)) * sp.Float('1e-20') else p for p in parts)
    return real + imaginary * sp.I


def multiply(a, b, env):
    if is_matrix(a) and is_matrix(b):
        if env.mode == 'vector':
            return cross(a, b)
        if a.cols != b.rows:
            raise CalcError('Dimension ERROR')
    return a * b


def cross(a, b):
    if a.shape != b.shape:
        raise CalcError('Dimension ERROR')
    pad = lambda v: sp.Matrix(list(v) + [0] * (3 - len(v)))
    return pad(a).cross(pad(b))


def dot(a, b):
    if a.shape != b.shape:
        raise CalcError('Dimension ERROR')
    return a.dot(b)


def divide(a, b, env):
    if is_matrix(b) or (not env.symbolic and b.is_zero):
        math_error()
    return a / b


def power(a, b, env):
    if env.symbolic:
        return a**b
    if is_matrix(a):
        if a.rows != a.cols:
            raise CalcError('Dimension ERROR')
        if b not in (-1, 2, 3) or (b == -1 and a.det() == 0):
            math_error()
        return a**b
    # sympy says 0.0 == 0 is false, so ask is_zero
    if is_matrix(b) or (a.is_zero and sp.re(b) <= 0):
        math_error()
    if a.is_zero:
        return sp.Integer(0)
    size = sp.re(b) * sp.log(abs(to_float(a)), 10)
    if size >= 100:
        math_error()
    if size < -100:
        return sp.Integer(0)
    if b.is_Integer:
        # Large powers of awkward fractions or surds go decimal, to stay quick
        simple = a.is_Integer or abs(b) <= 20
        return sp.expand((a if simple else to_float(a))**b)
    if b.is_Rational and b.q % 2 and a.is_real and a < 0 and not env.complex:
        root = (-a)**b
        return -root if b.p % 2 else root
    return a**b


def factorial(n, env):
    if not n.is_Integer or not 0 <= n <= 69:
        math_error()
    return sp.factorial(n)


def choose(n, r, ordered):
    if not (n.is_Integer and r.is_Integer and 0 <= r <= n < 10**10):
        math_error()
    k = r if ordered else min(r, n - r)
    if k > 400:
        math_error()
    return sp.ff(n, k) if ordered else sp.ff(n, k) / sp.factorial(k)


def trig(fn):
    def run(env, a):
        angle = a * env.to_rad
        if fn is sp.tan and sp.cos(angle) == 0:
            math_error()
        return fn(angle).rewrite(sp.sqrt) if (angle * 12 / sp.pi).is_Integer else fn(angle)
    return run


def inverse_trig(fn):
    return lambda env, a: fn(a) / env.to_rad


def plain(fn):
    return lambda env, *args: fn(*args)


def log(env, a, base=None):
    if a.is_zero or base in (0, 1) or (base is not None and base.is_negative and not env.complex):
        math_error()
    return sp.log(a) if base is None else sp.log(a) / sp.log(base)


def whole(fn):
    def run(env, *args):
        if not all(a.is_Integer for a in args):
            math_error()
        return fn(*args)
    return run


def absolute(env, a):
    if is_matrix(a):
        return sp.sqrt(a.dot(a)) if env.mode == 'vector' else a.applyfunc(sp.Abs)
    return sp.Abs(a)


def random_integer(low, high):
    if low >= high:
        math_error()
    return sp.Integer(random.randint(int(low), int(high)))


def round_to_display(env, a):
    return sp.Rational(str(rounded(a, env.setup)))


def square_only(fn):
    def run(env, m):
        if not is_matrix(m) or m.rows != m.cols:
            raise CalcError('Dimension ERROR')
        return fn(m)
    return run


def angle_between(env, a, b):
    return sp.acos(dot(a, b) / (a.norm() * b.norm())) / env.to_rad


def normal_area(low, high):
    return sp.Float(mp.ncdf(high) - mp.ncdf(low), DIGITS)


def argument(env, z):
    return sp.atan2(*reversed(z.as_real_imag())) / env.to_rad


FUNCTIONS = {
    'sin': trig(sp.sin), 'cos': trig(sp.cos), 'tan': trig(sp.tan),
    'asin': inverse_trig(sp.asin), 'acos': inverse_trig(sp.acos), 'atan': inverse_trig(sp.atan),
    'sinh': plain(sp.sinh), 'cosh': plain(sp.cosh), 'tanh': plain(sp.tanh),
    'asinh': plain(sp.asinh), 'acosh': plain(sp.acosh), 'atanh': plain(sp.atanh),
    'ln': log, 'exp': lambda env, a: power(sp.E, a, env),
    'log': lambda env, a, b=None: log(env, a, sp.Integer(10)) if b is None else log(env, b, a),
    'sqrt': plain(sp.sqrt), 'cbrt': lambda env, a: power(a, sp.Rational(1, 3), env),
    'Abs': absolute, 'Int': plain(lambda a: sp.Integer(int(a))), 'Intg': plain(sp.floor),
    'GCD': whole(sp.gcd), 'LCM': whole(sp.lcm), 'Rnd': round_to_display,
    'RanInt': whole(random_integer),
    'Det': square_only(lambda m: m.det()), 'Trn': plain(lambda m: m.T),
    'Ref': plain(lambda m: row_echelon(m)), 'Rref': plain(lambda m: m.rref()[0]),
    'Identity': whole(lambda n: sp.eye(int(n)) if 1 <= n <= 4 else math_error()),
    'Angle': angle_between, 'UnitV': plain(lambda v: v / v.norm()),
    'Arg': argument, 'Conjg': plain(sp.conjugate), 'ReP': plain(sp.re), 'ImP': plain(sp.im),
    'P': plain(lambda t: normal_area(-mp.inf, t)), 'Q': plain(lambda t: abs(normal_area(0, t))),
    'R': plain(lambda t: normal_area(-mp.inf, -t)),
    'Sum': plain(lambda *a: sum(a)), 'Mean': plain(lambda *a: sum(a) / sp.Integer(len(a))),
    'Min': plain(min), 'Max': plain(max),
}


def row_echelon(m):
    m, row = m.as_mutable(), 0
    for col in range(m.cols):
        pivot = next((r for r in range(row, m.rows) if m[r, col] != 0), None)
        if pivot is None:
            continue
        m.row_swap(row, pivot)
        m[row, :] = m[row, :] / m[row, col]
        for r in range(row + 1, m.rows):
            m[r, :] = m[r, :] - m[row, :] * m[r, col]
        row += 1
        if row == m.rows:
            break
    return m


# ---------- calculus ----------

def number_function(body, env):
    """Turn a parsed expression in x into an ordinary mpmath function."""
    def f(x):
        value = body(env.with_x(sp.Float(x, DIGITS)))
        return to_mp(value)
    return f


def integrate(body, low, high, env):
    if low is None:
        answer = sp.integrate(body(env.with_x(x_symbol, symbolic=True)), x_symbol)
        elementary = (sp.log, sp.exp, sp.Abs, sp.sign, sp.functions.elementary.trigonometric.TrigonometricFunction,
                      sp.functions.elementary.trigonometric.InverseTrigonometricFunction,
                      sp.functions.elementary.hyperbolic.HyperbolicFunction,
                      sp.functions.elementary.hyperbolic.InverseHyperbolicFunction)
        if answer.has(sp.Integral) or any(not isinstance(f, elementary)
                                          for f in answer.atoms(sp.Function)):
            raise CalcError('No antiderivative found. Add limits for a numerical answer')
        return answer.replace(sp.log, lambda a: sp.log(sp.Abs(a))) + constant
    low, high = to_mp(low), to_mp(high)
    f = number_function(body, env)
    points = mp.linspace(low, high, 5)
    pieces = list(zip(points, points[1:]))
    size = mp.fsum(abs(gauss(lambda x: abs(f(x)), a, b)) for a, b in pieces)  # what counts as a small error
    try:
        value = mp.fsum(split_integral(f, a, b, gauss(f, a, b), size) for a, b in pieces)
    except CalcError:
        # The curve may still have a finite area up to a vertical edge, like 1/sqrt(x) from 0
        value, error = mp.quad(f, points, error=True)
        if error > 1e-9 * abs(value):
            raise
    return near_fraction(sp.Float(value, DIGITS), size * mp.mpf('1e-15'))


GAUSS_POINTS = mp.calculus.quadrature.GaussLegendre(mp.mp).calc_nodes(3, mp.mp.prec)


def gauss(f, low, high):
    half, middle = (high - low) / 2, (high + low) / 2
    return half * mp.fsum(w * f(middle + half * x) for x, w in GAUSS_POINTS)


def split_integral(f, low, high, whole, size, depth=45):
    """Keep cutting where the curve is awkward, such as the corner of |x - 1|."""
    cut = low + (high - low) * mp.mpf('0.382')  # off centre, so 1/x from -1 to 1 cannot cancel out
    left, right = gauss(f, low, cut), gauss(f, cut, high)
    if abs(left + right - whole) <= 1e-13 * size:
        return left + right
    if depth == 0:
        raise CalcError('Time Out: this integral does not settle')
    return split_integral(f, low, cut, left, size, depth - 1) + split_integral(f, cut, high, right, size, depth - 1)


def differentiate(body, at, env):
    if at is None:
        return sp.diff(body(env.with_x(x_symbol, symbolic=True)), x_symbol)
    f = number_function(body, env)
    at = to_mp(at)
    f(at)  # an error here means there is no gradient either
    best, error, last = None, mp.inf, None
    for k in range(22):  # shorten the step, and keep the answer that settles best
        h = max(1, abs(at)) * mp.mpf('0.0137') / 5**k
        try:
            slope = (8 * (f(at + h) - f(at - h)) - (f(at + 2 * h) - f(at - 2 * h))) / (12 * h)
        except CalcError:
            continue
        if last is not None and abs(slope - last) < error:
            best, error = slope, abs(slope - last)
        elif best is not None and error < 1e-9 * abs(best):
            break  # settled, and now rounding is making it worse
        last = slope
    if best is None or error > 1e-6 * max(1, abs(best)):
        math_error()
    return near_fraction(sp.Float(best, DIGITS), error)


def near_fraction(v, error=0):
    """Numerical methods leave tiny errors, so 0.33333333333334 becomes 1/3."""
    if abs(v) <= 100 * error:
        return sp.Integer(0)
    guess = sp.Rational(str(v)).limit_denominator(1000)
    return guess if abs(v - guess) < 1e-12 * abs(v) else v


def add_up(body, low, high, env, product=False):
    if not (low.is_Integer and high.is_Integer and low <= high):
        math_error()
    if high - low > 20000:
        raise CalcError('Time Out: too many terms')
    total = sp.Integer(int(product))
    for n in range(int(low), int(high) + 1):
        term = body(env.with_x(sp.Integer(n)))
        total = tidy(total * term if product else total + term, env)
    return total


# ---------- parser ----------

CONSTANTS = {'pi': sp.pi, 'e': sp.E, 'i': sp.I}
SUFFIXES = {'~k': 3, '~M': 6, '~G': 9, '~T': 12, '~P': 15, '~E': 18,
            '~m': -3, '~u': -6, '~n': -9, '~p': -12, '~f': -15}
ANGLES = {'°': 180, '~rad': sp.pi, '~gra': 200}
NAMES = (['MatAns', 'VctAns', 'PreAns', 'Ans', 'Ran#']
         + [kind + letter for kind in ('Mat', 'Vct') for letter in 'ABCD'] + list('ABCDEFMxy'))
WORDS = sorted([*FUNCTIONS, *CONSTANTS, *SUFFIXES, *ANGLES, *NAMES, 'frac', 'dfrac', 'int', 'sum',
                'prod', 'nPr', 'nCr', 'divR', 'dot'], key=len, reverse=True)
TOKEN = re.compile('|'.join(map(re.escape, WORDS)) + r'|\d|\S')
CELL = re.compile(r'\$?[A-E]\$?\d+')

REPLACE = [
    (r'\\operatorname\{\\mathrm\{(\w+)\}\}', r'\\operatorname{\1}'),  # how the editor writes names
    (r'\\placeholder\{[^}]*\}', ''), (r'\\(left|right|[bB]igg?[lr]?)(?![a-zA-Z])', ''),
    (r'\\[,!;: ]|~', ' '), (r'\{,\}', ','), (r'\\EE\^?', 'ᴇ'), (r'\\Ran', 'Ran#'),
    (r'\\frac\{d\}\{dx\}', 'δ'), (r'\\(lvert|rvert|vert)', '|'),
    (r'\\(sin|cos|tan)(h?)\^(\{-1\})', r'a\1\2'), (r'\\arc(sin|cos|tan)', r'a\1'),
    (r'\\sqrt\[', '√['), (r'\\doubleprime|\^\{\\prime\\prime\}|\'\'|"|″', '″'),
    (r"\^\{?\\prime\}?|\\prime|'", '′'), (r'\\degree|\^\{?\\circ\}?', '°'),
    (r'\\angle', '∠'), (r'\\times|\*', '×'), (r'\\div(?!R)|/', '÷'), (r'\\cdot|•', 'dot'),
    (r'\\%', '%'), (r'−', '-'), (r'π', 'pi'), (r'√', 'sqrt'), (r'\\exponentialE', 'e'),
    (r'\\imaginaryI', 'i'), (r'\\differentialD', 'd'), (r'\\mathrm\{(\\mu|µ)\}', '~u'),
    (r'\\mathrm\{(\w+)\}', r'~\1'), (r'\\operatorname\{(\w+)\}', r'\1'), (r'\\', ''),
]


def tokenize(text, cells=False):
    for old, new in REPLACE:
        text = re.sub(old, new, text)
    if not cells:
        return TOKEN.findall(text)
    return re.findall(CELL.pattern + '|' + TOKEN.pattern, text)


class Parser:
    """Recursive descent, loosest operator first. Every method returns a function of env."""

    def __init__(self, text, cells=False, line=None):
        self.line = '\\' not in text and '{' not in text if line is None else line
        if self.line:  # 3e5 or 3E5; in a spreadsheet E5 is a cell
            text = re.sub(r'(?<=\d)[e%s](?=[+-]?\d)' % ('' if cells else 'E'), 'ᴇ', text)
        self.tokens = tokenize(text, cells)
        self.at = 0
        self.bars = 0

    # helpers
    def peek(self, offset=0):
        i = self.at + offset
        return self.tokens[i] if i < len(self.tokens) else None

    def take(self, *wanted):
        token = self.peek()
        if token is not None and token in wanted:
            self.at += 1
            return token

    def need(self, token):
        if not self.take(token):
            syntax_error()

    def close(self, token):
        """Closing brackets may be left off at the end, as on the real thing."""
        if self.peek() is not None:
            self.need(token)

    def finish(self, node):
        if self.peek() == '=':
            raise CalcError('Use SOLVE for an equation')
        if self.peek() is not None:
            syntax_error()
        return node

    # grammar
    def sum(self):
        left = self.product()
        while sign := self.take('+', '-'):
            left = self.binary(left, self.product(), add if sign == '+' else
                               lambda a, b, env: add(a, -b, env))
        return left

    def product(self):
        left = self.combination()
        while op := self.take('×', '÷', 'dot'):
            fn = {'×': multiply, '÷': divide, 'dot': lambda a, b, env: dot(a, b)}[op]
            left = self.binary(left, self.combination(), fn)
        return left

    def combination(self):
        left = self.implicit()
        while op := self.take('nPr', 'nCr', '∠'):
            fn = {'nPr': lambda a, b, env: choose(a, b, True),
                  'nCr': lambda a, b, env: choose(a, b, False),
                  '∠': lambda a, b, env: a * (sp.cos(b * env.to_rad)
                                              + sp.I * sp.sin(b * env.to_rad))}[op]
            left = self.binary(left, self.implicit(), fn)
        return left

    def implicit(self):
        """2x, 3(x+1), 2 sin(x): binds tighter than an ordinary × or ÷."""
        left = self.signed()
        while self.starts_value():
            left = self.binary(left, self.postfix(), multiply)
        return left

    def starts_value(self):
        t = self.peek()
        if t is None or t == '|' and self.bars:
            return False
        return (t.isdigit() or t in '.([|√δ' or t in FUNCTIONS or t in CONSTANTS or t in NAMES
                or t in ('frac', 'dfrac', 'int', 'sum', 'prod') or bool(CELL.fullmatch(t)))

    def signed(self):
        if self.take('-'):
            inner = self.signed()
            return lambda env: -inner(env)
        if self.take('+'):
            return self.signed()
        return self.postfix()

    def binary(self, left, right, fn):
        return lambda env: tidy(fn(left(env), right(env), env), env)

    def postfix(self):
        value = self.primary()
        while True:
            token = self.peek()
            if token == '^':
                self.at += 1
                if self.peek() == '{' and self.peek(1) in ('~rad', '~gra'):
                    self.at += 1
                    continue
                value = self.binary(value, self.argument(), power)
            elif token in ANGLES:
                self.at += 1
                value = self.angle(value, token)
                self.take('}')
            elif token in SUFFIXES:
                self.at += 1
                scale = sp.Integer(10)**SUFFIXES[token]
                value = self.unary(value, lambda a, env, s=scale: a * s)
            elif self.take('!'):
                value = self.unary(value, factorial)
            elif self.take('%'):
                value = self.unary(value, lambda a, env: a / 100)
            else:
                return value

    def unary(self, value, fn):
        return lambda env: tidy(fn(value(env), env), env)

    def angle(self, value, unit):
        """2°30′15″, or a value marked as degrees, radians or gradians."""
        parts = [value]
        for mark in '′″' if unit == '°' else '':
            if self.peek() and self.peek().isdigit():
                parts.append(self.number())
                self.close(mark)
        half_turn = ANGLES[unit]
        return lambda env: tidy(sum(p(env) / sp.Integer(60)**i for i, p in enumerate(parts))
                                * sp.pi / half_turn / env.to_rad, env)

    def number(self):
        text = ''
        while self.peek() and (self.peek().isdigit() or self.peek() == '.'):
            text += self.take(self.peek())
        if text.count('.') > 1 or text == '.':
            syntax_error()
        value = sp.Rational(text)
        if self.take('ᴇ'):
            brace, sign = self.take('{'), self.take('-', '+')
            digits = ''
            while self.peek() and self.peek().isdigit():
                digits += self.take(self.peek())
            if brace:
                self.need('}')
            if not digits:
                syntax_error()
            if int(digits) > 99:
                math_error()
            value *= sp.Integer(10)**int((sign or '') + digits)
        if self.take('dfrac'):
            top, bottom = self.argument(), self.argument()
            return lambda env: tidy(value + divide(top(env), bottom(env), env), env)
        return lambda env: value

    def group(self):
        self.need('{')
        inner = self.sum()
        self.need('}')
        return inner

    def argument(self):
        """What follows ^, _ or \\frac: a {group}, or in LaTeX a single character."""
        if self.peek() == '{':
            return self.group()
        if self.line:
            return self.signed_power()
        token = self.peek()
        if token and token.isdigit():
            self.at += 1
            return lambda env: sp.Integer(token)
        return self.primary()

    def signed_power(self):
        if self.take('-'):
            inner = self.signed_power()
            return lambda env: -inner(env)
        value = self.primary()
        if self.take('^'):
            return self.binary(value, self.signed_power(), power)
        return value

    def primary(self):
        token = self.peek()
        if token is None:
            syntax_error()
        if token.isdigit() or token == '.':
            return self.number()
        self.at += 1
        if token == '(':
            inner = self.sum()
            self.close(')')
            return inner
        if token == '|':
            self.bars += 1
            inner = self.sum()
            self.bars -= 1
            self.close('|')
            return self.unary(inner, lambda a, env: absolute(env, a))
        if token in ('frac', 'dfrac'):
            return self.binary(self.argument(), self.argument(), divide)
        if token == 'sqrt' and self.take('['):
            index = self.sum()
            self.need(']')
            return self.binary(self.argument(), index, lambda a, n, env: power(a, divide(1, n, env), env))
        if token in ('int', 'sum', 'prod', 'δ'):
            return self.calculus(token)
        if token in FUNCTIONS:
            return self.function(token)
        if token in CONSTANTS:
            value = CONSTANTS[token]
            if token == 'i':
                return lambda env: value if env.complex else syntax_error()
            return lambda env: value
        if token == 'Ran#':
            return lambda env: sp.Rational(random.randrange(1000), 1000)
        if token in NAMES:
            return lambda env: env.names[token] if token in env.names else unknown(token)
        if CELL.fullmatch(token):
            return lambda env: env.cell(token)
        syntax_error()

    def function(self, name):
        base = self.argument() if name == 'log' and self.take('_') else None
        exponent = self.argument() if self.take('^') else None
        if name == 'sqrt' and self.peek() != '(':
            args = [self.argument()]
        elif self.take('('):
            args = self.arguments()
        else:
            args = [self.implicit()]
        if base:
            args.insert(0, base)

        def run(env):
            values = []
            for arg in args:
                value = arg(env)
                values += value if isinstance(value, list) else [value]
            try:
                result = tidy(FUNCTIONS[name](env, *values), env)
            except (TypeError, AttributeError):
                raise CalcError('Argument ERROR')
            return tidy(power(result, exponent(env), env), env) if exponent else result
        return run

    def arguments(self):
        args = [self.item()]
        while self.take(',', ';'):
            args.append(self.item())
        self.close(')')
        return args

    def item(self):
        if self.peek(1) == ':':  # a spreadsheet range, A1:B4
            first, last = self.peek(), self.peek(2)
            self.at += 3
            if not (last and CELL.fullmatch(first) and CELL.fullmatch(last)):
                syntax_error()
            return lambda env: env.cell(first, last)
        return self.sum()

    def calculus(self, kind):
        if self.line:
            self.need('(')
            args = self.arguments() + [None, None]
            body, low, high = args[:3]
        elif kind == 'δ':
            self.need('(')
            body = self.sum()
            self.need(')')
            low = high = None
            if self.take('|'):
                self.need('_')
                self.need('{')
                self.need('x')
                self.need('=')
                low = None if self.peek() == '}' else self.sum()
                self.need('}')
        else:
            low = high = None
            for _ in range(2):
                mark = self.take('_', '^')
                if mark == '_' and kind != 'int':
                    self.need('{')
                    self.need('x')
                    self.need('=')
                    low = self.sum()
                    self.need('}')
                elif mark:
                    limit = self.limit()
                    low, high = (limit, high) if mark == '_' else (low, limit)
            body = self.sum() if kind == 'int' else self.implicit()
            if kind == 'int':
                self.need('d')
                self.need('x')
        if kind != 'δ' and (low is None) != (high is None):
            syntax_error()
        if kind in ('sum', 'prod') and low is None:
            syntax_error()

        def run(env):
            a, b = (limit(env) if limit else None for limit in (low, high))
            if kind == 'int':
                return integrate(body, a, b, env)
            if kind == 'δ':
                return differentiate(body, a, env)
            return add_up(body, a, b, env, product=kind == 'prod')
        return run

    def limit(self):
        if self.peek() == '{' and self.peek(1) == '}':
            self.at += 2
            return None
        return self.argument()


def unknown(name):
    if not name.startswith(('Mat', 'Vct')):
        return sp.Integer(0)  # unused memories hold 0
    raise CalcError(f'{name} has not been defined')


def parse(text, cells=False, line=None):
    parser = Parser(text, cells, line)
    return parser.finish(parser.sum())


def evaluate(text, env):
    value = parse(text, cells=env.cell is not None)(env)
    if is_matrix(value) or value.has(x_symbol, constant):
        return value
    return tidy(value, env)


# ---------- formatting ----------

ENG_SYMBOLS = {-15: 'f', -12: 'p', -9: 'n', -6: '\\mu ', -3: 'm', 3: 'k', 6: 'M', 9: 'G',
               12: 'T', 15: 'P', 18: 'E'}


def as_decimal(v):
    return Decimal(str(to_float(v)))


def significant(d, digits):
    return d.quantize(Decimal(1).scaleb(d.adjusted() - digits + 1), ROUND_HALF_UP) if d else d


def rounded(v, setup):
    """The number as it is shown under the current Number Format."""
    d = as_decimal(v)
    kind, n = setup.get('format', 'Norm'), int(setup.get('digits', 1))
    if kind == 'Fix' and abs(d) < 10**10:
        return d.quantize(Decimal(1).scaleb(-n), ROUND_HALF_UP)
    return significant(d, (n or 10) if kind == 'Sci' else 10)


def strip(d):
    text = f'{d:f}'
    return text.rstrip('0').rstrip('.') if '.' in text else text


def punctuate(text, setup):
    whole_part, _, fraction = text.partition('.')
    comma = setup.get('decimalMark') == 'Comma'
    if setup.get('separator'):
        whole_part = re.sub(r'(?<=\d)(?=(\d{3})+$)', '{.}' if comma else '{,}', whole_part)
    return whole_part + (('{,}' if comma else '.') + fraction if fraction else '')


def decimal_latex(v, setup, shift=None):
    """shift counts presses of the ENG key; None means the normal layout."""
    d, size = rounded(v, setup), significant(as_decimal(v), 10).adjusted()
    kind, n = setup.get('format', 'Norm'), int(setup.get('digits', 1))
    if shift is None and setup.get('engineer') and -15 <= size < 21:
        shift = 0
    if shift is not None and v != 0:
        exponent = size // 3 * 3 - 3 * shift
        d = rounded(v / sp.Integer(10)**exponent, setup)
        text = punctuate(strip(d) if kind == 'Norm' else f'{d:f}', setup)
        if setup.get('engineer') and (exponent in ENG_SYMBOLS or exponent == 0):
            return text + (f'\\mathrm{{{ENG_SYMBOLS[exponent]}}}' if exponent else '')
        return f'{text}\\times10^{{{exponent}}}'
    exponent = d.adjusted() if d else 0
    tiny = -2 if n == 1 else -9
    if kind == 'Sci' or (d and exponent >= 10) or (kind == 'Norm' and d and exponent < tiny):
        mantissa = d.scaleb(-exponent)
        text = f'{mantissa:f}' if kind == 'Sci' else strip(mantissa)
        return punctuate(text, setup) + f'\\times10^{{{exponent}}}'
    return punctuate(f'{d:f}' if kind == 'Fix' else strip(d), setup)


def fraction_latex(v, setup, mixed):
    if len(str(abs(v.p))) + len(str(v.q)) + 1 > 10:
        return None
    sign, top = ('-' if v < 0 else ''), abs(v.p)
    whole_part, rest = divmod(top, v.q) if mixed else (0, top)
    if setup.get('io', 'MathI/MathO').startswith('Line'):
        return sign + (f'{whole_part}\\lrcorner ' if whole_part else '') + f'{rest}\\lrcorner {v.q}'
    return sign + (str(whole_part) if whole_part else '') + f'\\frac{{{rest}}}{{{v.q}}}'


def exact_latex(v, setup, mixed=False):
    """Fraction, surd or multiple of pi; None if it only makes sense as a decimal."""
    if v.is_Integer:
        return None
    if v.is_Rational:
        return fraction_latex(v, setup, mixed)
    terms = None if v.is_Float else surd_terms(v)
    if not terms or setup.get('io', '').startswith('Line'):
        return None
    bottom = math.lcm(*[int(c.q) for c, _ in terms])
    top = ''
    for c, root in sorted(terms, key=lambda t: (t[1] != 1, bool(t[0] < 0))):
        n = c * bottom
        if abs(n) >= 1000 or bottom >= 1000:
            return None
        size = '' if abs(n) == 1 and root != 1 else str(abs(n))
        top += ('-' if n < 0 else '+' if top else '') + size + ('' if root == 1 else sp.latex(root))
    if bottom == 1:
        return top
    sign = ''
    if len(terms) == 1 and top[0] == '-':
        sign, top = '-', top[1:]
    return f'{sign}\\frac{{{top}}}{{{bottom}}}'


def sexagesimal(v, setup):
    v = v * Env(setup).to_rad * 180 / sp.pi
    seconds = significant(abs(as_decimal(v)) * 3600, 15).quantize(Decimal('0.01'), ROUND_HALF_UP)
    minutes, seconds = divmod(seconds, 60)
    degrees, minutes = divmod(minutes, 60)
    return f"{'-' if v < 0 else ''}{degrees:f}^\\circ {minutes:f}' {punctuate(strip(seconds), setup)}''"


def factors(v):
    if not v.is_Integer or not 0 < v < 10**10:
        math_error()
    return '\\times '.join(f'{p}^{{{n}}}' if n > 1 else str(p)
                           for p, n in sp.factorint(v).items()) or '1'


def real_latex(v, setup, view='std', shift=0):
    if view == 'eng':
        return decimal_latex(v, setup, shift)
    if view == 'dms':
        return sexagesimal(v, setup)
    if view == 'fact':
        return factors(v)
    exact_first = setup.get('io', 'MathI/MathO').endswith('MathO') or setup.get('io') == 'LineI/LineO'
    if view == 'exact' or view == 'mixed' or (view == 'std' and exact_first):
        mixed = (setup.get('fraction') == 'ab/c') != (view == 'mixed')
        if text := exact_latex(v, setup, mixed):
            return text
    return decimal_latex(v, setup)


def bracketed(text):
    """1+√2 needs brackets before i, but a fraction or 10^{-5} does not."""
    is_sum = not text.startswith('\\frac') and re.search(r'.[+-](?!\d+\})', text)
    return f'\\left({text}\\right)' if is_sum else text


def latex(v, setup, view='std', shift=0):
    show = lambda part: real_latex(part, setup, view, shift)
    if is_matrix(v):
        rows = '\\\\'.join('&'.join(show(e) for e in v.row(r)) for r in range(v.rows))
        return f'\\begin{{bmatrix}}{rows}\\end{{bmatrix}}'
    if v.has(x_symbol, constant):
        text = sp.latex(v.subs(constant, 0), ln_notation=True, inv_trig_style='power')
        text = text.replace(r'\left(\left|', r'\left|').replace(r'\right| \right)', r'\right|')
        return text + ('+c' if v.has(constant) else '')
    re_part, im_part = v.as_real_imag()
    if im_part == 0:
        return show(re_part)
    if setup.get('complex') == 'r∠θ':
        env = Env(setup, mode='complex')
        return f'{bracketed(show(tidy(sp.Abs(v), env)))}\\angle {show(tidy(argument(env, v), env))}'
    size = '' if abs(im_part) == 1 else bracketed(show(abs(im_part)))
    sign = '-' if im_part < 0 else '+' if re_part != 0 else ''
    return ((show(re_part) if re_part != 0 else '') + sign + size + 'i').replace('\\pii', '\\pi i')
