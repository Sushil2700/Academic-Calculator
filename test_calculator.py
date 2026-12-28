"""Known answers. The ones marked (manual) are worked examples from Casio's fx-991EX guide."""
import math
from statistics import NormalDist

import pytest
import sympy as sp

import engine
from modes import handle

SETUP = {'angle': 'Deg', 'io': 'MathI/MathO', 'format': 'Norm', 'digits': 1}


def ask(op, setup=None, **request):
    return handle({'op': op, 'setup': {**SETUP, **(setup or {})}, **request})


def calc(text, mode='calculate', setup=None, **request):
    reply = ask('calculate', setup, text=text, mode=mode, **request)
    return reply.get('error') or reply['answers'][-1]['latex']


def rows(reply):
    assert 'rows' in reply, reply
    return {row['label']: row['latex'] for row in reply['rows']}


RAD, DECIMAL = {'angle': 'Rad'}, {'io': 'MathI/DecimalO'}


@pytest.mark.parametrize('text, setup, answer', [
    (r'\frac{2}{3}+1\dfrac{1}{2}', {}, r'\frac{13}{6}'),                       # manual
    (r'150\times20\%', {}, '30'),                                             # manual
    (r'3500-3500\times25\%', {}, '2625'),                                     # manual
    (r"2\degree20\prime30\doubleprime+0\degree9\prime30\doubleprime", {}, "2^\\circ 30' 0''"),  # manual
    (r'\log_{2}\left(16\right)', {}, '4'),                                    # manual
    (r'\ln\left(90\right)', {}, '4.49980967'),                                # manual
    (r'\sqrt{2}\times3', {}, r'3\sqrt{2}'),                                   # manual
    (r'\left(1+1\right)^{2+2}', {}, '16'),                                    # manual
    (r'\int_{1}^{e}\ln\left(x\right)\,dx', {}, '1'),                          # manual
    (r'\frac{d}{dx}\left(\sin\left(x\right)\right)\Big|_{x=\frac{\pi}{2}}', RAD, '0'),  # manual
    (r'\sum_{x=1}^{5}\left(x+1\right)', {}, '20'),                            # manual
    (r'\left(5+3\right)!', {}, '40320'),                                      # manual
    (r'10\nPr4', {}, '5040'), (r'10\nCr4', {}, '210'),                        # manual
    (r'Pol\left(\sqrt{2},\sqrt{2}\right)', {}, r'r=2,\ \theta=45'),            # manual
    (r'Rec\left(\sqrt{2},45\right)', {}, r'x=1,\ y=1'),                        # manual
    ('3+3:3×3', {}, '9'),                                                     # manual
    ('1/200', DECIMAL, r'5\times10^{-3}'),                                    # manual
    ('1/200', {**DECIMAL, 'digits': 2}, '0.005'),                             # manual
    ('100/7', {**DECIMAL, 'format': 'Fix', 'digits': 3}, '14.286'),           # manual
    ('1/7', {**DECIMAL, 'format': 'Sci', 'digits': 5}, r'1.4286\times10^{-1}'),  # manual
    (r'999\mathrm{k}+25\mathrm{k}', {'engineer': True}, r'1.024\mathrm{M}'),  # manual
    (r'1\div2\pi', DECIMAL, '0.1591549431'), ('-3^2', {}, '-9'),
    (r'\sin\left(15\right)', {}, r'\frac{\sqrt{6}-\sqrt{2}}{4}'),
    (r'\sin^{-1}\left(\frac{1}{2}\right)', RAD, r'\frac{\pi}{6}'),
    (r'\frac{1}{0}', {}, 'Math ERROR'), (r'\sqrt{-1}', {}, 'Math ERROR'), ('1+', {}, 'Syntax ERROR'),
    ('9^{9^{9}}', {}, 'Math ERROR'), (r'17\operatorname{divR}5', {}, r'3,\ R=2'),
    (r'\int x^{2}dx', {}, r'\frac{x^{3}}{3}+c'),
    (r'\int\frac{1}{x}dx', {}, r'\ln{\left|{x}\right|}+c'),
    (r'\int_{0}^{\pi}\sin\left(x\right)dx', RAD, '2'),
])
def test_calculate(text, setup, answer):
    assert calc(text, setup=setup) == answer


