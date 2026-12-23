//! Safe local Sculta asset detection and GLB byte-stream hot-reload commands.
//! Zero extra crate dependencies: uses only Rust std + existing `tauri` and `serde`.

use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Component, Path, PathBuf};
use std::process::Command;
use std::time::UNIX_EPOCH;
use tauri::Manager;

/// Subdirectory under `$APPDATA` storing hot-reloadable Sculta `.glb` props.
pub const SCULTA_PROPS_DIR_NAME: &str = "sculta_props";

/// Hard upper bound for a single hot-reloaded GLB file (15 MiB).
pub const MAX_SCULTA_PROP_BYTES: u64 = 15 * 1024 * 1024;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct ScultaCliInfo {
    pub available: bool,
    pub sculta_path: Option<String>,
    pub mcp_path: Option<String>,
    pub version: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct ScultaPropEntry {
    pub file_name: String,
    pub size_bytes: u64,
    pub modified_unix_ms: u64,
}

fn candidate_search_dirs() -> Vec<PathBuf> {
    let mut dirs = Vec::new();
    if let Some(path_var) = std::env::var_os("PATH") {
        dirs.extend(std::env::split_paths(&path_var));
    }
    let home_dir = std::env::var_os("HOME")
        .or_else(|| std::env::var_os("USERPROFILE"))
        .map(PathBuf::from);
    if let Some(home) = home_dir {
        let local_bin = home.join(".local").join("bin");
        if !dirs.contains(&local_bin) {
            dirs.push(local_bin);
        }
        let cargo_bin = home.join(".cargo").join("bin");
        if !dirs.contains(&cargo_bin) {
            dirs.push(cargo_bin);
        }
    }
    dirs
}

fn is_executable_file(path: &Path) -> bool {
    let Ok(meta) = fs::metadata(path) else {
        return false;
    };
    if !meta.is_file() {
        return false;
    }
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        (meta.permissions().mode() & 0o111) != 0
    }
    #[cfg(not(unix))]
    {
        true
    }
}

fn find_executable(bin_name: &str) -> Option<PathBuf> {
    let names: Vec<String> = if cfg!(windows) {
        vec![format!("{bin_name}.exe"), bin_name.to_string()]
    } else {
        vec![bin_name.to_string()]
    };

    for dir in candidate_search_dirs() {
        for name in &names {
            let candidate = dir.join(name);
            if is_executable_file(&candidate) {
                return Some(candidate);
            }
        }
    }
    None
}

fn probe_sculta_version(sculta_path: &Path) -> Option<String> {
    let mut cmd = Command::new(sculta_path);
    cmd.arg("--version");
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    let output = cmd.output().ok()?;
    if !output.status.success() {
        return None;
    }
    let stdout = String::from_utf8_lossy(&output.stdout);
    let line = stdout.lines().next().map(str::trim).unwrap_or("");
    if line.is_empty() {
        None
    } else {
        Some(line.chars().take(128).collect())
    }
}

/// Strictly validates a prop file name before joining with `$APPDATA/sculta_props/`.
pub fn validate_glb_file_name(file_name: &str) -> Result<(), String> {
    if file_name.is_empty() || file_name.trim() != file_name {
        return Err("Invalid GLB file name.".to_string());
    }
    if file_name.contains('\0')
        || file_name.contains('/')
        || file_name.contains('\\')
        || file_name.contains("..")
    {
        return Err("Path traversal or illegal characters are not allowed.".to_string());
    }
    let path = Path::new(file_name);
    let mut components = path.components();
    match (components.next(), components.next()) {
        (Some(Component::Normal(_)), None) => {}
        _ => return Err("File name must be a single normal path component.".to_string()),
    }
    let lower = file_name.to_ascii_lowercase();
    if !lower.ends_with(".glb") || lower.len() <= 4 {
        return Err("Only .glb files are allowed.".to_string());
    }
    Ok(())
}

fn sculta_props_dir(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    let base = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("Failed to resolve app_data_dir: {e}"))?;
    Ok(base.join(SCULTA_PROPS_DIR_NAME))
}

