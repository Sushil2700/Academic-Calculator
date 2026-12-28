"""One function per operation. Each takes the request sent by the page and returns a reply.

Most modes reply with {'rows': [[label, value], ...]}, where label and value are LaTeX.
"""
import functools

import mpmath as mp
import sympy as sp

import engine
from engine import CalcError, Env, evaluate, latex, math_error, to_mp

VARIABLES = list('ABCDEFMxy')


def make_env(r, mode='calculate'):
    names = {name: sp.sympify(text) for name, text in r.get('memory', {}).items()}
    for name, rows in r.get('matrices', {}).items():
        names[name] = sp.Matrix([[number(r, cell or '0') for cell in row] for row in rows])
    return Env(r['setup'], names, mode)


def number(r, text):
    names = {name: sp.sympify(value) for name, value in r.get('memory', {}).items() if name in VARIABLES}
    return evaluate(text or '0', Env(r['setup'], names))


def pack(v, setup, view='std'):
    """A value the page can show now, and send back later to store or reformat."""
    text = f'Matrix({v.tolist()})' if engine.is_matrix(v) else str(v)
    return {'latex': latex(v, setup, view), 'value': text}


def rows(r, pairs, view='std'):
    return {'rows': [{'label': label, **(pack(v, r['setup'], view) if isinstance(v, sp.Basic)
                                         else {'latex': v, 'value': None})} for label, v in pairs]}


def decimal(v):
    return sp.Float(v, engine.DIGITS)


# ---------- Calculate, Complex, Matrix, Vector ----------

def calculate(r):
    """Several calculations can be chained with a colon."""
    env, replies = make_env(r, r['mode']), []
    for text in r['text'].split(':'):
        replies.append(calculate_one(r, text, env))
        if value := replies[-1].get('value'):
            env.names['Ans'] = sp.sympify(value)
    return {'answers': replies}


def calculate_one(r, text, env):
    setup = r['setup']
    parser = engine.Parser(text, line=r.get('line'))
    tokens = parser.tokens
    if tokens[:2] in (['P', 'o'], ['R', 'e']):
        return convert_coordinates(parser, env, setup)
    if 'divR' in tokens:
        cut = tokens.index('divR')
        parser.tokens = tokens[:cut]
        top = parser.finish(parser.sum())(env)
        parser.tokens, parser.at = tokens[cut + 1:], 0
        bottom = parser.finish(parser.sum())(env)
        if not (top.is_Integer and bottom.is_Integer and bottom > 0 and top >= 0):
            math_error()
        quotient = top // bottom
        return {**pack(quotient, setup), 'latex': f'{quotient},\\ R={top % bottom}'}
    value = parser.finish(parser.sum())(env)
    if not engine.is_matrix(value) and not value.has(engine.x_symbol, engine.constant):
        value = engine.tidy(value, env)
    is_angle = '′' in tokens and value.is_real and not engine.FUNCTIONS.keys() & set(tokens)
    reply = pack(value, setup, 'dms' if is_angle else r.get('view', 'std'))
    if not engine.is_matrix(value) and value.has(engine.x_symbol, engine.constant):
        reply['value'] = None
    trig = {'sin', 'cos', 'tan', 'asin', 'acos', 'atan'} & set(tokens)
    if trig and {'int', 'δ'} & set(tokens) and setup['angle'] != 'Rad' and reply['value']:
        reply['note'] = 'Angles are not in radians. Calculus with sin, cos or tan normally needs Rad.'
    return reply


def convert_coordinates(parser, env, setup):
    """Pol(x, y) and Rec(r, θ). Both answers go into the x and y memories."""
    parser.at = 4
    args = [a(env) for a in parser.arguments()]
    parser.finish(None)
    if len(args) != 2:
        raise CalcError('Argument ERROR')
    if parser.tokens[0] == 'P':
        first = sp.sqrt(args[0]**2 + args[1]**2)
        second = sp.atan2(args[1], args[0]) / env.to_rad if first else sp.Integer(0)
        labels = 'r', '\\theta'
    else:
        first = args[0] * engine.FUNCTIONS['cos'](env, args[1])
        second = args[0] * engine.FUNCTIONS['sin'](env, args[1])
        labels = 'x', 'y'
    first, second = engine.tidy(first, env), engine.tidy(second, env)
    return {**pack(first, setup), 'store': {'x': str(first), 'y': str(second)},
            'latex': f'{labels[0]}={latex(first, setup)},\\ {labels[1]}={latex(second, setup)}'}


