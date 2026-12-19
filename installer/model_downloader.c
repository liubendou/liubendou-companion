// 六本豆 (Liubendou) 原生 Win32 GUI 高速断点续传组件下载器 (ModelDownloader.exe)
// 100% 锁定与本地离线版字节级完全一致的模型：
//   Qwen3.5-4B-Uncensored-HauhauCS-Aggressive-Q4_K_M.gguf (精确 2,707,513,696 bytes)
// 线路策略：
//   1) 国内高速直连节点 (hf-mirror.com, NO_PROXY -> 国内 IP 实测 12~17 MB/s 直出 302)
//   2) 代理/海外高速节点 (huggingface.co, AUTOMATIC_PROXY -> 实测 8~15 MB/s)
//   3) 自动代理兜底节点 (hf-mirror.com, AUTOMATIC_PROXY)
// 彻底修复：强制启用 __USE_MINGW_ANSI_STDIO=1 消除 msvcrt.dll 下 %ls/%llu 乱码 + 支持手动 308 重定向 + 断点续传 + GGUF 魔数终验

#define __USE_MINGW_ANSI_STDIO 1
#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <bcrypt.h>
#include <shellapi.h>
#include <winhttp.h>
#include <commctrl.h>
#include <stdio.h>
#include <wchar.h>

#define ID_CANCEL   101
#define ID_PROGRESS 102
#define WM_APP_PROGRESS (WM_APP + 1)
#define WM_APP_DONE     (WM_APP + 2)

#define EXPECTED_SIZE 2707513696ULL
#define EXPECTED_SHA256 "79e28ecacf84e75b6056cf4059636d435aa9eb67795780f7b7dbc7d32a962741"
#define MAX_RETRIES   30

typedef struct {
    const wchar_t *name;
    const wchar_t *host;
    const wchar_t *path;
    int prefer_direct;
} MirrorSource;

static const MirrorSource SOURCES[3] = {
    {
        L"高速直连镜像 (HF-Mirror)",
        L"hf-mirror.com",
        L"/HauhauCS/Qwen3.5-4B-Uncensored-HauhauCS-Aggressive/resolve/main/Qwen3.5-4B-Uncensored-HauhauCS-Aggressive-Q4_K_M.gguf",
        1
    },
    {
        L"镜像代理通道 (HF-Mirror)",
        L"hf-mirror.com",
        L"/HauhauCS/Qwen3.5-4B-Uncensored-HauhauCS-Aggressive/resolve/main/Qwen3.5-4B-Uncensored-HauhauCS-Aggressive-Q4_K_M.gguf",
        0
    },
    {
        L"官方源通道 (HuggingFace)",
        L"huggingface.co",
        L"/HauhauCS/Qwen3.5-4B-Uncensored-HauhauCS-Aggressive/resolve/main/Qwen3.5-4B-Uncensored-HauhauCS-Aggressive-Q4_K_M.gguf",
        0
    }
};

static HWND g_hwnd = NULL;
static HWND g_lbl_status = NULL;
static HWND g_lbl_detail = NULL;
static HWND g_progress = NULL;
static HWND g_btn_cancel = NULL;
static HFONT g_font_bold = NULL;
static HFONT g_font_norm = NULL;

static wchar_t g_target_path[1024] = {0};
static wchar_t g_part_path[1040] = {0};
static volatile LONG g_cancelled = 0;
static int g_exit_code = 1;

static wchar_t g_ui_status[256] = {0};
static wchar_t g_ui_detail[256] = {0};
static int g_ui_permille = 0;
static CRITICAL_SECTION g_cs;

static void post_ui(const wchar_t *status, const wchar_t *detail, int permille) {
    EnterCriticalSection(&g_cs);
    if (status) { wcsncpy(g_ui_status, status, 255); g_ui_status[255] = L'\0'; }
    if (detail) { wcsncpy(g_ui_detail, detail, 255); g_ui_detail[255] = L'\0'; }
    if (permille >= 0) g_ui_permille = permille;
    LeaveCriticalSection(&g_cs);
    if (g_hwnd && !g_cancelled) PostMessageW(g_hwnd, WM_APP_PROGRESS, 0, 0);
}

