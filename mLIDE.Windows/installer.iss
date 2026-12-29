; mLIDE-Setup.exe: installs for the current user, no administrator needed
[Setup]
AppId={{7C0E4B7A-3C55-4B0B-9D0F-9C2B6E0A51D4}
AppName=mLIDE
AppVersion=1.0.0
AppPublisher=Coki Studios
DefaultDirName={autopf}\mLIDE
DisableProgramGroupPage=yes
PrivilegesRequired=lowest
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
SetupIconFile=mlide.ico
UninstallDisplayIcon={app}\mLIDE.exe
Compression=lzma2
SolidCompression=yes
WizardStyle=modern
OutputDir=..
OutputBaseFilename=mLIDE-Setup

[Languages]
Name: "es"; MessagesFile: "compiler:Languages\Spanish.isl"
Name: "en"; MessagesFile: "compiler:Default.isl"

[Tasks]
Name: "desktopicon"; Description: "{cm:CreateDesktopIcon}"; Flags: unchecked

[Files]
Source: "..\out\*"; DestDir: "{app}"; Flags: recursesubdirs ignoreversion

[Icons]
Name: "{autoprograms}\mLIDE"; Filename: "{app}\mLIDE.exe"
Name: "{autodesktop}\mLIDE"; Filename: "{app}\mLIDE.exe"; Tasks: desktopicon

[Run]
Filename: "{app}\mLIDE.exe"; Description: "{cm:LaunchProgram,mLIDE}"; Flags: nowait postinstall skipifsilent