def variables(r):
    """The letters CALC and SOLVE can ask about, leaving out the x in dx."""
    tokens = engine.Parser(r['text'], line=r.get('line')).tokens
    return {'names': list(dict.fromkeys(t for before, t in zip([None, *tokens], tokens) if t in VARIABLES and before != 'd'))}


def reformat(r):
    return {'latex': latex(sp.sympify(r['value']), r['setup'], r['view'], r.get('shift', 0))}


def solve(r):
    """Newton's method from the starting value, then a wider search if that fails."""
    env, unknown = make_env(r, 'calculate'), r['variable']
    parser = engine.Parser(r['text'], line=r.get('line'))
    left = parser.sum()
    right = parser.sum() if parser.take('=') else lambda env: sp.Integer(0)
    parser.finish(right)

    def gap(x):
        env.names[unknown] = decimal(x)
        return to_mp(left(env) - right(env))

    @functools.cache
    def safe_gap(x):
        try:
            return gap(x)
        except CalcError:
            return None

    root = find_root(safe_gap, to_mp(number(r, r['start'])))
    if root is None:
        raise CalcError("Can't solve. Try a different starting value")
    # Repeated roots are only found roughly, so 1.0000002 becomes 1 if 1 fits exactly
    guess = sp.Rational(str(root)).limit_denominator(1000)
    is_exact = abs(root - to_mp(guess)) < 1e-5 * max(abs(root), mp.mpf('1e-4')) and safe_gap(to_mp(guess)) == 0
    root = guess if is_exact else engine.near_fraction(decimal(root))
    rest = gap(to_mp(root))
    size = max(1, abs(engine.to_float(right(env))))
    return rows(r, [(unknown, root), ('L-R', decimal(rest if abs(rest) > 1e-15 * size else 0))])


def find_root(f, start):
    def around(x, step):
        """f at x and just either side, leaving out places where it does not exist."""
        return [(p, value) for p in (x - step, x, x + step) if (value := f(p)) is not None]

    def good(x):
        """What is left over must be small next to what a tiny step does. At a jump, as in tan(90), it is not."""
        here, step = f(x), max(abs(x) * mp.mpf('1e-7'), mp.mpf('1e-20'))
        return abs(here) < 0.01 * max(abs(value - here) for _, value in around(x, step))

    x = best = start
    here = least = f(x)
    for _ in range(150):  # Newton
        if here is None or here == 0:
            break
        for width in ('1e-6', '1', '1e6', '1e12'):  # wide enough to see f change
            near = around(x, (abs(x) or 1) * mp.mpf(width))
            (a, fa), (b, fb) = near[0], near[-1]
            if fa != fb:
                break
        else:
            break
        step = here * (b - a) / (fb - fa)
        while abs(step) > 1e-90 and f(x - step) is None:  # stepped outside, as can happen with ln(x)
            step /= 2
        x -= step
        here = f(x)
        if here is not None and abs(here) < abs(least):
            best, least = x, here
        if abs(step) <= mp.mpf('1e-20') * abs(x):
            break
    if least == 0 and best == start or least is not None and good(best):
        return best
    for width in (1, 10, 100, 1000):  # look for a change of sign
        points = [start + width * mp.mpf(i) / 50 for i in range(-50, 51)]
        values = [f(p) for p in points]
        for a, b, fa, fb in zip(points, points[1:], values, values[1:]):
            if fa is None or fb is None or fa * fb > 0:
                continue
            for _ in range(90):
                middle = (a + b) / 2
                fm = f(middle)
                if fm is None:
                    break
                a, b, fa = (a, middle, fa) if fa * fm <= 0 else (middle, b, fm)
            if good(a):
                return a
    return None


# ---------- Table ----------

