# mLIDE for Windows

WinUI 3 version of mLIDE, with the same features as the Mac app (`../mLIDE.macOS`).

It is built on GitHub Actions (`.github/workflows/mlide-windows.yml`): download `mLIDE-Windows-x64.zip` from Releases, unzip it and run `mLIDE.exe`. No installer or runtime is needed. It is not signed, so Windows SmartScreen asks the first time.

The simulator and CS SeriaLink are the C++ in `../mLIDE.macOS/mLIDE/Core`, compiled to `mlidecore.dll`.