static unsigned long long get_file_size_u64(const wchar_t *path) {
    WIN32_FILE_ATTRIBUTE_DATA fad;
    if (!GetFileAttributesExW(path, GetFileExInfoStandard, &fad)) return 0;
    LARGE_INTEGER li;
    li.HighPart = (LONG)fad.nFileSizeHigh;
    li.LowPart = fad.nFileSizeLow;
    return (unsigned long long)li.QuadPart;
}

static int verify_gguf_file(const wchar_t *path, int report_ui) {
    unsigned long long sz = get_file_size_u64(path);
    if (sz != EXPECTED_SIZE) return 0;
    HANDLE h = CreateFileW(path, GENERIC_READ, FILE_SHARE_READ, NULL, OPEN_EXISTING, FILE_FLAG_SEQUENTIAL_SCAN, NULL);
    if (h == INVALID_HANDLE_VALUE) return 0;

    char magic[4] = {0};
    DWORD rd = 0;
    if (!ReadFile(h, magic, 4, &rd, NULL) || rd != 4 ||
        magic[0] != 'G' || magic[1] != 'G' || magic[2] != 'U' || magic[3] != 'F') {
        CloseHandle(h);
        return 0;
    }

    LARGE_INTEGER zero = {0};
    SetFilePointerEx(h, zero, NULL, FILE_BEGIN);

    BCRYPT_ALG_HANDLE hAlg = NULL;
    BCRYPT_HASH_HANDLE hHash = NULL;
    BYTE *chunk = (BYTE *)HeapAlloc(GetProcessHeap(), 0, 1048576);
    int ok = 0;

    if (chunk && BCryptOpenAlgorithmProvider(&hAlg, BCRYPT_SHA256_ALGORITHM, NULL, 0) == 0) {
        if (BCryptCreateHash(hAlg, &hHash, NULL, 0, NULL, 0, 0) == 0) {
            unsigned long long hashed = 0;
            int read_err = 0;
            while (!g_cancelled) {
                DWORD got = 0;
                if (!ReadFile(h, chunk, 1048576, &got, NULL)) { read_err = 1; break; }
                if (got == 0) break;
                if (BCryptHashData(hHash, chunk, got, 0) != 0) { read_err = 1; break; }
                hashed += got;
                if (report_ui && (hashed % (64ULL * 1048576ULL) == 0 || hashed == sz)) {
                    wchar_t dt[128];
                    swprintf(dt, 128, L"正在执行 SHA-256 密码学完整性校验（%.0f%%）...", (hashed * 100.0) / sz);
                    post_ui(L"正在核验本地模型完整性...", dt, 1000);
                }
            }
            unsigned char digest[32] = {0};
            if (!read_err && !g_cancelled && hashed == EXPECTED_SIZE &&
                BCryptFinishHash(hHash, digest, 32, 0) == 0) {
                char hex[65] = {0};
                for (int i = 0; i < 32; i++) sprintf(hex + i * 2, "%02x", digest[i]);
                hex[64] = '\0';
                if (strcmp(hex, EXPECTED_SHA256) == 0) ok = 1;
            }
            BCryptDestroyHash(hHash);
        }
        BCryptCloseAlgorithmProvider(hAlg, 0);
    }
    if (chunk) HeapFree(GetProcessHeap(), 0, chunk);
    CloseHandle(h);
    return ok;
}