def table(r):
    start, end, step = (number(r, r[k]) for k in ('start', 'end', 'step'))
    functions = [engine.parse(text, line=r.get('line')) for text in (r['f'], r['g']) if text]
    if not functions:
        raise CalcError('Enter a function for f(x)')
    if step == 0 or (end - start) / step < 0:
        raise CalcError('Range ERROR: the step does not lead from start to end')
    count = int((end - start) / step) + 1
    limit = 45 if len(functions) == 1 else 30
    if count > limit:
        raise CalcError(f'Range ERROR: {count} rows, and the limit is {limit}')
    env, lines = make_env(r), []
    for n in range(count):
        x = engine.tidy(start + n * step, env)
        line = [latex(x, r['setup'])]
        for f in functions:
            try:
                line.append(latex(f(env.with_x(x)), r['setup'], 'decimal'))
            except CalcError:
                line.append('\\text{ERROR}')
        lines.append(line)
    return {'head': ['x', 'f(x)', 'g(x)'][:len(functions) + 1], 'table': lines}


# ---------- Equation, Inequality, Ratio ----------

def simultaneous(r):
    grid = sp.Matrix([[number(r, c) for c in row] for row in r['grid']])
    left, right = grid[:, :-1], grid[:, -1]
    if left.det() == 0:
        reduced = grid.rref()[1]
        return {'message': 'No solution' if grid.cols - 1 in reduced else 'Infinite solutions'}
    env = make_env(r)
    answers = left.LUsolve(right)
    return rows(r, [(name, engine.tidy(v, env)) for name, v in zip('xyzt', answers)])


def polynomial_roots(coefs):
    """Distinct roots: exact for rational and quadratic factors, otherwise numerical."""
    x, env = sp.Symbol('x'), Env(mode='complex')
    if coefs[0] == 0:
        raise CalcError('Math ERROR: the first coefficient cannot be 0')
    poly = sp.Poly(coefs, x)
    if all(c.is_Rational for c in coefs):
        pieces = [f for f, _ in poly.factor_list()[1]]
    else:
        pieces = [poly]
    roots = []
    for piece in pieces:
        c = piece.all_coeffs()
        if len(c) == 2:
            roots.append(-c[1] / c[0])
        elif len(c) == 3:
            gap = sp.sqrt(c[1]**2 - 4 * c[0] * c[2])
            roots += [(-c[1] + gap) / (2 * c[0]), (-c[1] - gap) / (2 * c[0])]
        else:
            roots += [z.xreplace({n: decimal(n) for n in z.atoms(sp.Float)}) for z in piece.nroots(n=20)]
    distinct = []
    for root in (engine.tidy(z, env) for z in roots):
        if root not in distinct:
            distinct.append(root)
    return distinct


def polynomial(r):
    coefs = [number(r, c) for c in r['coefs']]
    roots = polynomial_roots(coefs)
    if r['setup'].get('complexRoots') == 'Off':
        roots = [z for z in roots if z.is_real]
    roots.sort(key=lambda z: (not z.is_real, -sp.re(z), -sp.im(z)))
    pairs = [(f'x_{{{i}}}' if len(roots) > 1 else 'x', z) for i, z in enumerate(roots, 1)]
    if len(coefs) in (3, 4):
        x, env = sp.Symbol('x'), Env()
        curve = sp.Poly(coefs, x)
        turning = [z for z in polynomial_roots(curve.diff().all_coeffs()) if z.is_real]
        for z in turning:
            bend = curve.diff().diff().eval(z)
            if bend != 0:
                kind = 'min' if bend > 0 else 'max'
                pairs += [(f'x_{{\\text{{{kind}}}}}', z),
                          (f'y_{{\\text{{{kind}}}}}', engine.tidy(curve.eval(z), env))]
    reply = rows(r, pairs)
    if not roots:
        reply['message'] = 'No real roots'
    return reply


def inequality(r):
    coefs, sign = [number(r, c) for c in r['coefs']], r['sign']
    roots = sorted({z for z in polynomial_roots(coefs) if z.is_real}, key=to_mp)
    curve = sp.Poly(coefs, sp.Symbol('x'))
    wanted = 1 if '>' in sign or '≥' in sign else -1
    include = sign in '≤≥'
    if not roots:
        middles = [sp.Integer(0)]
    else:
        middles = [roots[0] - 1, *[(a + b) / 2 for a, b in zip(roots, roots[1:])], roots[-1] + 1]
    ok = [engine.to_float(curve.eval(m)) * wanted > 0 for m in middles]
    show = lambda v: latex(v, r['setup'])
    less = '\\le ' if include else '<'
    # Walk along the number line joining up the regions that work
    parts, low, inside = [], None, bool(ok[0])
    for root, after in zip(roots, ok[1:]):
        if inside and not (after and include):
            parts.append(f'{show(low)}{less}x{less}{show(root)}' if low is not None else f'x{less}{show(root)}')
            inside = False
        elif not inside and not after and include:
            parts.append(f'x={show(root)}')
        if after and not inside:
            low, inside = root, True
    if inside:
        parts.append(f'x{less.replace("le", "ge").replace("<", ">")}{show(low)}' if low is not None else '')
    if parts == ['']:
        return {'message': 'All real numbers'}
    return {'rows': [{'label': '', 'latex': p, 'value': None} for p in parts]} if parts else {'message': 'No solution'}


