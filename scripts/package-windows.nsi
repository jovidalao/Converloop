Unicode True
!include LogicLib.nsh
!include x64.nsh
Name "Converloop"
OutFile "${OUTPUT}"
RequestExecutionLevel user
ManifestDPIAware true
SetCompressor /SOLID lzma
Icon "${ICON}"
UninstallIcon "${ICON}"
VIProductVersion "${VERSION}.0"
VIAddVersionKey "ProductName" "Converloop"
VIAddVersionKey "FileDescription" "Converloop Setup"
VIAddVersionKey "FileVersion" "${VERSION}"
VIAddVersionKey "LegalCopyright" "Converloop contributors"
!define ROOT "$LOCALAPPDATA\Programs\Converloop MyGo"
!define KEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\ConverloopMyGo"
!define EDGE "Software\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}"
!ifdef SIGNER
  !uninstfinalize 'powershell.exe -NoProfile -NonInteractive -File "${SIGNER}" "%1"' = 0
!endif

Page instfiles
UninstPage uninstConfirm
UninstPage instfiles

!macro RemovePayload dir
  Delete "${dir}\Uninstall.exe"
  Delete "${dir}\node.exe"
  Delete "${dir}\vcruntime140.dll"
  Delete "${dir}\vcruntime140_1.dll"
  Delete "${dir}\msvcp140.dll"
  Delete "${dir}\worker.cjs"
  RMDir /r /REBOOTOK "${dir}\node_modules"
  RMDir "${dir}"
!macroend

Function .onInit
  ${IfNot} ${RunningX64}
    MessageBox MB_ICONSTOP "Converloop requires 64-bit Windows." /SD IDOK
    Abort
  ${EndIf}
  ; Evergreen runtime registration is under the 32-bit registry view.
  SetRegView 32
  ReadRegStr $0 HKLM "${EDGE}" "pv"
  ${If} $0 == ""
  ${OrIf} $0 == "0.0.0.0"
    ReadRegStr $0 HKCU "${EDGE}" "pv"
    ${If} $0 == ""
    ${OrIf} $0 == "0.0.0.0"
      MessageBox MB_ICONSTOP "Install Microsoft Edge WebView2 Runtime, then run this installer again." /SD IDOK
      IfSilent +2
      ExecShell "open" "https://developer.microsoft.com/microsoft-edge/webview2/"
      Abort
    ${EndIf}
  ${EndIf}
FunctionEnd

Section
  ; Stage on the same volume. Never delete a user-supplied /D path.
  System::Call 'kernel32::CreateMutexW(p 0, i 0, w "Local\ConverloopInstaller") p.r1 ?e'
  Pop $2
  StrCmp $2 0 +2
  Goto busy
  StrCpy $INSTDIR "${ROOT}"
  CreateDirectory "$LOCALAPPDATA\Programs"
  IfFileExists "$INSTDIR.new\*.*" busy
  IfFileExists "$INSTDIR.old\*.*" busy
  ClearErrors
  SetOutPath "$INSTDIR.new"
  IfErrors busy
  File /r "${SOURCE}\*"
  WriteUninstaller "$INSTDIR.new\Uninstall.exe"
  SetOutPath "$TEMP"
  IfErrors failed
  IfFileExists "$INSTDIR\*.*" 0 install
  ReadRegStr $0 HKCU "${KEY}" "InstallLocation"
  StrCmp $0 $INSTDIR 0 failed
  IfFileExists "$INSTDIR\Uninstall.exe" 0 failed
  IfFileExists "$INSTDIR\Converloop.exe" 0 failed
  ; Write access fails while the installed executable is mapped.
  FileOpen $0 "$INSTDIR\Converloop.exe" a
  IfErrors failed
  FileClose $0
  Rename "$INSTDIR" "$INSTDIR.old"
  IfErrors failed
install:
  ClearErrors
  Rename "$INSTDIR.new" "$INSTDIR"
  IfErrors rollback
  IfFileExists "$INSTDIR.old\*.*" 0 shortcuts
  Delete "$INSTDIR.old\Converloop.exe"
  !insertmacro RemovePayload "$INSTDIR.old"
shortcuts:
  CreateShortCut "$SMPROGRAMS\Converloop.lnk" "$INSTDIR\Converloop.exe"
  WriteRegStr HKCU "${KEY}" "DisplayName" "Converloop"
  WriteRegStr HKCU "${KEY}" "DisplayVersion" "${VERSION}"
  WriteRegStr HKCU "${KEY}" "DisplayIcon" "$INSTDIR\Converloop.exe"
  WriteRegStr HKCU "${KEY}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "${KEY}" "UninstallString" '"$INSTDIR\Uninstall.exe"'
  WriteRegDWORD HKCU "${KEY}" "NoModify" 1
  WriteRegDWORD HKCU "${KEY}" "NoRepair" 1
  Goto done
rollback:
  Rename "$INSTDIR.old" "$INSTDIR"
failed:
  RMDir /r "$INSTDIR.new"
busy:
  MessageBox MB_ICONSTOP "Close Converloop and any other installer. Check disk space and try again." /SD IDOK
  Abort
done:
SectionEnd

Section "Uninstall"
  StrCmp "$INSTDIR" "${ROOT}" 0 invalid
  IfFileExists "$INSTDIR\Converloop.exe" 0 invalid
  ClearErrors
  Delete "$INSTDIR\Converloop.exe"
  IfErrors invalid
  Delete "$SMPROGRAMS\Converloop.lnk"
  DeleteRegKey HKCU "${KEY}"
  !insertmacro RemovePayload "$INSTDIR"
  Goto done
invalid:
  MessageBox MB_ICONSTOP "Close Converloop and run the uninstaller from its installation folder." /SD IDOK
  Abort
done:
SectionEnd
