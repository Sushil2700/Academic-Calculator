# Scientific Calculator

A desktop calculator with the modes and settings of the Casio fx-991EX. Open it from the app menu or run `python3 calculator.py`.

Needs Python with sympy, GTK 4 and WebKitGTK 6.

- `engine.py` reads an expression, works it out and formats the answer
- `modes.py` has one function per mode (statistics, distributions, equations and so on)
- `calculator.py` is the window, plus a worker process that is stopped if a calculation takes over 15 seconds
- `windows.py` is the same window for Windows and macOS, using pywebview
- `ui/` is the page: `keys.js` lists every key and typed shortcut, `app.js` runs the modes
- `test_calculator.py` checks known answers: `python3 -m pytest`

## Packages

**Download them from [Releases](https://github.com/Sushil2700/Academic-Calculator/releases):**

| System | File | To install |
| --- | --- | --- |
| Fedora | `scientific-calculator.rpm` | `sudo dnf install ./scientific-calculator.rpm` |
| Any Linux | `scientific-calculator.flatpak` | `flatpak install --user scientific-calculator.flatpak` |
| macOS on Apple silicon | `scientific-calculator.dmg` | Drag the app to Applications. The first time, allow it in System Settings → Privacy & Security → Open Anyway |
| Windows 10 and 11 | `scientific-calculator.exe` | Run it. If SmartScreen appears, choose More info → Run anyway. Needs the WebView2 runtime, which Windows 11 includes |

To build them:

- `packaging/build-rpm.sh` and `packaging/build-flatpak.sh` run on Linux and put the file in `dist/`
- `.github/workflows/packages.yml` builds the macOS and Windows apps on every push. The files are at the bottom of the run's page under Actions
- `packaging/build-windows.sh` makes the Windows one on Linux instead, using Wine
