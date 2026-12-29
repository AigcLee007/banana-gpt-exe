# The temporary 7z, extracted files and destination may coexist. Check after
# directory selection, before electron-builder closes or removes the old app.
!ifndef BUILD_UNINSTALLER
!ifdef APP_64_UNPACKED_SIZE
!include FileFunc.nsh
Section "-Check available space"
  System::Store "s"
  StrCpy $0 "$INSTDIR"
  findParent:
    IfFileExists "$0\*.*" measureDestination
    StrCpy $1 "$0"
    ${GetParent} "$0" $0
    StrCmp $0 "" insufficient
    StrCmp $0 $1 insufficient findParent
  measureDestination:
    System::Call 'kernel32::GetDiskFreeSpaceExW(w r0, *l .r1, p 0, p 0) i.r2'
    StrCmp $2 0 insufficient
    System::Call 'kernel32::GetDiskFreeSpaceExW(w "$TEMP", *l .r3, p 0, p 0) i.r2'
    StrCmp $2 0 insufficient
    System::Int64Op ${APP_64_UNPACKED_SIZE} * 1024
    Pop $4
    System::Int64Op $4 + 134217728
    Pop $5
    System::Int64Op $1 < $5
    Pop $2
    StrCmp $2 1 insufficient
    System::Int64Op $5 + $4
    Pop $5
    System::Call 'kernel32::GetVolumePathNameW(w r0, w .r1, i ${NSIS_MAX_STRLEN}) i.r2'
    StrCmp $2 0 insufficient
    System::Call 'kernel32::GetVolumePathNameW(w "$TEMP", w .r0, i ${NSIS_MAX_STRLEN}) i.r2'
    StrCmp $2 0 insufficient
    StrCmp $0 $1 0 checkTemp
    System::Int64Op $5 + $4
    Pop $5
  checkTemp:
    System::Int64Op $3 < $5
    Pop $2
    StrCmp $2 1 insufficient doneSpace
  insufficient:
    MessageBox MB_OK|MB_ICONSTOP "安装或临时目录空间不足，或无法读取磁盘。请清理空间后重试。" /SD IDOK
    SetErrorLevel 112
    Quit
  doneSpace:
    System::Store "l"
SectionEnd
!endif
!endif
