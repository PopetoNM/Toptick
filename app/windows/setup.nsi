Unicode true
RequestExecutionLevel user
ManifestDPIAware true
ManifestSupportedOS all
SetCompressor zlib
SetDatablockOptimize off
CRCCheck force
!ifdef UPDATE_ONLY
  SilentInstall silent
!endif
!include "MUI2.nsh"
!include "x64.nsh"
!include "WinVer.nsh"
!include "LogicLib.nsh"
!include "../build/windows-test/payload.nsh"

Name "Toptick"
Caption "Toptick Setup"
OutFile "${OUTPUT}"
InstallDir "$LOCALAPPDATA\Programs\Toptick Personal"
!define MUI_ICON "../build/windows-test/Toptick.ico"
!define MUI_UNICON "../build/windows-test/Toptick.ico"
VIProductVersion "${NUMERIC}"
VIAddVersionKey "ProductName" "Toptick"
VIAddVersionKey "CompanyName" "Plamen"
VIAddVersionKey "FileDescription" "Toptick for Windows · Windows preview"
VIAddVersionKey "FileVersion" "${VERSION}"
VIAddVersionKey "ProductVersion" "${VERSION}"
VIAddVersionKey "LegalCopyright" "Toptick"
!define REGKEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\Toptick Personal"
!define MUI_ABORTWARNING
!define MUI_WELCOMEPAGE_TITLE "Install Toptick for Windows"
!define MUI_WELCOMEPAGE_TEXT "Independent futures replay simulator by Plamen.$\r$\nPractice on generated charts or connect your own account for historical replay.$\r$\n$\r$\nSetup installs Toptick for your Windows account. Close Toptick before continuing. Your saved replays and drawings stay in your profile.$\r$\n$\r$\nWindows preview  ·  ${VERSION}"
!define MUI_FINISHPAGE_RUN "$INSTDIR\Current\Toptick.exe"
!define MUI_FINISHPAGE_RUN_TEXT "Open Toptick"
!define MUI_FINISHPAGE_SHOWREADME ""
!define MUI_FINISHPAGE_SHOWREADME_TEXT "Add a desktop shortcut"
!define MUI_FINISHPAGE_SHOWREADME_FUNCTION DesktopShortcut
!define MUI_FINISHPAGE_SHOWREADME_NOTCHECKED
!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH
!define MUI_UNCONFIRMPAGE_TEXT_TOP "Remove Toptick? Your saved replays, journal, drawings and personal data will stay in your Windows profile."
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "English"

; Serialize the online installer, offline Setup, updater and uninstaller.
; Windows closes this handle on process exit, including a failed upgrade.
!macro LockSetup
  System::Call 'kernel32::CreateMutexW(p 0, i 0, w "Local\Toptick.Personal.Windows.Setup") p .r8 ?e'
  Pop $9
  ${If} $8 == 0
  ${OrIf} $9 == 183
    MessageBox MB_ICONSTOP "TT-105 · Another Toptick installation is in progress. Wait for it to finish." /SD IDOK
    Abort
  ${EndIf}
!macroend