@pytest.mark.parametrize('text, answer', [
    (r'\int_{0}^{3}\left|x-1\right|dx', r'\frac{5}{2}'),
    (r'\int_{0}^{3}\left|x^{2}-2\right|dx', '6.771236166'),  # 3 + 8*sqrt(2)/3
    (r'\int_{0}^{1}\frac{1}{\sqrt{x}}dx', '2'), (r'\int_{0}^{20}x^{2}e^{-x}dx', '1.999999089'),
])
def test_awkward_integrals(text, answer):
    assert calc(text) == answer


@pytest.mark.parametrize('limits', ['_{0}^{1}', '_{-1}^{1}', '_{-1}^{2}'])
def test_infinite_area_is_refused(limits):
    assert calc(r'\int' + limits + r'\frac{1}{x}dx') in ('Math ERROR', 'Time Out: this integral does not settle')


def test_names_as_the_editor_writes_them():
    assert calc(r'\operatorname{\mathrm{GCD}}\left(12,18\right)') == '6'


def test_long_exponents():
    assert calc(r'2^{10}\times3') == '3072'
    assert calc(r'1.05^{12}\times200', setup=DECIMAL) == '359.1712652'


def test_complex():
    assert calc(r'\left(1+i\right)^4+\left(1-i\right)^2', 'complex') == '-4-2i'
    assert calc('1+i', 'complex', {'complex': 'r∠θ'}) == r'\sqrt{2}\angle 45'


def test_matrix_and_vector():
    m = {'MatA': [['2', '1'], ['1', '1']], 'MatB': [['2', '-1'], ['-1', '2']],
         'VctA': [['1'], ['2']], 'VctB': [['3'], ['4']]}
    assert calc(r'\MatA\times\MatB', 'matrix', matrices=m) == r'\begin{bmatrix}3&0\\1&1\end{bmatrix}'
    assert calc(r'\operatorname{Det}\left(\MatA\right)', 'matrix', matrices=m) == '1'
    assert calc(r'\VctA\cdot\VctB', 'vector', matrices=m) == '11'


def test_solve():
    assert rows(ask('solve', text='x^2=2x+3', variable='x', start='5')) == {'x': '3', 'L-R': '0'}
    assert rows(ask('solve', RAD, text=r'\cos\left(x\right)=x', variable='x', start='1'))['x'] == '0.7390851332'
    assert "Can't solve" in ask('solve', text='x^2+1=0', variable='x', start='1')['error']


def test_equations():
    assert rows(ask('simultaneous', grid=[['1', '2', '3'], ['2', '3', '4']])) == {'x': '-1', 'y': '2'}  # manual
    r = rows(ask('polynomial', coefs=['1', '2', '-2']))                                              # manual
    assert (r['x_{1}'], r['x_{2}']) == (r'-1+\sqrt{3}', r'-1-\sqrt{3}')
    assert (r[r'x_{\text{min}}'], r[r'y_{\text{min}}']) == ('-1', '-3')
    r = rows(ask('polynomial', coefs=['1', '-6', '11', '-6']))
    assert [r[f'x_{{{i}}}'] for i in (1, 2, 3)] == ['3', '2', '1']
    assert rows(ask('polynomial', coefs=['1', '0', '1']))['x_{1}'] == 'i'
    assert ask('simultaneous', grid=[['1', '1', '1'], ['1', '1', '2']])['message'] == 'No solution'


