#!/bin/sh
# Makes dist/scientific-calculator.exe on Linux, with Windows Python running in its own Wine folder.
# Needs wine, curl, unzip and ImageMagick.
set -e
cd "$(dirname "$0")/.."
mkdir -p build dist
export WINEPREFIX="$PWD/build/wine" WINEDEBUG=-all WINEDLLOVERRIDES="winemenubuilder.exe=d"
python=build/python/tools/python.exe
if [ ! -f $python ]; then
  curl -fLo build/python.zip https://api.nuget.org/v3-flatcontainer/python/3.14.11/python.3.14.11.nupkg
  unzip -q build/python.zip -d build/python
fi
wine $python -m pip install -q --no-warn-script-location \
  pywebview==6.2.1 pyinstaller==6.22.3 sympy==1.14.0 mpmath==1.3.0
magick -background none -density 384 ui/icon.svg -define icon:auto-resize=256,64,48,32,16 build/icon.ico
wine $python -m PyInstaller --noconfirm --onefile --windowed --name scientific-calculator \
  --icon "$(winepath -w build/icon.ico)" --add-data "$(winepath -w ui);ui" \
  --specpath build --workpath build/pyinstaller windows.py