!macro CheckApp slot onFailure
  IfFileExists "$INSTDIR\${slot}\Toptick.exe" 0 ${onFailure}
  IfFileExists "$INSTDIR\${slot}\ffmpeg.dll" 0 ${onFailure}
  IfFileExists "$INSTDIR\${slot}\LICENSE" 0 ${onFailure}
  IfFileExists "$INSTDIR\${slot}\LICENSES.chromium.html" 0 ${onFailure}
  IfFileExists "$INSTDIR\${slot}\resources\app\Studio\LICENSES.txt" 0 ${onFailure}
  IfFileExists "$INSTDIR\${slot}\resources\app\Studio\media\Car-Credits.txt" 0 ${onFailure}
  IfFileExists "$INSTDIR\${slot}\resources\tools\ffmpeg.exe" 0 ${onFailure}
  IfFileExists "$INSTDIR\${slot}\resources\tools\source\ffmpeg-9.1.tar.xz" 0 ${onFailure}
  IfFileExists "$INSTDIR\${slot}\resources\tools\source\build.sh" 0 ${onFailure}
  IfFileExists "$INSTDIR\${slot}\resources\tools\FFmpeg-LICENSE.txt" 0 ${onFailure}
  IfFileExists "$INSTDIR\${slot}\resources\app\entry.cjs" 0 ${onFailure}
  IfFileExists "$INSTDIR\${slot}\resources\app\Toptick-source.zip" 0 ${onFailure}
  IfFileExists "$INSTDIR\${slot}\resources\app\package.json" 0 ${onFailure}
  IfFileExists "$INSTDIR\${slot}\resources\app\Studio\app.js" 0 ${onFailure}
  IfFileExists "$INSTDIR\${slot}\resources\catalog\History.asar" 0 ${onFailure}
  IfFileExists "$INSTDIR\${slot}\resources\catalog\Markets.asar" 0 ${onFailure}
!macroend

Function .onInit
  !insertmacro LockSetup
  ${IfNot} ${RunningX64}
  ${OrIfNot} ${AtLeastWin10}
    MessageBox MB_ICONSTOP "TT-106 · Toptick needs 64-bit Windows 10 or later."
    Abort
  ${EndIf}
  ; Always use our per-user location, including on upgrade.
  StrCpy $INSTDIR "$LOCALAPPDATA\Programs\Toptick Personal"
FunctionEnd

Function DesktopShortcut
  CreateShortcut "$DESKTOP\Toptick Personal.lnk" "$INSTDIR\Current\Toptick.exe"
FunctionEnd

Section "Toptick"
  SetShellVarContext current
  SetRegView 64
  SetOutPath "$INSTDIR"
  ; Preserve a partial app slot without deleting unknown files. A complete
  ; Previous can then be restored before staging the verified payload.
  IfFileExists "$INSTDIR\Current\Toptick.exe" currentReady
  IfFileExists "$INSTDIR\Current\*.*" 0 restorePrevious
  GetTempFileName $5 "$INSTDIR"
  Delete "$5"
  ClearErrors
  Rename "$INSTDIR\Current" "$5.incomplete"
  IfErrors locked
restorePrevious:
  ; Recover the committed version after a power loss between the two renames.
  IfFileExists "$INSTDIR\Current\Toptick.exe" currentReady
  IfFileExists "$INSTDIR\Previous\Toptick.exe" 0 currentReady
  ClearErrors
  Rename "$INSTDIR\Previous" "$INSTDIR\Current"
  IfErrors locked
currentReady:
  IfFileExists "$INSTDIR\Current\Toptick.exe" 0 unpack
  StrCpy $4 100
checkRunning:
  ClearErrors
  FileOpen $0 "$INSTDIR\Current\Toptick.exe" a
  IfErrors waitForExit
  FileClose $0
  Goto unpack
waitForExit:
  IfSilent 0 locked
  IntOp $4 $4 - 1
  IntCmp $4 0 locked
  Sleep 300
  Goto checkRunning
unpack:
  ; A previous interrupted update may have hard links to the live archives.
  ; Never extract over them, even when running a full repair.
  IfFileExists "$INSTDIR\Incoming\*.*" 0 stage
  GetTempFileName $5 "$INSTDIR"
  Delete "$5"
  ClearErrors
  Rename "$INSTDIR\Incoming" "$5.incomplete"
  IfErrors locked
stage:
  ; Extract in isolation. Never modify a running or partially updated copy.
  SetOverwrite on
  AllowSkipFiles off
!ifdef UPDATE_ONLY
  IfFileExists "$INSTDIR\Current\Toptick.exe" +2 0
  Abort
  ; Both installers carry their own empty catalogs. Never link an old archive.
