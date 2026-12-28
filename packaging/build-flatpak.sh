#!/bin/sh
# Makes dist/scientific-calculator.flatpak. Needs flatpak with org.gnome.Platform//51, and pip.
set -e
cd "$(dirname "$0")/.."
id=local.scientific.calculator
build=build/flatpak
rm -rf $build
mkdir -p dist

# Everything is Python, so the plain runtime does the SDK's job too
flatpak build-init $build $id org.gnome.Platform org.gnome.Platform 51
app=$build/files/calculator
python3 -m pip install -q --no-compile --target $app sympy==1.14.0 mpmath==1.3.0
rm -rf $app/bin $app/share
cp -r calculator.py engine.py modes.py ui $app
install -D packaging/launcher.sh $build/files/bin/scientific-calculator
install -Dm644 packaging/$id.desktop -t $build/files/share/applications
install -Dm644 ui/icon.svg $build/files/share/icons/hicolor/scalable/apps/$id.svg
# Flatpak resets file dates, so the compiled files must not depend on them
flatpak build $build python3 -m compileall -q -j 4 --invalidation-mode unchecked-hash /app/calculator

flatpak build-finish $build --command=scientific-calculator \
  --socket=wayland --socket=fallback-x11 --share=ipc --device=dri
flatpak build-export build/repo $build
flatpak build-bundle build/repo dist/scientific-calculator.flatpak $id \
  --runtime-repo=https://flathub.org/repo/flathub.flatpakrepo