@pytest.mark.parametrize('coefs, sign, answer', [
    (['1', '2', '-3'], '<', ['-3<x<1']), (['1', '2', '-3'], '≥', [r'x\le -3', r'x\ge 1']),
    (['1', '0', '0'], '≥', 'All real numbers'), (['1', '0', '0'], '<', 'No solution'),
    (['1', '-2', '1'], '≤', ['x=1']), (['1', '-2', '1'], '>', ['x<1', 'x>1']),
    (['1', '0', '1'], '>', 'All real numbers'), (['1', '-3', '2', '0'], '>', ['0<x<1', 'x>2']),
])
def test_inequality(coefs, sign, answer):
    reply = ask('inequality', coefs=coefs, sign=sign)
    assert reply.get('message', [row['latex'] for row in reply.get('rows', [])]) == answer


def test_ratio():
    assert rows(ask('ratio', type='A:B = X:D', known=['1', '2', '10'])) == {'X': '5'}  # manual


def test_statistics():
    data = [['1', '', '1'], ['2', '', '2'], ['3', '', '3'], ['4', '', '2'], ['5', '', '1']]
    r = rows(ask('statistics', {'frequency': True}, type='1-Variable', data=data))
    assert (r['\\bar{x}'], r['n'], r['Q_1'], r['\\text{Med}'], r['Q_3']) == ('3', '9', '2', '3', '4')  # manual
    data = [['20', '3150', ''], ['110', '7310', ''], ['200', '8800', ''], ['290', '9310', '']]
    reply = ask('statistics', {'format': 'Fix', 'digits': 3}, type='y=a+b ln x', data=data, estimate='160')
    fit = {row['label']: row['latex'] for row in reply['fit']}
    assert (fit['r'], fit['a'], fit['b'], fit['\\hat{y}']) == ('0.998', '-3857.984', '2357.532', '8106.898')  # manual


def test_distribution():
    d = lambda type, **more: rows(ask('distribution', type=type, **more))
    assert d('Normal PD', fields={'x': '36', 'σ': '2', 'μ': '35'})['f(36)'] == '0.1760326634'  # manual
    assert d('Normal CD', fields={'Lower': '-1.96', 'Upper': '1.96', 'σ': '1', 'μ': '0'})['P(-1.96\\le X\\le 1.96)'] == '0.9500042097'
    assert d('Normal CD', fields={'Lower': '110', 'Upper': '', 'σ': '10', 'μ': '100'})['P(110\\le X)'] == '0.1586552539'
    assert d('Inverse Normal', tail='Left', fields={'Area': '0.975', 'σ': '1', 'μ': '0'})['x'] == '1.959963985'
    r = d('Binomial CD', fields={'x': '3', 'N': '20', 'p': '0.25'})
    assert (r[r'P(X\le 3)'][:6], r[r'P(X\ge 3)'][:6]) == ('0.2251', '0.9087')  # tables: .2252, 1 - .0913
    assert d('Poisson CD', fields={'x': '2', 'λ': '3'})[r'P(X\le 2)'] == '0.4231900811'
    r = d('Binomial critical region', fields={'N': '20', 'p': '0.25', 'α': '0.05'})
    assert (r[r'P(X\le 1)'][:6], r[r'P(X\ge 9)'][:6]) == ('0.0243', '0.0409')  # tables: .0243, 1 - .9591


def test_table():
    reply = ask('table', f='x^2+1', g='', start='-1', end='1', step='1')
    assert reply['table'] == [['-1', '2'], ['0', '1'], ['1', '2']]


def test_base_n():
    assert ask('base_n', base='BIN', text='11+1')['bases']['BIN'] == '100'            # manual
    assert ask('base_n', base='DEC', text='d10+h10+b10+o10')['bases']['DEC'] == '36'  # manual
    assert ask('base_n', base='DEC', text='-1')['bases']['HEX'] == 'FFFFFFFF'
    assert ask('base_n', base='HEX', text='1F and F')['bases']['HEX'] == 'F'


def test_spreadsheet():
    cells = {'A1': '2', 'A2': '=A1*3', 'A3': '=Sum(A1:A2)', 'B1': '=B2', 'B2': '=B1'}
    reply = ask('spreadsheet', cells=cells)['cells']
    assert (reply['A2']['latex'], reply['A3']['latex']) == ('6', '8')
    assert reply['B1']['error'] == 'Circular ERROR'


