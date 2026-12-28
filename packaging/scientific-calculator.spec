Name:      scientific-calculator
Version:   1.0.0
Release:   1
Summary:   Exact answers, calculus, statistics and distributions
# The project has no licence yet. MIT is for MathLive and OFL for the fonts
License:   LicenseRef-Not-Chosen AND MIT AND OFL-1.1
URL:       https://github.com/Sushil2700/Academic-Calculator
BuildArch: noarch
Requires:  python3-gobject gtk4 webkitgtk6.0 python3-sympy

%description
A desktop calculator with the modes and settings of the Casio fx-991EX.

%install
app=%{buildroot}%{_datadir}/%{name} id=local.scientific.calculator
mkdir -p $app %{buildroot}%{_bindir}
cd %{source}
cp -r calculator.py engine.py modes.py ui $app
chmod 755 $app/calculator.py
ln -s %{_datadir}/%{name}/calculator.py %{buildroot}%{_bindir}/%{name}
install -Dm644 packaging/$id.desktop -t %{buildroot}%{_datadir}/applications
install -Dm644 ui/icon.svg %{buildroot}%{_datadir}/icons/hicolor/scalable/apps/$id.svg

%files
%{_bindir}/%{name}
%{_datadir}/%{name}
%{_datadir}/applications/*
%{_datadir}/icons/hicolor/scalable/apps/*
