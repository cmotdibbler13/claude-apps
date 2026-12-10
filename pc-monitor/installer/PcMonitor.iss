; The PC Monitor installer (Inno Setup 6). Built by .github/workflows/pc-monitor-release.yml:
;   iscc /DAppVersion=1.2.1 /DPublishDir=<folder from dotnet publish> /DOutputDir=<where to put the Setup> installer\PcMonitor.iss
; It always installs to Program Files: "Start with Windows" runs the app with administrator
; rights, so the app must live somewhere that cannot be changed without those rights.

#ifndef AppVersion
  #error Pass the version: /DAppVersion=x.y.z
#endif
#ifndef PublishDir
  #define PublishDir "..\publish"
#endif
#ifndef OutputDir
  #define OutputDir "..\dist"
#endif

[Setup]
AppId={{6E0C6C55-7B0B-4B77-9C0B-5A6C0E0D4A21}
AppName=PC Monitor
AppVersion={#AppVersion}
AppVerName=PC Monitor {#AppVersion}
AppPublisher=claude-apps (unofficial personal project)
AppPublisherURL=https://github.com/cmotdibbler13/claude-apps
DefaultDirName={autopf}\PC Monitor
DisableDirPage=yes
DisableProgramGroupPage=yes
PrivilegesRequired=admin
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
MinVersion=10.0.17763
OutputDir={#OutputDir}
OutputBaseFilename=PC-Monitor-Setup-{#AppVersion}
SetupIconFile=..\src\PcMonitor.App\app.ico
UninstallDisplayIcon={app}\PcMonitor.exe
UninstallDisplayName=PC Monitor
VersionInfoVersion={#AppVersion}
VersionInfoProductName=PC Monitor
VersionInfoDescription=PC Monitor Setup
Compression=lzma2/max
SolidCompression=yes
WizardStyle=modern
; The running copy is stopped by the code below (it lives in the tray and has no window to close).
CloseApplications=no

[Files]
Source: "{#PublishDir}\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs

[Icons]
Name: "{autoprograms}\PC Monitor"; Filename: "{app}\PcMonitor.exe"; WorkingDir: "{app}"; Comment: "Temperatures of the processor, graphics card, motherboard and drives"

[Run]
; An update: put it back where it was, in the tray.
Filename: "{app}\PcMonitor.exe"; Parameters: "--tray"; Flags: nowait runascurrentuser; Check: WasRunning
; A first install: offer to open it. Started with the installer's rights, so there is no second approval prompt.
Filename: "{app}\PcMonitor.exe"; Description: "Open PC Monitor now"; Flags: nowait postinstall skipifsilent runascurrentuser; Check: not WasRunning

[UninstallRun]
; "Start with Windows" is a scheduled task: without this it would be left pointing at a program that is gone.
Filename: "{sys}\schtasks.exe"; Parameters: "/Delete /TN ""PC Monitor"" /F"; Flags: runhidden; RunOnceId: "RemoveStartWithWindows"

[Code]
var
  Running: Boolean;

function WasRunning: Boolean;
begin
  Result := Running;
end;

{ Stops every running copy. True if there was one. }
function StopApp: Boolean;
var
  Code: Integer;
begin
  Result := Exec(ExpandConstant('{sys}\taskkill.exe'), '/F /IM PcMonitor.exe', '', SW_HIDE, ewWaitUntilTerminated, Code) and (Code = 0);
  if Result then
    Sleep(2000);  { Windows keeps a program's files locked for a moment after it has stopped }
end;

function PrepareToInstall(var NeedsRestart: Boolean): String;
begin
  Running := StopApp;
  Result := '';
end;

function InitializeUninstall: Boolean;
begin
  StopApp;
  Result := True;
end;

procedure CurStepChanged(CurStep: TSetupStep);
begin
  if (CurStep = ssPostInstall) and (not WizardSilent)
     and (not RegKeyExists(HKEY_LOCAL_MACHINE, 'SYSTEM\CurrentControlSet\Services\PawnIO')) then
    MsgBox('PC Monitor is installed.' + #13#10 + #13#10
      + 'The PawnIO sensor driver is not on this PC, so the motherboard and processor readings will show "not available" until it is installed.' + #13#10 + #13#10
      + 'To install it, open a terminal and run:' + #13#10
      + '    winget install namazso.PawnIO' + #13#10 + #13#10
      + 'Then open PC Monitor again.', mbInformation, MB_OK);
end;