!endif
  !insertmacro Payload
  SetOutPath "$INSTDIR"
  ClearErrors
  !insertmacro CheckApp Incoming locked
  WriteUninstaller "$INSTDIR\Incoming\Uninstall.exe"
  IfErrors locked
  IfFileExists "$INSTDIR\Current\Toptick.exe" 0 commit
  !insertmacro RemovePayload Previous
  IfFileExists "$INSTDIR\Previous\*.*" 0 backupCurrent
  GetTempFileName $5 "$INSTDIR"
  Delete "$5"
  ClearErrors
  Rename "$INSTDIR\Previous" "$5.incomplete"
  IfErrors locked
backupCurrent:
  ClearErrors
  Rename "$INSTDIR\Current" "$INSTDIR\Previous"
  IfErrors locked
commit:
  StrCpy $4 10
tryCommit:
  ClearErrors
  Rename "$INSTDIR\Incoming" "$INSTDIR\Current"
  IfErrors 0 checkCommit
  IntOp $4 $4 - 1
  IntCmp $4 0 rollback
  Sleep 250
  Goto tryCommit
checkCommit:
  !insertmacro CheckApp Current undoCommit
  SetOutPath "$INSTDIR\Current"
  ClearErrors
  CreateShortcut "$SMPROGRAMS\Toptick Personal.lnk" "$INSTDIR\Current\Toptick.exe"
  IfErrors undoCommit
  ; Refresh only an existing desktop shortcut. A tracked link can otherwise
  ; follow the old file to Previous, which will be retired on the next swap.
  IfFileExists "$DESKTOP\Toptick Personal.lnk" 0 +2
  Call DesktopShortcut
  WriteRegStr HKCU "${REGKEY}" "DisplayName" "Toptick (personal history)"
  WriteRegStr HKCU "${REGKEY}" "Publisher" "Plamen"
  WriteRegStr HKCU "${REGKEY}" "DisplayVersion" "${VERSION}"
  WriteRegStr HKCU "${REGKEY}" "DisplayIcon" "$INSTDIR\Current\Toptick.exe"
  WriteRegStr HKCU "${REGKEY}" "InstallLocation" "$INSTDIR\Current"
  WriteRegStr HKCU "${REGKEY}" "UninstallString" '"$INSTDIR\Current\Uninstall.exe"'
  WriteRegDWORD HKCU "${REGKEY}" "NoRepair" 1
  WriteRegDWORD HKCU "${REGKEY}" "NoModify" 1
  WriteRegDWORD HKCU "${REGKEY}" "EstimatedSize" ${SIZE_KB}
  ; Keep one fallback until the next successful staging or uninstall.
  Goto done
undoCommit:
  SetOutPath "$INSTDIR"
  ClearErrors
  Rename "$INSTDIR\Current" "$INSTDIR\Incoming"
  IfErrors locked
rollback:
  IfFileExists "$INSTDIR\Previous\Toptick.exe" 0 locked
  StrCpy $4 20
retryRestore:
  ClearErrors
  Rename "$INSTDIR\Previous" "$INSTDIR\Current"
  IfErrors 0 locked
  IntOp $4 $4 - 1
  IntCmp $4 0 locked
  Sleep 250
  Goto retryRestore
locked:
  MessageBox MB_ICONSTOP "TT-105 · Unable to install Toptick. Close Toptick and try again." /SD IDOK
  Abort
done:
SectionEnd

Section "Uninstall"
  !insertmacro LockSetup
  SetShellVarContext current
  SetRegView 64
  StrCpy $INSTDIR "$LOCALAPPDATA\Programs\Toptick Personal"
  SetOutPath "$TEMP"
  ClearErrors
  Delete "$INSTDIR\Current\Toptick.exe"
  IfErrors 0 remove
  MessageBox MB_ICONSTOP "Close Toptick before uninstalling."
  Abort
remove:
  !insertmacro RemovePayload Current
  !insertmacro RemovePayload Previous
  !insertmacro RemovePayload Incoming
  Delete "$SMPROGRAMS\Toptick Personal.lnk"
  Delete "$DESKTOP\Toptick Personal.lnk"
  DeleteRegKey HKCU "${REGKEY}"
  RMDir "$INSTDIR"
SectionEnd