def ratio(r):
    a, b, c = (number(r, v) for v in r['known'])
    if 0 in (a, b, c):
        math_error()
    # A:B = X:D  gives X = AD/B.   A:B = C:X  gives X = BC/A
    x = a * c / b if r['type'] == 'A:B = X:D' else b * c / a
    return rows(r, [('X', engine.tidy(x, make_env(r)))])


# ---------- Statistics ----------

REGRESSIONS = {  # name: (transform x, transform y, recover a, recover b)
    'y=a+bx': (None, None, None, None),
    'y=a+b ln x': (mp.log, None, None, None),
    'y=ae^(bx)': (None, mp.log, mp.exp, None),
    'y=ab^x': (None, mp.log, mp.exp, mp.exp),
    'y=ax^b': (mp.log, mp.log, mp.exp, None),
    'y=a+b/x': (lambda x: 1 / x, None, None, None),
}


def quartiles(data):
    """data is sorted [(value, frequency)]. Halves leave out the middle value, as Casio does."""
    n = int(sum(f for _, f in data))

    def nth(k):
        for value, f in data:
            k -= f
            if k <= 0:
                return value

    def median(start, count):
        low, high = start + (count + 1) // 2, start + count // 2 + 1
        return (nth(low) + nth(high)) / 2

    half = n // 2
    middle = median(0, n)
    return (median(0, half), middle, median(n - half, half)) if half else (middle,) * 3


def statistics(r):
    two = r['type'] != '1-Variable'
    data = []
    for line in r['data']:
        if any(line[:2] if two else line[:1]):
            values = [number(r, c) for c in line]
            f = values[2] if r['setup'].get('frequency') and line[2] else sp.Integer(1)
            if f < 0:
                math_error()
            data.append((values[0], values[1], f))
    data = [d for d in data if d[2] > 0]
    n = sum(f for *_, f in data)
    if not data:
        raise CalcError('Enter some data first')
    total = lambda fn: sum((f * fn(x, y) for x, y, f in data), sp.Integer(0))

    def summary(i, name):
        s, s2 = total(lambda *p: p[i]), total(lambda *p: p[i]**2)
        spread = s2 - s**2 / n
        out = [(f'\\bar{{{name}}}', s / n), (f'\\Sigma {name}', s), (f'\\Sigma {name}^2', s2),
               (f'\\sigma^2_{name}', spread / n), (f'\\sigma_{name}', sp.sqrt(spread / n))]
        if n > 1:
            out += [(f's^2_{name}', spread / (n - 1)), (f's_{name}', sp.sqrt(spread / (n - 1)))]
        return out

    limits = lambda i, name: [(f'\\min({name})', min(d[i] for d in data)),
                              (f'\\max({name})', max(d[i] for d in data))]
    pairs = [('n', n), *summary(0, 'x')]
    if two:
        pairs += summary(1, 'y') + [('\\Sigma xy', total(lambda x, y: x * y)),
                                    ('\\Sigma x^3', total(lambda x, y: x**3)),
                                    ('\\Sigma x^2y', total(lambda x, y: x**2 * y)),
                                    ('\\Sigma x^4', total(lambda x, y: x**4))]
        pairs += limits(0, 'x') + limits(1, 'y')
        fit = regression(r, data, n)
        reply = rows(r, [(k, engine.to_float(v)) for k, v in pairs], 'decimal')
        reply['fit'] = rows(r, fit, 'decimal')['rows']
        return reply
    low, high = limits(0, 'x')
    if all(f.is_Integer for *_, f in data):
        q1, median, q3 = quartiles(sorted((x, f) for x, _, f in data))
        pairs += [low, ('Q_1', q1), ('\\text{Med}', median), ('Q_3', q3), high]
    else:
        pairs += [low, high]
    if r.get('estimate') and total(lambda x, y: x**2) - total(lambda x, y: x)**2 / n > 0:
        t = (number(r, r['estimate']) - pairs[1][1]) / pairs[5][1]
        pairs += [('t', t), ('P(t)', engine.normal_area(-mp.inf, to_mp(t)))]
    return rows(r, [(k, engine.to_float(v)) for k, v in pairs], 'decimal')


