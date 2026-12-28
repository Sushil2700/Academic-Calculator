#!/bin/sh
# Makes dist/scientific-calculator.rpm for Fedora. Needs rpmbuild.
set -e
cd "$(dirname "$0")/.."
mkdir -p dist
rpmbuild -bb --quiet --define "_topdir $PWD/build/rpm" --define "source $PWD" --define "_buildhost localhost" \
  packaging/scientific-calculator.spec
cp build/rpm/RPMS/noarch/*.rpm dist/scientific-calculator.rpm