# ---------- every function against Python's own maths ----------

ONE_NUMBER = {
    'sinh': math.sinh, 'cosh': math.cosh, 'tanh': math.tanh, 'asinh': math.asinh, 'acosh': math.acosh,
    'atanh': math.atanh, 'ln': math.log, 'log': math.log10, 'exp': math.exp, 'sqrt': math.sqrt, 'cbrt': math.cbrt,
    'Abs': abs, 'Int': math.trunc, 'Intg': math.floor, 'Rnd': lambda x: x,
    'P': NormalDist().cdf, 'Q': lambda t: abs(NormalDist().cdf(t) - 0.5), 'R': lambda t: NormalDist().cdf(-t),
}
SEVERAL = {'GCD(12,18)': '6', 'LCM(12,18)': '36', 'Sum(1,2,6)': '9', 'Mean(1,2,6)': '3', 'Min(4,-2)': '-2', 'Max(4,-2)': '4'}
OTHER_TESTS = {'Det', 'Trn', 'Ref', 'Rref', 'Identity', 'Angle', 'UnitV', 'Arg', 'Conjg', 'ReP', 'ImP', 'RanInt'}


def value(text, **more):
    """The full value of an answer, or None for an error."""
    reply = ask('calculate', more.pop('setup', {}), text=text, mode='calculate', **more)
    return float(sp.sympify(reply['answers'][0]['value'])) if 'answers' in reply else None


def python_value(function, x):
    try:
        return pytest.approx(function(x), rel=1e-9, abs=1e-12)
    except ValueError:
        return None


@pytest.mark.parametrize('x', [0, 1, -1, 0.5, -0.5, 2.5, -7, 30, 45, 60, 100, 0.001])
def test_every_function(x):
    trig = {}
    for unit, half_turn in {'Deg': 180, 'Rad': math.pi, 'Gra': 200}.items():
        for name in ('sin', 'cos', 'tan'):
            trig[name, unit] = lambda x, f=getattr(math, name), h=half_turn: f(x * math.pi / h)
            trig['a' + name, unit] = lambda x, f=getattr(math, 'a' + name), h=half_turn: f(x) * h / math.pi
    checks = {**{(name, 'Deg'): f for name, f in ONE_NUMBER.items()}, **trig}
    assert {name for name, _ in checks} | {t.split('(')[0] for t in SEVERAL} | OTHER_TESTS == set(engine.FUNCTIONS)
    for (name, unit), function in checks.items():
        if (name, unit, x) == ('tan', 'Gra', 100):
            continue
        assert value(f'{name}({x})', setup={'angle': unit}) == python_value(function, x), (name, unit)


@pytest.mark.parametrize('text, answer', SEVERAL.items())
def test_functions_of_several_numbers(text, answer):
    assert calc(text) == answer


def test_array_and_complex_functions():
    m = {'MatA': [['1', '2'], ['3', '4']], 'VctA': [['1'], ['0']], 'VctB': [['1'], ['1']]}
    grid = lambda *rows: r'\begin{bmatrix}' + r'\\'.join('&'.join(row) for row in rows) + r'\end{bmatrix}'
    for text, answer in {'Trn(MatA)': grid('13', '24'), 'Ref(MatA)': grid('12', '01'), 'Rref(MatA)': grid('10', '01'),
                         'Identity(2)': grid('10', '01'), 'Det(MatA)': '-2'}.items():
        assert calc(text, 'matrix', matrices=m) == answer
    assert calc('Angle(VctA,VctB)', 'vector', matrices=m) == '45'
    assert calc('UnitV(VctA)', 'vector', matrices=m) == grid('1', '0')
    for text, answer in {'Arg(i)': '90', 'Conjg(2+3i)': '2-3i', 'ReP(2+3i)': '2', 'ImP(2+3i)': '3'}.items():
        assert calc(text, 'complex') == answer
    assert calc('RanInt(1,2)') in ('1', '2')


# ---------- bugs found by testing ----------