def regression(r, data, n):
    given = number(r, r['estimate']) if r.get('estimate') else None
    if r['type'] == 'y=a+bx+cx²':
        if len({x for x, *_ in data}) < 3:
            raise CalcError('A quadratic fit needs three different x values')
        s = [sum(f * x**k for x, y, f in data) for k in range(5)]
        t = [sum(f * y * x**k for x, y, f in data) for k in range(3)]
        a, b, c = sp.Matrix(3, 3, lambda i, j: s[i + j]).LUsolve(sp.Matrix(t))
        out = [('a', a), ('b', b), ('c', c)]
        if given is not None:
            out.append(('\\hat{y}', a + b * given + c * given**2))
            for i, x in enumerate(polynomial_roots([c, b, a - given]) if c != 0 else [], 1):
                if x.is_real:
                    out.append((f'\\hat{{x}}_{i}', x))
        return [(k, engine.to_float(v)) for k, v in out]

    fx, fy, fa, fb = REGRESSIONS[r['type']]
    same = lambda v: v
    fx, fy, fa, fb = fx or same, fy or same, fa or same, fb or same
    try:
        points = [(mp.re(fx(to_mp(x))), mp.re(fy(to_mp(y))), to_mp(f)) for x, y, f in data
                  if not (fx is mp.log and x <= 0 or fy is mp.log and y <= 0) or math_error()]
    except ZeroDivisionError:
        math_error()
    n = to_mp(n)
    mx, my = (sum(p[2] * p[i] for p in points) / n for i in (0, 1))
    sxx = sum(f * (x - mx)**2 for x, y, f in points)
    syy = sum(f * (y - my)**2 for x, y, f in points)
    sxy = sum(f * (x - mx) * (y - my) for x, y, f in points)
    if sxx == 0:
        math_error()
    slope = sxy / sxx
    start = my - slope * mx
    out = [('a', fa(start)), ('b', fb(slope))]
    if syy:
        out.append(('r', sxy / mp.sqrt(sxx * syy)))
    if given is not None:
        g = to_mp(given)
        undo = {mp.log: mp.exp, same: same}
        try:
            out.append(('\\hat{y}', undo[fy](start + slope * mp.re(fx(g)))))
            back = (mp.re(fy(g)) - start) / slope
            out.append(('\\hat{x}', undo[fx](back) if fx in undo else 1 / back))
        except ZeroDivisionError:
            pass
    return [(k, decimal(v)) for k, v in out]


# ---------- Distribution ----------

def binomial_pd(k, n, p):
    return mp.binomial(n, k) * p**k * (1 - p)**(n - k)


def poisson_pd(k, rate):
    return mp.exp(-rate) * rate**k / mp.factorial(k)


