; 六本豆 (Liubendou Companion) 开源免密码 Windows 64 位 NSIS 安装程序脚本
; 特性：64 位校验 + WebView2Loader.dll + custom-protocol 内嵌前端与桌宠 +
;       原生 Win32 GUI 断点续传模型下载器（HF-Mirror / HuggingFace 多线路 + GGUF 魔数校验）+
;       WebView2 / VC++ 2015-2022 运行库检测 + 标准无密码卸载（不锁卸载、保留本地聊天存档）
;
; 构建方式详见 installer/README.md；本地 Windows 构建可传 /DBIN_DIR=..\src-tauri\target\release

Unicode true
!include "MUI2.nsh"
!include "x64.nsh"
!include "LogicLib.nsh"

!define APP_NAME "六本豆"
!define APP_EN "Liubendou"
!define APP_VERSION "0.13.0"
!define APP_EXE "六本豆.exe"
!define MODEL_FILE "liubendou-4b-q4_k_m.gguf"
!define UNINST_KEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\${APP_EN}"
!ifndef BIN_DIR
  !define BIN_DIR "..\src-tauri\target\x86_64-pc-windows-gnu\release"
!endif

Name "${APP_NAME} ${APP_VERSION}"
OutFile "..\release-out\Liubendou-Setup-${APP_VERSION}.exe"
InstallDir "$PROGRAMFILES64\${APP_EN}"
InstallDirRegKey HKLM "${UNINST_KEY}" "InstallLocation"
RequestExecutionLevel admin
SetCompressor /SOLID lzma

!define MUI_ICON "..\src-tauri\icons\icon.ico"
!define MUI_UNICON "..\src-tauri\icons\icon.ico"
!define MUI_ABORTWARNING
!define MUI_FINISHPAGE_RUN
!define MUI_FINISHPAGE_RUN_FUNCTION LaunchAsDesktopUser
!define MUI_FINISHPAGE_RUN_TEXT "立即启动 ${APP_NAME}"

!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_COMPONENTS
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH

!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES

!insertmacro MUI_LANGUAGE "SimpChinese"

VIProductVersion "0.13.0.0"
VIAddVersionKey /LANG=${LANG_SIMPCHINESE} "ProductName" "${APP_NAME}"
VIAddVersionKey /LANG=${LANG_SIMPCHINESE} "FileDescription" "${APP_NAME} 安装程序"
VIAddVersionKey /LANG=${LANG_SIMPCHINESE} "CompanyName" "Liubendou"
VIAddVersionKey /LANG=${LANG_SIMPCHINESE} "LegalCopyright" "Copyright (C) 2026 Liubendou"
VIAddVersionKey /LANG=${LANG_SIMPCHINESE} "FileVersion" "0.13.0.0"

Function LaunchAsDesktopUser
  Exec '"$WINDIR\explorer.exe" "$INSTDIR\${APP_EXE}"'
FunctionEnd

Function .onInit
  ${IfNot} ${RunningX64}
    MessageBox MB_OK|MB_ICONSTOP "${APP_NAME} 需要 64 位 Windows 10 或 Windows 11 系统。"
    Abort
  ${EndIf}
  SetRegView 64
FunctionEnd