@pytest.mark.parametrize('text, setup, answer', [
    (r'2\dfrac34', {}, r'\frac{11}{4}'),
    ('1{,}5', {}, 'Syntax ERROR'),  # was 15
    (r'\int_{0}^{1\EE^{-6}}\sqrt{x}\,dx', {}, r'6.666666667\times10^{-10}'),
    (r'\frac{d}{dx}\left(\frac{1}{x}\right)\Big|_{x=0.01}', {}, '-10000'),
    (r'\frac{d}{dx}\left(\sin\left(x\right)\right)\Big|_{x=1000}', RAD, '0.5623790763'),
    (r'\frac{d}{dx}\left(e^{-x^{2}}\right)\Big|_{x=0.00001}', {}, r'-2\times10^{-5}'),
    (r'\frac{d}{dx}\left(x^{2}\right)\Big|_{x=0}', {}, '0'),
    (r'\frac{d}{dx}\left(\frac{1}{x}\right)\Big|_{x=0}', {}, 'Math ERROR'),
    (r'2\degree30\prime', RAD, "2^\\circ 30' 0''"),
    (r'2\degree30\prime1.5\doubleprime', {'decimalMark': 'Comma'}, "2^\\circ 30' 1{,}5''"),
    (r'\sin\left(30\degree0\prime\right)', {}, r'\frac{1}{2}'),
    ('123456', {'engineer': True, 'format': 'Fix', 'digits': 2}, r'123.46\mathrm{k}'),
    ('R(10)', {}, r'7.619853024\times10^{-24}'), ('R(99999)', {}, '0'), ('Q(-1)', {}, '0.3413447461'),
    ('log(-2,1)', {}, 'Math ERROR'),
])
def test_fixed_answers(text, setup, answer):
    assert calc(text, setup=setup) == answer


def test_e_is_only_standard_form_in_one_line_input():
    assert value('2e+1', line=False) == pytest.approx(2 * math.e + 1)
    assert value('2e+1', line=True) == 20


def test_fixed_complex_answers():
    assert calc(r'\left(1+\sqrt{2}\right)i', 'complex') == r'\left(1+\sqrt{2}\right)i'
    assert calc(r'\ln\left(-1\right)', 'complex') == r'\pi i'
    assert calc(r'\frac{d}{dx}\left(\ln\left(x\right)+x\right)', 'complex') == r'1 + \frac{1}{x}'
    assert calc(r'6.63\EE^{-34}i', 'complex') == r'6.63\times10^{-34}i'


@pytest.mark.parametrize('text, start, answer', [
    ('x*10^15=3', '0', r'3\times10^{-15}'), ('3x=4.8*10^-19', '0', r'1.6\times10^{-19}'), ('ln(x)=-30', '1', r'9.357622969\times10^{-14}'),
    ('x^2=2*10^30', '1', r'1.414213562\times10^{15}'), ('x^2=10^-20', '1', r'1\times10^{-10}'), ('x^3=0', '1', '0'), ('x^3-3x^2+3x-1=0', '5', '1'),
])
def test_solve_any_size(text, start, answer):
    assert rows(ask('solve', text=text, variable='x', start=start)).get('x') == answer


def test_solve_without_a_solution():
    assert "Can't solve" in ask('solve', text='e^(-x)=0', variable='x', start='0')['error']  # was 230.26


def test_letters_for_calc():
    letters = lambda text, line: ask('variables', text=text, line=line)['names']
    assert letters('x nCr 2 + x*3E5 + Ans', True) == ['x']
    assert letters(r'\int_{0}^{A}2\,dx+\MatA', False) == ['A']


def test_small_upper_tails():
    r = rows(ask('distribution', type='Poisson CD', fields={'x': '50', 'λ': '3'}))
    assert r[r'P(X\ge 50)'] == r'1.248535487\times10^{-42}'


def test_base_n_lowest_number():
    assert ask('base_n', base='DEC', text='-2147483648')['bases']['HEX'] == '80000000'
    assert ask('base_n', base='DEC', text='2147483648')['error'] == 'Math ERROR'