def distribution(r):
    kind = r['type']
    # Boxes left empty are errors here: a missing σ should not quietly become 0
    fields = {**r['fields']}
    if fields.get('Lower') or fields.get('Upper'):  # one empty limit means that side is open
        fields = {**fields, 'Lower': fields['Lower'] or '-1E99', 'Upper': fields['Upper'] or '1E99'}
    missing = [name for name, text in fields.items() if not text.strip()]
    if missing:
        raise CalcError(f'Enter a value for {missing[0]}')
    field = {name: number(r, text) for name, text in fields.items() if name != 'x'}
    xs = [number(r, t) for t in r['fields'].get('x', '').split(',')]
    p = {name: to_mp(v) for name, v in field.items()}
    if 'σ' in p and p['σ'] <= 0:
        raise CalcError('σ must be greater than 0')
    if 'N' in p and not (field['N'].is_Integer and 0 <= field['N'] <= 100000):
        raise CalcError('N must be a whole number up to 100000')
    if 'p' in p and not 0 <= p['p'] <= 1:
        raise CalcError('p must be between 0 and 1')
    if 'λ' in p and p['λ'] <= 0:
        raise CalcError('λ must be greater than 0')

    if kind == 'Normal PD':
        pairs = [(f'f({latex(x, r["setup"])})', mp.npdf(to_mp(x), p['μ'], p['σ'])) for x in xs]
    elif kind == 'Normal CD':
        z = [(p[k] - p['μ']) / p['σ'] for k in ('Lower', 'Upper')]
        # Work in whichever tail keeps the most accuracy
        area = mp.ncdf(-z[0]) - mp.ncdf(-z[1]) if z[0] > 0 else mp.ncdf(z[1]) - mp.ncdf(z[0])
        show = lambda name: latex(field[name], r['setup'], 'decimal')
        low = f'{show("Lower")}\\le ' if r['fields']['Lower'] else ''
        high = f'\\le {show("Upper")}' if r['fields']['Upper'] else ''
        pairs = [(f'P({low}X{high})', area)] + [(f'z_{{\\text{{{name}}}}}', value) for name, value in zip(('lower', 'upper'), z)
                                 if r['fields'][name.title()]]
    elif kind == 'Inverse Normal':
        if not 0 < p['Area'] < 1:
            raise CalcError('Area must be between 0 and 1')
        area = {'Left': p['Area'], 'Right': 1 - p['Area'], 'Centre': (1 + p['Area']) / 2}[r['tail']]
        z = mp.sqrt(2) * mp.erfinv(2 * area - 1)
        if r['tail'] == 'Centre':
            pairs = [('x_1', p['μ'] - z * p['σ']), ('x_2', p['μ'] + z * p['σ'])]
        else:
            pairs = [('x', p['μ'] + z * p['σ'])]
        pairs.append(('z', z))
    elif kind == 'Binomial critical region':
        return critical_region(r, int(field['N']), p['p'], p['α'])
    else:
        pairs = discrete(r, kind, xs, p)
    return rows(r, [(k, decimal(v)) for k, v in pairs], 'decimal')


def discrete(r, kind, xs, p):
    binomial = kind.startswith('Binomial')
    chance = (lambda k: binomial_pd(k, int(p['N']), p['p'])) if binomial else (lambda k: poisson_pd(k, p['λ']))
    pairs = []
    for x in xs:
        if not x.is_Integer or x < 0 or x > (p['N'] if binomial else 100000):
            raise CalcError('x must be a whole number' + (' from 0 to N' if binomial else ''))
        x = int(x)
        if kind.endswith('PD'):
            pairs.append((f'P(X={x})', chance(x)))
        else:
            below = mp.fsum(chance(k) for k in range(x))
            above = 1 - below if below < 0.9 else upper_tail(chance, x, int(p['N']) if binomial else 10**6)
            pairs += [(f'P(X\\le {x})', below + chance(x)), (f'P(X\\ge {x})', above)]
    return pairs


def upper_tail(chance, x, last):
    """Added up from x, because 1 - 0.9999... would lose a very small answer."""
    total = mp.mpf(0)
    for k in range(x, last + 1):
        total += chance(k)
        if chance(k) < total * 1e-20:
            break
    return total


def critical_region(r, n, p, alpha):
    """Largest c with P(X ≤ c) ≤ α, and smallest c with P(X ≥ c) ≤ α."""
    if not 0 < alpha < 1:
        raise CalcError('α must be between 0 and 1')
    chances = [binomial_pd(k, n, p) for k in range(n + 1)]
    out = []
    for name, order in (('\\le', range(n + 1)), ('\\ge', range(n, -1, -1))):
        total, edge = mp.mpf(0), None
        for k in order:
            if total + chances[k] > alpha:
                break
            total, edge = total + chances[k], k
        if edge is None:
            out.append((f'X{name}', '\\text{no critical region}'))
        else:
            out += [('\\text{Reject if}', f'X{name} {edge}'), (f'P(X{name} {edge})', decimal(total))]
    return rows(r, out, 'decimal')


# ---------- Base-N ----------

BASES = {'DEC': 10, 'HEX': 16, 'BIN': 2, 'OCT': 8}
BASE_LEVELS = [['xnor', 'xor', 'or'], ['and'], ['+', '-'], ['×', '÷']]


