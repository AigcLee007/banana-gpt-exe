# Check before the old app is closed or uninstalled. Use FileFunc's 64-bit
# space query, then compare in MiB so large drives fit NSIS integer registers.
!ifndef BUILD_UNINSTALLER
!ifdef APP_64_UNPACKED_SIZE
!include FileFunc.nsh
Section "-Check available space"
  Push $0
  Push $1
  Push $2
  Push $3
  Push $4
  Push $5
  ${GetRoot} "$INSTDIR" $0
  ${GetRoot} "$TEMP" $1
  StrCmp $0 "" insufficient
  StrCmp $1 "" insufficient
  ${DriveSpace} "$0" "/D=F /S=M" $2
  IfErrors insufficient
  ${DriveSpace} "$1" "/D=F /S=M" $3
  IfErrors insufficient
  IntOp $4 ${APP_64_UNPACKED_SIZE} / 1024
  IntOp $4 $4 + 1
  IntOp $5 $4 + 128
  IntCmp $2 $5 0 insufficient 0
  # TEMP holds the 7z and extracted files. Add the destination copy if shared.
  IntOp $5 $5 + $4
  StrCmp $0 $1 0 +2
  IntOp $5 $5 + $4
  IntCmp $3 $5 doneSpace insufficient doneSpace
  insufficient:
    MessageBox MB_OK|MB_ICONSTOP "安装或临时目录空间不足，或无法读取磁盘。请清理空间后重试。" /SD IDOK
    SetErrorLevel 112
    Quit
  doneSpace:
    Pop $5
    Pop $4
    Pop $3
    Pop $2
    Pop $1
    Pop $0
SectionEnd
!endif
!endif
