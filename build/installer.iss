; PianoPlayer / build / installer.iss
;
; Inno Setup 6 script for PianoPlayer-Setup.exe.
; Built by build\build.bat after PyInstaller makes dist\PianoPlayer-app\:
;     ISCC /DAppVersion=2.1.0 build\installer.iss   ->  dist\PianoPlayer-Setup.exe
;
; Per-user install (no admin, no UAC) into %LOCALAPPDATA%\Programs\Piano Player,
; so the in-app updater can run this installer silently:
;     PianoPlayer-Setup.exe /VERYSILENT /SUPPRESSMSGBOXES /NORESTART
;                           /CLOSEAPPLICATIONS /RELAUNCH=1 /WAITPID=<app pid>
; /WAITPID  waits (max 20s) for the running app to exit before copying files.
; /RELAUNCH reopens the app after a silent install.
; bridge._install_mode() treats a PianoPlayer.exe that has unins000.exe next to
; it as "installed" - keep the default uninstaller name.

#ifndef AppVersion
  #define AppVersion "0.0.0"
#endif
#ifndef AppSrc
  #define AppSrc "..\dist\PianoPlayer-app"
#endif
#define AppName "Piano Player"
#define AppExe  "PianoPlayer.exe"

[Setup]
; Never change AppId: it is how Windows knows this is the same app on update.
AppId={{83873CE2-4702-4046-9C2F-D5534C820B63}
AppName={#AppName}
AppVersion={#AppVersion}
AppVerName={#AppName} {#AppVersion}
AppPublisher=RainBryan
AppPublisherURL=https://rainbryan.com
AppSupportURL=https://github.com/RainBryan/PianoPlayer/issues
AppUpdatesURL=https://github.com/RainBryan/PianoPlayer/releases/latest
VersionInfoVersion={#AppVersion}
VersionInfoDescription={#AppName} Setup
PrivilegesRequired=lowest
DefaultDirName={autopf}\{#AppName}
DisableProgramGroupPage=yes
DisableReadyPage=yes
UsePreviousAppDir=yes
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
MinVersion=10.0
OutputDir=..\dist
OutputBaseFilename=PianoPlayer-Setup
SetupIconFile=icon.ico
UninstallDisplayIcon={app}\{#AppExe}
UninstallDisplayName={#AppName}
WizardStyle=modern
Compression=lzma2/max
SolidCompression=yes
CloseApplications=yes
RestartApplications=no
SetupLogging=yes

[Languages]
Name: "english"; MessagesFile: "compiler:Default.isl"

[Tasks]
Name: "desktopicon"; Description: "{cm:CreateDesktopIcon}"; GroupDescription: "{cm:AdditionalIcons}"

[InstallDelete]
; The folder is replaced wholesale on update, so no stale files survive.
Type: filesandordirs; Name: "{app}\_internal"

[Files]
Source: "{#AppSrc}\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs

[Icons]
Name: "{autoprograms}\{#AppName}"; Filename: "{app}\{#AppExe}"
Name: "{autodesktop}\{#AppName}"; Filename: "{app}\{#AppExe}"; Tasks: desktopicon

[Run]
; Wizard install: "Launch Piano Player" checkbox on the last page.
Filename: "{app}\{#AppExe}"; Description: "{cm:LaunchProgram,{#AppName}}"; Flags: nowait postinstall skipifsilent
; Silent update from inside the app: reopen it.
Filename: "{app}\{#AppExe}"; Flags: nowait; Check: ShouldRelaunch

[Code]
const
  SYNCHRONIZE = $00100000;

function OpenProcess(dwDesiredAccess: DWORD; bInheritHandle: BOOL; dwProcessId: DWORD): THandle;
  external 'OpenProcess@kernel32.dll stdcall';
function WaitForSingleObject(hHandle: THandle; dwMilliseconds: DWORD): DWORD;
  external 'WaitForSingleObject@kernel32.dll stdcall';
function CloseHandle(hObject: THandle): BOOL;
  external 'CloseHandle@kernel32.dll stdcall';

function ShouldRelaunch: Boolean;
begin
  Result := WizardSilent and (ExpandConstant('{param:RELAUNCH|0}') = '1');
end;

function PrepareToInstall(var NeedsRestart: Boolean): String;
var
  Pid: Integer;
  H: THandle;
begin
  Result := '';
  { The app starts this installer and then closes itself; wait for it. }
  Pid := StrToIntDef(ExpandConstant('{param:WAITPID|0}'), 0);
  if Pid > 0 then
  begin
    H := OpenProcess(SYNCHRONIZE, False, Pid);
    if H <> 0 then
    begin
      WaitForSingleObject(H, 20000);
      CloseHandle(H);
    end;
  end;
end;

procedure CurUninstallStepChanged(CurUninstallStep: TUninstallStep);
var
  DataDir: String;
begin
  if CurUninstallStep = usPostUninstall then
  begin
    DataDir := ExpandConstant('{%USERPROFILE}\PianoPlayer');
    if DirExists(DataDir) and not UninstallSilent then
      if MsgBox('Also delete your songs and settings?' + #13#10#13#10 +
                'They are in ' + DataDir + '. Choose No to keep them in case ' +
                'you install Piano Player again.',
                mbConfirmation, MB_YESNO or MB_DEFBUTTON2) = IDYES then
        DelTree(DataDir, True, True, True);
  end;
end;