def fits(n):
    return n if -2**31 <= n < 2**31 else math_error()


def base_n(r):
    base = BASES[r['base']]
    text = r['text'].replace('*', '×').replace('/', '÷')
    tokens = engine.re.findall(r'(?i:xnor|xor|and|or|not|neg)|[dhbo]?[0-9A-Fa-f]+|\S', text)
    at = 0

    def peek():
        return tokens[at].lower() if at < len(tokens) else None

    def level(i):
        nonlocal at
        if i == len(BASE_LEVELS):
            return value()
        left = level(i + 1)
        while peek() in BASE_LEVELS[i]:
            op = peek()
            at += 1
            right = level(i + 1)
            if op == '÷' and right == 0:
                math_error()
            left = {'xnor': lambda: ~(left ^ right), 'xor': lambda: left ^ right, 'or': lambda: left | right,
                    'and': lambda: left & right, '+': lambda: left + right, '-': lambda: left - right,
                    '×': lambda: left * right,
                    '÷': lambda: abs(left) // abs(right) * (1 if left * right >= 0 else -1)}[op]()
            fits(left)
        return left

    def value():
        nonlocal at
        token = peek()
        at += 1
        if token == '(':
            inner = level(0)
            if peek() == ')':
                at += 1
            return inner
        if token in ('-', 'neg'):
            return -value()
        if token == 'not':
            return ~value()
        prefix = {'d': 10, 'h': 16, 'b': 2, 'o': 8}
        try:
            # In HEX, b and d are digits, so there the prefixes only work as h and o
            if token[0] in prefix and len(token) > 1 and not (base == 16 and token[0] in 'bd'):
                n, digits_base = int(token[1:], prefix[token[0]]), prefix[token[0]]
            else:
                n, digits_base = int(token, base), base
        except (ValueError, TypeError):
            engine.syntax_error()
        if n > (2**31 if digits_base == 10 else 2**32 - 1):  # 2147483648 is only allowed after a minus
            math_error()
        return n if digits_base == 10 or n < 2**31 else n - 2**32

    n = fits(level(0))
    if at < len(tokens):
        engine.syntax_error()
    bits = n % 2**32
    return {'bases': {'DEC': str(n), 'HEX': f'{bits:X}', 'BIN': f'{bits:_b}'.replace('_', ' '), 'OCT': f'{bits:o}'}}


# ---------- Spreadsheet ----------

def spreadsheet(r):
    cells, done, busy = r['cells'], {}, set()
    env = make_env(r)

    def value(name):
        name = name.replace('$', '')
        if name in busy:
            raise CalcError('Circular ERROR')
        if name not in done:
            busy.add(name)
            try:
                text = cells.get(name, '').strip()
                done[name] = evaluate(text.lstrip('='), env) if text else sp.Integer(0)
            except CalcError as error:
                done[name] = error
            busy.discard(name)
        if isinstance(done[name], CalcError):
            raise done[name]
        return done[name]

    def lookup(first, last=None):
        if last is None:
            return value(first)
        (c1, r1), (c2, r2) = ((n.replace('$', '')[0], int(n.replace('$', '')[1:])) for n in (first, last))
        names = [f'{chr(c)}{row}' for c in range(ord(c1), ord(c2) + 1) for row in range(r1, r2 + 1)]
        return [value(n) for n in names if cells.get(n, '').strip()] or [sp.Integer(0)]

    env.cell = lookup
    shown = {}
    for name in cells:
        if cells[name].strip():
            try:
                shown[name] = pack(value(name), r['setup'], 'decimal')
            except CalcError as error:
                shown[name] = {'latex': '\\text{ERROR}', 'value': None, 'error': str(error)}
    return {'cells': shown}


OPERATIONS = {f.__name__: f for f in (
    calculate, variables, reformat, solve, table, simultaneous, polynomial, inequality, ratio, statistics,
    distribution, base_n, spreadsheet)}


def handle(request):
    try:
        return OPERATIONS[request['op']](request)
    except CalcError as error:
        return {'error': str(error)}
    except RecursionError:
        return {'error': 'Stack ERROR'}
    except ArithmeticError:  # dividing by zero, or a number too large
        return {'error': 'Math ERROR'}
    except (TypeError, ValueError, AttributeError, IndexError):
        return {'error': 'Syntax ERROR'}