static int open_following_redirects(
    HINTERNET hSession,
    const wchar_t *init_host,
    const wchar_t *init_path,
    unsigned long long offset,
    HINTERNET *out_conn,
    HINTERNET *out_req,
    DWORD *out_status
) {
    wchar_t cur_host[256];
    wchar_t cur_path[4096];
    wcsncpy(cur_host, init_host, 255); cur_host[255] = L'\0';
    wcsncpy(cur_path, init_path, 4095); cur_path[4095] = L'\0';
    INTERNET_PORT cur_port = INTERNET_DEFAULT_HTTPS_PORT;
    DWORD cur_flags = WINHTTP_FLAG_SECURE;

    DWORD no_auto_redir = WINHTTP_OPTION_REDIRECT_POLICY_NEVER;

    for (int hop = 0; hop < 8 && !g_cancelled; hop++) {
        HINTERNET hConn = WinHttpConnect(hSession, cur_host, cur_port, 0);
        if (!hConn) return 0;

        HINTERNET hReq = WinHttpOpenRequest(
            hConn, L"GET", cur_path, NULL, WINHTTP_NO_REFERER,
            WINHTTP_DEFAULT_ACCEPT_TYPES, cur_flags);
        if (!hReq) {
            WinHttpCloseHandle(hConn);
            return 0;
        }

        // 手动处理所有 301/302/303/307/308 跳转，确保跨域名跳转依然精准携带 Range 断点续传头
        WinHttpSetOption(hReq, WINHTTP_OPTION_REDIRECT_POLICY, &no_auto_redir, sizeof(no_auto_redir));
        if (offset > 0) {
            wchar_t range_hdr[96];
            swprintf(range_hdr, 96, L"Range: bytes=%llu-\r\n", offset);
            WinHttpAddRequestHeaders(hReq, range_hdr, (DWORD)-1, WINHTTP_ADDREQ_FLAG_ADD);
        }

        if (!WinHttpSendRequest(hReq, WINHTTP_NO_ADDITIONAL_HEADERS, 0, WINHTTP_NO_REQUEST_DATA, 0, 0, 0) ||
            !WinHttpReceiveResponse(hReq, NULL)) {
            WinHttpCloseHandle(hReq);
            WinHttpCloseHandle(hConn);
            return 0;
        }

        DWORD sc = 0;
        DWORD sc_len = sizeof(sc);
        WinHttpQueryHeaders(hReq, WINHTTP_QUERY_STATUS_CODE | WINHTTP_QUERY_FLAG_NUMBER,
                            WINHTTP_HEADER_NAME_BY_INDEX, &sc, &sc_len, WINHTTP_NO_HEADER_INDEX);

        if (sc == 301 || sc == 302 || sc == 303 || sc == 307 || sc == 308) {
            wchar_t loc[4096] = {0};
            DWORD loc_len = sizeof(loc);
            BOOL got_loc = WinHttpQueryHeaders(hReq, WINHTTP_QUERY_LOCATION,
                                               WINHTTP_HEADER_NAME_BY_INDEX, loc, &loc_len, WINHTTP_NO_HEADER_INDEX);
            WinHttpCloseHandle(hReq);
            WinHttpCloseHandle(hConn);
            if (!got_loc || loc[0] == L'\0') return 0;

            if (loc[0] == L'/' && loc[1] != L'/') {
                wcsncpy(cur_path, loc, 4095);
                cur_path[4095] = L'\0';
            } else {
                wchar_t norm_loc[4104] = {0};
                if (loc[0] == L'/' && loc[1] == L'/') {
                    swprintf(norm_loc, 4104, L"https:%ls", loc);
                } else {
                    wcsncpy(norm_loc, loc, 4095);
                }
                URL_COMPONENTSW uc;
                ZeroMemory(&uc, sizeof(uc));
                uc.dwStructSize = sizeof(uc);
                wchar_t next_host[256] = {0};
                wchar_t next_path[2048] = {0};
                wchar_t next_extra[2048] = {0};
                uc.lpszHostName = next_host;
                uc.dwHostNameLength = 255;
                uc.lpszUrlPath = next_path;
                uc.dwUrlPathLength = 2047;
                uc.lpszExtraInfo = next_extra;
                uc.dwExtraInfoLength = 2047;
                if (!WinHttpCrackUrl(norm_loc, 0, 0, &uc)) return 0;
                // 安全红线：严禁 HTTPS -> HTTP 降级跳转
                if (uc.nScheme != INTERNET_SCHEME_HTTPS) return 0;
                wcsncpy(cur_host, next_host, 255); cur_host[255] = L'\0';
                swprintf(cur_path, 4096, L"%ls%ls", next_path, next_extra);
                cur_port = uc.nPort;
                cur_flags = WINHTTP_FLAG_SECURE;
            }
            continue;
        }

        *out_conn = hConn;
        *out_req = hReq;
        *out_status = sc;
        return 1;
    }
    return 0;
}

