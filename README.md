# Scientific Calculator

A desktop calculator with the modes and settings of the Casio fx-991EX. Open it from the app menu or run `python3 calculator.py`.

Needs Python with sympy, GTK 4 and WebKitGTK 6.

- `engine.py` reads an expression, works it out and formats the answer
- `modes.py` has one function per mode (statistics, distributions, equations and so on)
- `calculator.py` is the window, plus a worker process that is stopped if a calculation takes over 15 seconds
- `ui/` is the page: `keys.js` lists every key and typed shortcut, `app.js` runs the modes
- `test_calculator.py` checks known answers: `python3 -m pytest`