Section "${APP_NAME} 主程序与核心组件（必选）" SecCore
  SectionIn RO
  SetRegView 64

  nsExec::ExecToLog 'taskkill /F /IM "${APP_EXE}" /T'
  Sleep 800
  nsExec::ExecToLog 'taskkill /F /IM "${APP_EXE}" /T'

  SetOutPath "$INSTDIR"
  File "/oname=${APP_EXE}" "${BIN_DIR}\neko-yandere-companion.exe"
  File "${BIN_DIR}\WebView2Loader.dll"

  SetOutPath "$INSTDIR\resources\bin"
  File "..\src-tauri\resources\bin\llama-server.exe"
  File "..\src-tauri\resources\bin\*.dll"

  CreateDirectory "$INSTDIR\resources\models"

  ; 1) 若目标目录已有字节级一致的本地模型，直接复用（覆盖升级 0 秒跳过）
  ; 2) 否则若安装包同目录存在离线模型，直接拷贝
  ; 3) 否则拉起原生 Win32 断点续传下载器（仅在安装阶段按需连接公开模型仓库）
  InitPluginsDir
  File "/oname=$PLUGINSDIR\ModelDownloader.exe" "ModelDownloader.exe"
  ExecWait '"$PLUGINSDIR\ModelDownloader.exe" --check-only "$INSTDIR\resources\models\${MODEL_FILE}"' $1
  ${If} $1 == 0
    DetailPrint "检测到已就绪的本地核心组件，直接复用（无需重新下载）。"
  ${ElseIf} ${FileExists} "$EXEDIR\${MODEL_FILE}"
    DetailPrint "正在部署同目录离线模型..."
    CopyFiles /FILESONLY "$EXEDIR\${MODEL_FILE}" "$INSTDIR\resources\models\${MODEL_FILE}"
  ${Else}
    DetailPrint "正在配置本地核心组件（支持断点续传）..."
    ExecWait '"$PLUGINSDIR\ModelDownloader.exe" --quiet-if-valid "$INSTDIR\resources\models\${MODEL_FILE}"' $0
    ${If} $0 == 2
      MessageBox MB_OK|MB_ICONINFORMATION "组件配置已暂停，进度已保存。稍后重新运行安装程序即可从断点继续。"
    ${ElseIf} $0 != 0
      MessageBox MB_OK|MB_ICONEXCLAMATION "核心组件配置未完成，请检查网络后重新运行安装程序（已下载进度会自动续传）。"
    ${EndIf}
  ${EndIf}

  CreateDirectory "$SMPROGRAMS\${APP_NAME}"
  CreateShortCut "$SMPROGRAMS\${APP_NAME}\${APP_NAME}.lnk" "$INSTDIR\${APP_EXE}" "" "$INSTDIR\${APP_EXE}" 0
  CreateShortCut "$SMPROGRAMS\${APP_NAME}\卸载 ${APP_NAME}.lnk" "$INSTDIR\Uninstall.exe"

  WriteUninstaller "$INSTDIR\Uninstall.exe"
  WriteRegStr HKLM "${UNINST_KEY}" "DisplayName" "${APP_NAME}"
  WriteRegStr HKLM "${UNINST_KEY}" "DisplayVersion" "${APP_VERSION}"
  WriteRegStr HKLM "${UNINST_KEY}" "Publisher" "Liubendou"
  WriteRegStr HKLM "${UNINST_KEY}" "DisplayIcon" "$INSTDIR\${APP_EXE}"
  WriteRegStr HKLM "${UNINST_KEY}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKLM "${UNINST_KEY}" "UninstallString" '"$INSTDIR\Uninstall.exe"'
  WriteRegDWORD HKLM "${UNINST_KEY}" "NoModify" 1
  WriteRegDWORD HKLM "${UNINST_KEY}" "NoRepair" 1

  ReadRegStr $0 HKLM "SOFTWARE\WOW6432Node\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}" "pv"
  ${If} $0 == ""
    ReadRegStr $0 HKCU "SOFTWARE\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}" "pv"
  ${EndIf}
  ${If} $0 == ""
    MessageBox MB_OK|MB_ICONINFORMATION "检测到旧版 Windows 尚未安装 Microsoft Edge WebView2 运行时。若打开后窗口空白，请安装微软官方 WebView2 Runtime。"
  ${EndIf}

  ${DisableX64FSRedirection}
  ${IfNot} ${FileExists} "$WINDIR\System32\vcruntime140_1.dll"
    MessageBox MB_OK|MB_ICONINFORMATION "检测到系统缺少 Microsoft Visual C++ 2015-2022 (x64) 运行库。如引擎未能启动，请安装微软官方 vc_redist.x64.exe。"
  ${EndIf}
  ${EnableX64FSRedirection}
SectionEnd

Section "创建桌面快捷方式" SecDesktop
  CreateShortCut "$DESKTOP\${APP_NAME}.lnk" "$INSTDIR\${APP_EXE}" "" "$INSTDIR\${APP_EXE}" 0
SectionEnd

Section /o "开机自动启动 ${APP_NAME}（可选）" SecAutostart
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "LiubendouCompanion" '"$INSTDIR\${APP_EXE}"'
SectionEnd

Function un.onInit
  SetRegView 64
FunctionEnd

Section "Uninstall"
  SetRegView 64
  nsExec::ExecToLog 'taskkill /F /IM "${APP_EXE}" /T'
  Sleep 800
  nsExec::ExecToLog 'taskkill /F /IM "${APP_EXE}" /T'

  Delete "$DESKTOP\${APP_NAME}.lnk"
  RMDir /r "$SMPROGRAMS\${APP_NAME}"
  DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "LiubendouCompanion"
  DeleteRegKey HKLM "${UNINST_KEY}"

  RMDir /r "$INSTDIR\resources"
  Delete "$INSTDIR\${APP_EXE}"
  Delete "$INSTDIR\WebView2Loader.dll"
  Delete "$INSTDIR\Uninstall.exe"
  RMDir "$INSTDIR"
SectionEnd