static DWORD WINAPI download_thread(LPVOID param) {
    (void)param;

    if (verify_gguf_file(g_target_path, 1)) {
        post_ui(L"本地核心组件已就绪", L"SHA-256 完整性校验通过", 1000);
        g_exit_code = 0;
        PostMessageW(g_hwnd, WM_APP_DONE, 0, 0);
        return 0;
    }

    BYTE *buf = (BYTE *)HeapAlloc(GetProcessHeap(), 0, 262144);
    int success = 0;

    for (int attempt = 0; attempt < MAX_RETRIES && !g_cancelled; attempt++) {
        const MirrorSource *src = &SOURCES[attempt % 3];

        unsigned long long offset = get_file_size_u64(g_part_path);
        if (offset >= EXPECTED_SIZE) {
            if (verify_gguf_file(g_part_path, 1)) {
                success = 1;
                break;
            }
            // .part 大小已满但 SHA-256 损坏，重置重下
            DeleteFileW(g_part_path);
            offset = 0;
        }

        wchar_t st_msg[256];
        swprintf(st_msg, 256, L"正在连接 %ls（第 %d/%d 次）...", src->name, attempt + 1, MAX_RETRIES);
        wchar_t dt_msg[256];
        swprintf(dt_msg, 256, L"当前进度：%.1f MB / %.1f MB", offset / 1048576.0, EXPECTED_SIZE / 1048576.0);
        post_ui(st_msg, dt_msg, (int)((offset * 1000ULL) / EXPECTED_SIZE));

        DWORD access_type = src->prefer_direct
            ? WINHTTP_ACCESS_TYPE_NO_PROXY
            : WINHTTP_ACCESS_TYPE_AUTOMATIC_PROXY;

        HINTERNET hSession = WinHttpOpen(
            L"LiubendouSetup/0.6.0",
            access_type,
            WINHTTP_NO_PROXY_NAME,
            WINHTTP_NO_PROXY_BYPASS,
            0);
        if (!hSession) {
            hSession = WinHttpOpen(
                L"LiubendouSetup/0.6.0",
                WINHTTP_ACCESS_TYPE_DEFAULT_PROXY,
                WINHTTP_NO_PROXY_NAME,
                WINHTTP_NO_PROXY_BYPASS,
                0);
        }
        if (!hSession) {
            Sleep(1200);
            continue;
        }

        WinHttpSetTimeouts(hSession, 12000, 12000, 15000, 18000);
        DWORD protos = WINHTTP_FLAG_SECURE_PROTOCOL_TLS1_2 | 0x00002000;
        WinHttpSetOption(hSession, WINHTTP_OPTION_SECURE_PROTOCOLS, &protos, sizeof(protos));

        HINTERNET hConnect = NULL;
        HINTERNET hRequest = NULL;
        DWORD status_code = 0;

        if (!open_following_redirects(hSession, src->host, src->path, offset, &hConnect, &hRequest, &status_code)) {
            WinHttpCloseHandle(hSession);
            Sleep(1500);
            continue;
        }

        if (status_code == 416 && verify_gguf_file(g_part_path, 1)) {
            WinHttpCloseHandle(hRequest);
            WinHttpCloseHandle(hConnect);
            WinHttpCloseHandle(hSession);
            success = 1;
            break;
        }
        // 若已有断点进度但该镜像忽略了 Range 头返回 200，绝不能用 CREATE_ALWAYS 清空已有进度，直接切换下一线路
        if ((offset > 0 && status_code != 206) || (offset == 0 && status_code != 200 && status_code != 206)) {
            WinHttpCloseHandle(hRequest);
            WinHttpCloseHandle(hConnect);
            WinHttpCloseHandle(hSession);
            Sleep(1500);
            continue;
        }

        unsigned long long total_size = EXPECTED_SIZE;
        wchar_t cl_buf[64] = {0};
        DWORD cl_size = sizeof(cl_buf);
        if (WinHttpQueryHeaders(hRequest, WINHTTP_QUERY_CONTENT_LENGTH,
                                WINHTTP_HEADER_NAME_BY_INDEX, cl_buf, &cl_size, WINHTTP_NO_HEADER_INDEX)) {
            unsigned long long content_len = _wcstoui64(cl_buf, NULL, 10);
            if (status_code == 206 && content_len > 0) {
                total_size = offset + content_len;
            } else if (status_code == 200 && content_len > 1000000000ULL) {
                total_size = content_len;
            }
        }

        HANDLE hFile = CreateFileW(
            g_part_path,
            GENERIC_WRITE,
            FILE_SHARE_READ,
            NULL,
            (status_code == 206 && offset > 0) ? OPEN_ALWAYS : CREATE_ALWAYS,
            FILE_ATTRIBUTE_NORMAL,
            NULL);

        if (hFile == INVALID_HANDLE_VALUE) {
            WinHttpCloseHandle(hRequest);
            WinHttpCloseHandle(hConnect);
            WinHttpCloseHandle(hSession);
            break;
        }

        if (status_code == 206 && offset > 0) {
            LARGE_INTEGER li;
            li.QuadPart = (LONGLONG)offset;
            SetFilePointerEx(hFile, li, NULL, FILE_BEGIN);
        } else {
            offset = 0;
        }

        unsigned long long downloaded = offset;
        ULONGLONG last_tick = GetTickCount64();
        unsigned long long last_bytes = downloaded;
        int io_ok = 1;

        while (!g_cancelled) {
            DWORD bytes_read = 0;
            if (!WinHttpReadData(hRequest, buf, 262144, &bytes_read)) {
                io_ok = 0;
                break;
            }
            if (bytes_read == 0) {
                break;
            }
            DWORD written = 0;
            if (!WriteFile(hFile, buf, bytes_read, &written, NULL) || written != bytes_read) {
                io_ok = 0;
                break;
            }
            downloaded += written;

            ULONGLONG now = GetTickCount64();
            if (now - last_tick >= 250 || downloaded >= total_size) {
                double dt = (double)(now - last_tick) / 1000.0;
                double speed_mb = dt > 0.05 ? ((downloaded - last_bytes) / 1048576.0) / dt : 0.0;
                double pct = total_size > 0 ? (downloaded * 100.0 / total_size) : 0.0;
                if (pct > 100.0) pct = 100.0;
                swprintf(st_msg, 256, L"正在配置六本豆本地核心组件（%.1f%%）", pct);
                swprintf(dt_msg, 256, L"%.1f MB / %.1f MB  ·  %.2f MB/s  ·  %ls",
                         downloaded / 1048576.0, total_size / 1048576.0, speed_mb, src->name);
                post_ui(st_msg, dt_msg, (int)(pct * 10.0));
                last_tick = now;
                last_bytes = downloaded;
            }
        }

        FlushFileBuffers(hFile);
        CloseHandle(hFile);
        WinHttpCloseHandle(hRequest);
        WinHttpCloseHandle(hConnect);
        WinHttpCloseHandle(hSession);

        if (io_ok && !g_cancelled && verify_gguf_file(g_part_path, 1)) {
            success = 1;
            break;
        }
        if (!g_cancelled) {
            post_ui(L"正在自动切换线路并从断点续传...", dt_msg, -1);
            Sleep(1200);
        }
    }

    if (buf) HeapFree(GetProcessHeap(), 0, buf);

    if (success && MoveFileExW(g_part_path, g_target_path, MOVEFILE_REPLACE_EXISTING)) {
        post_ui(L"核心组件配置完成", L"完整性校验通过", 1000);
        g_exit_code = 0;
    } else if (g_cancelled) {
        g_exit_code = 2;
    } else {
        g_exit_code = 1;
    }

    PostMessageW(g_hwnd, WM_APP_DONE, (WPARAM)g_exit_code, 0);
    return (DWORD)g_exit_code;
}