fn modified_unix_ms(meta: &fs::Metadata) -> u64 {
    meta.modified()
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

/// Detects whether `sculta` and `sculta-mcp` executables are installed in PATH or user bin dirs.
#[tauri::command]
pub fn detect_sculta_cli() -> ScultaCliInfo {
    let sculta = find_executable("sculta");
    let mcp = find_executable("sculta-mcp");
    let version = sculta.as_deref().and_then(probe_sculta_version);
    ScultaCliInfo {
        available: sculta.is_some(),
        sculta_path: sculta.map(|p| p.to_string_lossy().into_owned()),
        mcp_path: mcp.map(|p| p.to_string_lossy().into_owned()),
        version,
    }
}

/// Lists `.glb` prop assets inside `$APPDATA/sculta_props/`.
/// Returns an empty list if the directory does not exist yet.
#[tauri::command]
pub fn list_sculta_props(app: tauri::AppHandle) -> Result<Vec<ScultaPropEntry>, String> {
    let dir = sculta_props_dir(&app)?;
    if !dir.exists() {
        return Ok(Vec::new());
    }
    let canonical_dir = fs::canonicalize(&dir)
        .map_err(|e| format!("Failed to canonicalize sculta_props directory: {e}"))?;
    let read_dir = fs::read_dir(&canonical_dir)
        .map_err(|e| format!("Failed to read sculta_props directory: {e}"))?;

    let mut entries = Vec::new();
    for item in read_dir {
        let Ok(entry) = item else {
            continue;
        };
        let Ok(file_name) = entry.file_name().into_string() else {
            continue;
        };
        if validate_glb_file_name(&file_name).is_err() {
            continue;
        }
        let Ok(canonical_path) = fs::canonicalize(entry.path()) else {
            continue;
        };
        if !canonical_path.starts_with(&canonical_dir) {
            continue;
        }
        let Ok(meta) = fs::metadata(&canonical_path) else {
            continue;
        };
        if !meta.is_file() {
            continue;
        }
        entries.push(ScultaPropEntry {
            file_name,
            size_bytes: meta.len(),
            modified_unix_ms: modified_unix_ms(&meta),
        });
    }

    entries.sort_by(|a, b| {
        b.modified_unix_ms
            .cmp(&a.modified_unix_ms)
            .then_with(|| a.file_name.cmp(&b.file_name))
    });
    Ok(entries)
}

/// Reads raw bytes of a validated `.glb` prop from `$APPDATA/sculta_props/` for `GLTFLoader.parse()`.
#[tauri::command]
pub fn read_sculta_prop_bytes(
    app: tauri::AppHandle,
    file_name: String,
) -> Result<Vec<u8>, String> {
    validate_glb_file_name(&file_name)?;

    let dir = sculta_props_dir(&app)?;
    if !dir.exists() {
        return Err("sculta_props directory does not exist.".to_string());
    }
    let canonical_dir = fs::canonicalize(&dir)
        .map_err(|e| format!("Failed to canonicalize sculta_props directory: {e}"))?;
    let candidate = canonical_dir.join(&file_name);
    let canonical_candidate = fs::canonicalize(&candidate)
        .map_err(|e| format!("Prop file not accessible: {e}"))?;

    if !canonical_candidate.starts_with(&canonical_dir) {
        return Err("Resolved prop path escapes sculta_props directory.".to_string());
    }

    let meta = fs::metadata(&canonical_candidate)
        .map_err(|e| format!("Failed to inspect prop file metadata: {e}"))?;
    if !meta.is_file() {
        return Err("Requested prop path is not a regular file.".to_string());
    }
    if meta.len() > MAX_SCULTA_PROP_BYTES {
        return Err(format!(
            "GLB file exceeds maximum allowed size of {} bytes.",
            MAX_SCULTA_PROP_BYTES
        ));
    }

    let bytes = fs::read(&canonical_candidate)
        .map_err(|e| format!("Failed to read GLB prop bytes: {e}"))?;
    if (bytes.len() as u64) > MAX_SCULTA_PROP_BYTES {
        return Err(format!(
            "GLB file exceeds maximum allowed size of {} bytes.",
            MAX_SCULTA_PROP_BYTES
        ));
    }
    Ok(bytes)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn validates_safe_glb_names() {
        assert!(validate_glb_file_name("crown.glb").is_ok());
        assert!(validate_glb_file_name("Headphones_v2.GLB").is_ok());
        assert!(validate_glb_file_name("drone-01.Glb").is_ok());
    }

    #[test]
    fn rejects_unsafe_or_non_glb_names() {
        for bad in [
            "",
            ".glb",
            " crown.glb",
            "crown.glb ",
            "../crown.glb",
            "a/../b.glb",
            "sub/crown.glb",
            "sub\\crown.glb",
            "crown\0.glb",
            "crown.gltf",
            "crown.glb.exe",
            "model.obj",
        ] {
            assert!(
                validate_glb_file_name(bad).is_err(),
                "expected rejection for {bad:?}"
            );
        }
    }
}