static LRESULT CALLBACK WndProc(HWND hwnd, UINT msg, WPARAM wParam, LPARAM lParam) {
    switch (msg) {
    case WM_CREATE: {
        g_font_bold = CreateFontW(-15, 0, 0, 0, FW_BOLD, FALSE, FALSE, FALSE,
                                  DEFAULT_CHARSET, OUT_DEFAULT_PRECIS, CLIP_DEFAULT_PRECIS,
                                  CLEARTYPE_QUALITY, DEFAULT_PITCH | FF_SWISS, L"Microsoft YaHei UI");
        g_font_norm = CreateFontW(-13, 0, 0, 0, FW_NORMAL, FALSE, FALSE, FALSE,
                                  DEFAULT_CHARSET, OUT_DEFAULT_PRECIS, CLIP_DEFAULT_PRECIS,
                                  CLEARTYPE_QUALITY, DEFAULT_PITCH | FF_SWISS, L"Microsoft YaHei UI");

        g_lbl_status = CreateWindowW(L"STATIC", L"正在准备配置六本豆本地核心组件...",
                                     WS_CHILD | WS_VISIBLE, 22, 20, 496, 24, hwnd, NULL, NULL, NULL);
        SendMessageW(g_lbl_status, WM_SETFONT, (WPARAM)g_font_bold, TRUE);

        g_progress = CreateWindowExW(0, PROGRESS_CLASSW, NULL,
                                     WS_CHILD | WS_VISIBLE | PBS_SMOOTH,
                                     22, 56, 496, 20, hwnd, (HMENU)ID_PROGRESS, NULL, NULL);
        SendMessageW(g_progress, PBM_SETRANGE, 0, MAKELPARAM(0, 1000));
        SendMessageW(g_progress, PBM_SETPOS, 0, 0);

        g_lbl_detail = CreateWindowW(L"STATIC", L"支持断点续传与 SHA-256 校验，请保持网络连接畅通",
                                     WS_CHILD | WS_VISIBLE, 22, 86, 496, 22, hwnd, NULL, NULL, NULL);
        SendMessageW(g_lbl_detail, WM_SETFONT, (WPARAM)g_font_norm, TRUE);

        g_btn_cancel = CreateWindowW(L"BUTTON", L"暂停取消（保留进度）",
                                     WS_CHILD | WS_VISIBLE, 336, 122, 182, 32, hwnd, (HMENU)ID_CANCEL, NULL, NULL);
        SendMessageW(g_btn_cancel, WM_SETFONT, (WPARAM)g_font_norm, TRUE);
        return 0;
    }

    case WM_APP_PROGRESS:
        EnterCriticalSection(&g_cs);
        SetWindowTextW(g_lbl_status, g_ui_status);
        SetWindowTextW(g_lbl_detail, g_ui_detail);
        SendMessageW(g_progress, PBM_SETPOS, (WPARAM)g_ui_permille, 0);
        LeaveCriticalSection(&g_cs);
        return 0;

    case WM_APP_DONE:
        DestroyWindow(hwnd);
        return 0;

    case WM_COMMAND:
        if (LOWORD(wParam) == ID_CANCEL) {
            InterlockedExchange(&g_cancelled, 1);
            EnableWindow(g_btn_cancel, FALSE);
            SetWindowTextW(g_lbl_status, L"正在安全保存进度并退出...");
        }
        return 0;

    case WM_CLOSE:
        InterlockedExchange(&g_cancelled, 1);
        g_hwnd = NULL;
        DestroyWindow(hwnd);
        return 0;

    case WM_DESTROY:
        g_hwnd = NULL;
        if (g_font_bold) { DeleteObject(g_font_bold); g_font_bold = NULL; }
        if (g_font_norm) { DeleteObject(g_font_norm); g_font_norm = NULL; }
        PostQuitMessage(0);
        return 0;
    }
    return DefWindowProcW(hwnd, msg, wParam, lParam);
}

int WINAPI wWinMain(HINSTANCE hInst, HINSTANCE hPrev, PWSTR lpCmd, int nShow) {
    (void)hPrev; (void)lpCmd;
    int argc = 0;
    LPWSTR *argv = CommandLineToArgvW(GetCommandLineW(), &argc);
    if (!argv || argc < 2) {
        if (argv) LocalFree(argv);
        return 1;
    }
    int quiet_if_valid = 0;
    int check_only = 0;
    const wchar_t *target_arg = NULL;
    for (int i = 1; i < argc; i++) {
        if (wcscmp(argv[i], L"--quiet-if-valid") == 0) {
            quiet_if_valid = 1;
        } else if (wcscmp(argv[i], L"--check-only") == 0) {
            check_only = 1;
        } else if (!target_arg) {
            target_arg = argv[i];
        }
    }
    if (!target_arg || wcslen(target_arg) >= 1015) {
        LocalFree(argv);
        return 1;
    }
    wcsncpy(g_target_path, target_arg, 1023);
    g_target_path[1023] = L'\0';
    if (swprintf(g_part_path, 1040, L"%ls.part", g_target_path) <= 0) {
        LocalFree(argv);
        return 1;
    }
    LocalFree(argv);

    if (check_only) {
        return verify_gguf_file(g_target_path, 0) ? 0 : 1;
    }
    if (quiet_if_valid && verify_gguf_file(g_target_path, 0)) {
        return 0;
    }

    InitializeCriticalSection(&g_cs);
    INITCOMMONCONTROLSEX icc = { sizeof(icc), ICC_PROGRESS_CLASS };
    InitCommonControlsEx(&icc);

    HICON hAppIcon = LoadIconW(hInst, MAKEINTRESOURCEW(1));
    WNDCLASSW wc = {0};
    wc.lpfnWndProc = WndProc;
    wc.hInstance = hInst;
    wc.hIcon = hAppIcon;
    wc.hbrBackground = (HBRUSH)(COLOR_BTNFACE + 1);
    wc.hCursor = LoadCursorW(NULL, IDC_ARROW);
    wc.lpszClassName = L"LiubendouModelDownloaderWnd";
    RegisterClassW(&wc);

    int w = 556, h = 205;
    int sx = (GetSystemMetrics(SM_CXSCREEN) - w) / 2;
    int sy = (GetSystemMetrics(SM_CYSCREEN) - h) / 2;
    g_hwnd = CreateWindowExW(
        WS_EX_TOPMOST,
        wc.lpszClassName,
        L"六本豆 · 正在配置本地组件",
        WS_OVERLAPPED | WS_CAPTION | WS_SYSMENU,
        sx, sy, w, h, NULL, NULL, hInst, NULL);

    if (hAppIcon) {
        SendMessageW(g_hwnd, WM_SETICON, ICON_BIG, (LPARAM)hAppIcon);
        SendMessageW(g_hwnd, WM_SETICON, ICON_SMALL, (LPARAM)hAppIcon);
    }

    ShowWindow(g_hwnd, nShow ? nShow : SW_SHOW);
    UpdateWindow(g_hwnd);

    HANDLE hThread = CreateThread(NULL, 0, download_thread, NULL, 0, NULL);

    MSG msg;
    while (GetMessageW(&msg, NULL, 0, 0)) {
        TranslateMessage(&msg);
        DispatchMessageW(&msg);
    }

    DWORD wait_res = WAIT_OBJECT_0;
    if (hThread) {
        wait_res = WaitForSingleObject(hThread, 20000);
        CloseHandle(hThread);
    }
    if (wait_res == WAIT_OBJECT_0) {
        DeleteCriticalSection(&g_cs);
    }
    return g_exit_code;
}
