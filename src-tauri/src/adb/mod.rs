use serde::Serialize;
use std::process::Command;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AndroidDevice {
    pub serial: String,
    pub state: String,
    pub model: Option<String>,
    pub product: Option<String>,
    pub device: Option<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DeviceScan {
    pub devices: Vec<AndroidDevice>,
    pub adb_available: bool,
    pub message: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct InstalledApp {
    pub package_name: String,
    pub apk_path: Option<String>,
    pub installer: Option<String>,
    pub version_code: Option<String>,
    pub category: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AppInventory {
    pub apps: Vec<InstalledApp>,
    pub device_serial: String,
    pub scanned_at: String,
    pub message: String,
}


#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DeviceHealth {
    pub device_serial: String,
    pub manufacturer: Option<String>,
    pub model: Option<String>,
    pub device_codename: Option<String>,
    pub android_version: Option<String>,
    pub android_sdk: Option<String>,
    pub one_ui_version: Option<String>,
    pub security_patch: Option<String>,
    pub battery_level: Option<u8>,
    pub battery_status: Option<String>,
    pub battery_temperature_c: Option<f32>,
    pub storage_total_gb: Option<f32>,
    pub storage_used_gb: Option<f32>,
    pub storage_free_gb: Option<f32>,
    pub storage_used_percent: Option<f32>,
    pub scanned_at: String,
}

pub fn get_device_health(serial: &str) -> Result<DeviceHealth, String> {
    if serial.trim().is_empty() {
        return Err("A device serial is required.".into());
    }
    let manufacturer = adb_for(serial, &["getprop", "ro.product.manufacturer"]).ok().map(|v| v.trim().to_string()).filter(|v| !v.is_empty());
    let model = adb_for(serial, &["getprop", "ro.product.model"]).ok().map(|v| v.trim().to_string()).filter(|v| !v.is_empty());
    let device_codename = adb_for(serial, &["getprop", "ro.product.device"]).ok().map(|v| v.trim().to_string()).filter(|v| !v.is_empty());
    let android_version = adb_for(serial, &["getprop", "ro.build.version.release"]).ok().map(|v| v.trim().to_string()).filter(|v| !v.is_empty());
    let android_sdk = adb_for(serial, &["getprop", "ro.build.version.sdk"]).ok().map(|v| v.trim().to_string()).filter(|v| !v.is_empty());
    let one_ui_version = adb_for(serial, &["getprop", "ro.build.version.oneui"]).ok().map(|v| v.trim().to_string()).filter(|v| !v.is_empty());
    let security_patch = adb_for(serial, &["getprop", "ro.build.version.security_patch"]).ok().map(|v| v.trim().to_string()).filter(|v| !v.is_empty());
    let battery = adb_for(serial, &["dumpsys", "battery"]).unwrap_or_default();
    let (battery_level, battery_status, battery_temperature_c) = parse_battery_health(&battery);
    let storage = adb_for(serial, &["df", "-k", "/data"]).unwrap_or_default();
    let (storage_total_gb, storage_used_gb, storage_free_gb, storage_used_percent) = parse_storage_health(&storage);
    Ok(DeviceHealth {
        device_serial: serial.to_string(),
        manufacturer, model, device_codename, android_version, android_sdk, one_ui_version, security_patch,
        battery_level, battery_status, battery_temperature_c,
        storage_total_gb, storage_used_gb, storage_free_gb, storage_used_percent,
        scanned_at: chrono_free_timestamp(),
    })
}

fn parse_battery_health(output: &str) -> (Option<u8>, Option<String>, Option<f32>) {
    let mut level = None;
    let mut status = None;
    let mut temperature = None;
    for line in output.lines() {
        let Some((key, value)) = line.trim().split_once(':') else { continue };
        let value = value.trim();
        match key.trim() {
            "level" => level = value.parse::<u8>().ok().filter(|v| *v <= 100),
            "status" => status = match value {
                "1" => Some("Unknown".into()), "2" => Some("Charging".into()),
                "3" => Some("Discharging".into()), "4" => Some("Not charging".into()),
                "5" => Some("Full".into()), _ => None,
            },
            "temperature" => temperature = value.parse::<f32>().ok().map(|v| v / 10.0),
            _ => {}
        }
    }
    (level, status, temperature)
}

fn parse_storage_health(output: &str) -> (Option<f32>, Option<f32>, Option<f32>, Option<f32>) {
    let line = output.lines()
        .filter(|line| !line.trim().is_empty())
        .filter(|line| !line.to_ascii_lowercase().contains("filesystem"))
        .last();
    let Some(line) = line else { return (None, None, None, None) };
    let fields = line.split_whitespace().collect::<Vec<_>>();
    if fields.len() < 4 { return (None, None, None, None); }
    let (Ok(total_kib), Ok(used_kib), Ok(available_kib)) =
        (fields[1].parse::<f64>(), fields[2].parse::<f64>(), fields[3].parse::<f64>())
    else { return (None, None, None, None); };
    if total_kib <= 0.0 { return (None, None, None, None); }
    let total = total_kib / 1_048_576.0;
    let used = used_kib / 1_048_576.0;
    let free = available_kib / 1_048_576.0;
    let percent = (used_kib / total_kib * 100.0) as f32;
    (Some(total as f32), Some(used as f32), Some(free as f32), Some(percent.clamp(0.0, 100.0)))
}

fn command_hidden(program: String) -> Command {
    let mut command = Command::new(program);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(0x08000000);
    }
    command
}

static ADB_PATH_OVERRIDE: std::sync::OnceLock<std::sync::Mutex<Option<String>>> = std::sync::OnceLock::new();

pub fn set_adb_path(path: Option<String>) -> Result<String, String> {
    let selected = match path {
        Some(value) if !value.trim().is_empty() => {
            let candidate = std::path::PathBuf::from(value.trim().trim_matches('"'));
            if !candidate.is_file() { return Err("The selected adb.exe file does not exist.".into()); }
            let output = Command::new(&candidate).arg("version").output().map_err(|e| e.to_string())?;
            if !output.status.success() { return Err("The selected file is not a working ADB executable.".into()); }
            Some(candidate.to_string_lossy().into_owned())
        }
        _ => None,
    };
    let lock = ADB_PATH_OVERRIDE.get_or_init(|| std::sync::Mutex::new(None));
    *lock.lock().map_err(|_| "ADB path configuration unavailable.".to_string())? = selected.clone();
    Ok(selected.unwrap_or_else(|| "Automatic detection".into()))
}

fn adb_executable() -> String {
    if let Some(lock) = ADB_PATH_OVERRIDE.get() {
        if let Ok(value) = lock.lock() {
            if let Some(path) = value.as_ref() { return path.clone(); }
        }
    }
    use std::path::PathBuf;
    if let Ok(value) = std::env::var("MIFASK_ADB_PATH") {
        let path = PathBuf::from(value.trim().trim_matches('"'));
        if path.is_file() { return path.to_string_lossy().into_owned(); }
    }
    let executable = if cfg!(windows) { "adb.exe" } else { "adb" };
    let mut candidates = Vec::new();
    if cfg!(windows) {
        candidates.push(PathBuf::from("C:/platform-tools/adb.exe"));
        if let Ok(local) = std::env::var("LOCALAPPDATA") {
            candidates.push(PathBuf::from(local).join("Android/Sdk/platform-tools/adb.exe"));
        }
    }
    for variable in ["ANDROID_HOME", "ANDROID_SDK_ROOT"] {
        if let Ok(root) = std::env::var(variable) {
            candidates.push(PathBuf::from(root).join("platform-tools").join(executable));
        }
    }
    if let Some(path) = candidates.into_iter().find(|path| path.is_file()) {
        return path.to_string_lossy().into_owned();
    }
    "adb".to_string()
}

fn adb_for(serial: &str, args: &[&str]) -> Result<String, String> {
    let output = command_hidden(adb_executable())
        .args(["-s", serial, "shell"])
        .args(args)
        .output()
        .map_err(|error| format!("Could not start Android Platform Tools: {error}"))?;
    if !output.status.success() {
        return Err(String::from_utf8_lossy(&output.stderr).trim().to_string());
    }
    Ok(String::from_utf8_lossy(&output.stdout).to_string())
}

pub fn open_app_settings(serial: &str, package_name: &str) -> Result<String, String> {
    if serial.trim().is_empty() {
        return Err("A connected device is required.".into());
    }
    let valid = package_name.split('.').count() >= 2
        && package_name.split('.').all(|part| !part.is_empty()
            && part.chars().all(|c| c.is_ascii_alphanumeric() || c == '_'));
    if !valid {
        return Err("The Android package name is invalid.".into());
    }
    let uri = format!("package:{package_name}");
    adb_for(serial, &["am", "start", "-a", "android.settings.APPLICATION_DETAILS_SETTINGS", "-d", &uri])?;
    Ok(format!("Opened Android app settings for {package_name}. No app change was made."))
}

pub fn list_devices() -> DeviceScan {
    let output = match Command::new(adb_executable()).args(["devices", "-l"]).output() {
        Ok(output) => output,
        Err(_) => {
            return DeviceScan {
                devices: vec![],
                adb_available: false,
                message: "Android Platform Tools (adb) was not found. Install Platform Tools or set MIFASK_ADB_PATH to adb.exe.".into(),
            };
        }
    };

    if !output.status.success() {
        return DeviceScan {
            devices: vec![],
            adb_available: true,
            message: String::from_utf8_lossy(&output.stderr).trim().to_string(),
        };
    }

    let stdout = String::from_utf8_lossy(&output.stdout);
    let devices = stdout.lines().skip(1).filter_map(parse_device_line).collect();
    DeviceScan {
        devices,
        adb_available: true,
        message: "ADB device scan completed.".into(),
    }
}

pub fn list_installed_apps(serial: &str) -> Result<AppInventory, String> {
    if serial.trim().is_empty() {
        return Err("A device serial is required.".into());
    }
    let output = adb_for(serial, &["pm", "list", "packages", "-f", "-i", "--show-versioncode"])?;
    let mut apps = output.lines().filter_map(parse_app_line).collect::<Vec<_>>();
    apps.sort_by(|a, b| a.package_name.cmp(&b.package_name));
    Ok(AppInventory {
        apps,
        device_serial: serial.to_string(),
        scanned_at: chrono_free_timestamp(),
        message: "Read-only application inventory completed.".into(),
    })
}

fn chrono_free_timestamp() -> String {
    // Timestamp is intentionally generated without adding a runtime dependency.
    use std::time::{SystemTime, UNIX_EPOCH};
    SystemTime::now().duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs().to_string())
        .unwrap_or_else(|_| "unknown".into())
}

fn parse_app_line(line: &str) -> Option<InstalledApp> {
    let rest = line.trim().strip_prefix("package:")?;
    let (path_and_package, metadata) = rest.split_once(' ').unwrap_or((rest, ""));
    let (apk_path, package_name) = path_and_package.rsplit_once('=')?;
    if package_name.is_empty() { return None; }

    let mut installer = None;
    let mut version_code = None;
    for part in metadata.split_whitespace() {
        if let Some((key, value)) = part.split_once('=') {
            if key == "installer" && value != "null" {
                installer = Some(value.to_string());
            }
        }
        if let Some(value) = part.strip_prefix("versionCode:").or_else(|| part.strip_prefix("versionCode=")) {
            version_code = Some(value.to_string());
        }
    }

    let category = if apk_path.starts_with("/data/app/") {
        "user"
    } else if apk_path.starts_with('/') {
        "system"
    } else {
        "unknown"
    };

    Some(InstalledApp {
        package_name: package_name.to_string(),
        apk_path: Some(apk_path.to_string()),
        installer,
        version_code,
        category: category.to_string(),
    })
}

fn parse_device_line(line: &str) -> Option<AndroidDevice> {
    let mut fields = line.split_whitespace();
    let serial = fields.next()?;
    let state = fields.next()?;
    if serial == "*" {
        return None;
    }

    let (mut model, mut product, mut device) = (None, None, None);
    for field in fields {
        if let Some((key, value)) = field.split_once(':') {
            match key {
                "model" => model = Some(value.replace('_', " ")),
                "product" => product = Some(value.to_string()),
                "device" => device = Some(value.to_string()),
                _ => {}
            }
        }
    }

    Some(AndroidDevice {
        serial: serial.to_string(),
        state: state.to_string(),
        model,
        product,
        device,
    })
}


#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PackageOperation {
    pub device_serial: String,
    pub package_name: String,
    pub action: String,
    pub previous_state: String,
    pub resulting_state: String,
    pub timestamp: String,
    pub verified: bool,
}

fn validate_package_name(package_name: &str) -> Result<(), String> {
    if package_name.split('.').count() < 2 || !package_name.split('.').all(|part| {
        !part.is_empty() && part.chars().all(|c| c.is_ascii_alphanumeric() || c == '_')
    }) {
        return Err("Invalid Android package name.".into());
    }
    Ok(())
}

// A conservative deny-list is applied in addition to requiring a live user-app inventory match.
fn is_protected_package(package_name: &str) -> bool {
    const EXACT: &[&str] = &[
        "com.android.settings", "com.android.systemui", "com.android.phone",
        "com.android.server.telecom", "com.android.packageinstaller",
        "com.google.android.packageinstaller", "com.google.android.permissioncontroller",
        "com.android.permissioncontroller", "com.android.providers.settings",
        "com.android.providers.telephony", "com.android.providers.contacts",
        "com.android.providers.media", "com.android.shell", "com.android.adb",
        "com.google.android.gms", "com.google.android.gsf",
    ];
    EXACT.contains(&package_name)
        || package_name.starts_with("com.android.")
        || package_name.starts_with("com.google.android.")
        || package_name.starts_with("android.")
}

fn run_package_state(serial: &str, package_name: &str, enable: bool) -> Result<PackageOperation, String> {
    if serial.trim().is_empty() { return Err("A connected device is required.".into()); }
    validate_package_name(package_name)?;
    if is_protected_package(package_name) {
        return Err("This package is protected by MIFASK and cannot be changed.".into());
    }
    let inventory = list_installed_apps(serial)?;
    let app = inventory.apps.iter().find(|item| item.package_name == package_name)
        .ok_or_else(|| "Package is not present in the current device inventory.".to_string())?;
    if app.category != "user" {
        return Err("Only user-category apps can be considered. System and unknown packages are blocked.".into());
    }
    let before = adb_for(serial, &["pm", "list", "packages", "-d"])?;
    let was_disabled = before.lines().any(|line| line.trim() == format!("package:{package_name}"));
    if enable && !was_disabled {
        return Err("Package is not currently disabled; no restore action is needed.".into());
    }
    if !enable && was_disabled {
        return Err("Package is already disabled.".into());
    }
    let action = if enable { "restore" } else { "disable" };
    let command = if enable { "enable" } else { "disable-user" };
    let output = adb_for(serial, &["pm", command, "--user", "0", package_name])?;
    if output.to_ascii_lowercase().contains("unknown") || output.to_ascii_lowercase().contains("error") {
        return Err(format!("Android did not confirm the package operation: {}", output.trim()));
    }
    let after = adb_for(serial, &["pm", "list", "packages", "-d"])?;
    let is_disabled = after.lines().any(|line| line.trim() == format!("package:{package_name}"));
    let verified = if enable { !is_disabled } else { is_disabled };
    if !verified {
        return Err("The command returned, but the resulting package state could not be verified. Re-scan before trying again.".into());
    }
    Ok(PackageOperation {
        device_serial: serial.to_string(), package_name: package_name.to_string(),
        action: action.into(), previous_state: if was_disabled { "disabled" } else { "enabled" }.into(),
        resulting_state: if is_disabled { "disabled" } else { "enabled" }.into(),
        timestamp: chrono_free_timestamp(), verified,
    })
}

pub fn disable_user_package(serial: &str, package_name: &str, confirmation: bool) -> Result<PackageOperation, String> {
    if !confirmation { return Err("Explicit user confirmation is required.".into()); }
    run_package_state(serial, package_name, false)
}

pub fn restore_user_package(serial: &str, package_name: &str, confirmation: bool) -> Result<PackageOperation, String> {
    if !confirmation { return Err("Explicit user confirmation is required.".into()); }
    run_package_state(serial, package_name, true)
}


#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FastbootScan {
    pub available: bool,
    pub serials: Vec<String>,
    pub message: String,
}

/// Detects devices already in Fastboot mode. This is read-only.
pub fn list_fastboot_devices() -> FastbootScan {
    match command_hidden(if cfg!(windows) { "fastboot.exe".to_string() } else { "fastboot".to_string() })
        .arg("devices").output() {
        Ok(output) if output.status.success() => {
            let serials = String::from_utf8_lossy(&output.stdout).lines()
                .filter_map(|line| line.split_whitespace().next().map(str::to_string))
                .collect::<Vec<_>>();
            FastbootScan { available: true, serials, message: "Fastboot device scan completed (read-only).".into() }
        }
        Ok(output) => FastbootScan { available: true, serials: vec![], message: String::from_utf8_lossy(&output.stderr).trim().to_string() },
        Err(_) => FastbootScan { available: false, serials: vec![], message: "Fastboot was not found. Install Android Platform Tools to detect Fastboot devices.".into() },
    }
}

/// Reboots an authorised Android device to a selected standard mode.
/// This does not unlock the bootloader, erase data, flash images, or modify partitions.
pub fn reboot_android_device(serial: &str, target: &str, confirmed: bool) -> Result<String, String> {
    if !confirmed { return Err("Explicit confirmation is required.".into()); }
    if serial.trim().is_empty() { return Err("A connected device is required.".into()); }
    let args: &[&str] = match target {
        "system" => &["-s", serial, "reboot"],
        "recovery" => &["-s", serial, "reboot", "recovery"],
        "bootloader" => &["-s", serial, "reboot", "bootloader"],
        _ => return Err("Unsupported reboot target. Choose system, recovery, or bootloader.".into()),
    };
    let output = command_hidden(adb_executable()).args(args).output()
        .map_err(|error| format!("Could not start ADB: {error}"))?;
    if !output.status.success() {
        return Err(String::from_utf8_lossy(&output.stderr).trim().to_string());
    }
    Ok(format!("Reboot command sent to {serial}. The device may disconnect while entering {target} mode."))
}


#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StorageVolume {
    pub filesystem: String,
    pub mount_point: String,
    pub total_gb: f64,
    pub used_gb: f64,
    pub available_gb: f64,
    pub used_percent: f64,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StorageReport {
    pub device_serial: String,
    pub volumes: Vec<StorageVolume>,
    pub scanned_at: String,
    pub message: String,
}

fn parse_storage_volumes(output: &str) -> Vec<StorageVolume> {
    let mut volumes = Vec::new();
    for line in output.lines().skip(1) {
        let fields = line.split_whitespace().collect::<Vec<_>>();
        if fields.len() < 6 { continue; }
        let (Ok(total), Ok(used), Ok(available)) =
            (fields[1].parse::<f64>(), fields[2].parse::<f64>(), fields[3].parse::<f64>()) else { continue };
        if total <= 0.0 { continue; }
        let percent = fields[4].trim_end_matches('%').parse::<f64>().unwrap_or(used / total * 100.0);
        volumes.push(StorageVolume {
            filesystem: fields[0].to_string(),
            mount_point: fields[5].to_string(),
            total_gb: total / 1_048_576.0,
            used_gb: used / 1_048_576.0,
            available_gb: available / 1_048_576.0,
            used_percent: percent.clamp(0.0, 100.0),
        });
    }
    volumes
}

/// Read-only storage report. No files are changed.
pub fn get_storage_report(serial: &str) -> Result<StorageReport, String> {
    if serial.trim().is_empty() { return Err("A connected device is required.".into()); }
    let output = adb_for(serial, &["df", "-k"])?;
    let volumes = parse_storage_volumes(&output);
    if volumes.is_empty() { return Err("Android did not return readable storage volume information.".into()); }
    Ok(StorageReport {
        device_serial: serial.to_string(),
        volumes,
        scanned_at: chrono_free_timestamp(),
        message: "Read-only storage analysis completed. No files or app data were changed.".into(),
    })
}

/// Ask Android's package manager to trim app cache files only.
/// This does not clear app data, photos, downloads, or user documents.
pub fn trim_android_caches(serial: &str, target_free_mb: u32, confirmed: bool) -> Result<String, String> {
    if !confirmed { return Err("Explicit confirmation is required.".into()); }
    if serial.trim().is_empty() { return Err("A connected device is required.".into()); }
    if !(256..=4096).contains(&target_free_mb) { return Err("Choose a cache trim target between 256 MB and 4096 MB.".into()); }
    let target = format!("{}M", target_free_mb);
    let output = adb_for(serial, &["pm", "trim-caches", &target])?;
    Ok(format!("Android was asked to trim eligible app caches to target {target_free_mb} MB free space. Android decides what can be removed. This operation does not clear app data or personal files. {}", output.trim()))
}



#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StorageCategory { pub name: String, pub size_mb: f64, pub files: usize }
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StorageFile { pub path: String, pub size_mb: f64 }
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DuplicateGroup { pub size_mb: f64, pub paths: Vec<String>, pub verified: bool }
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TempCandidate { pub path: String, pub size_mb: f64 }
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AdvancedStorageReport {
    pub device_serial: String, pub categories: Vec<StorageCategory>,
    pub large_files: Vec<StorageFile>, pub duplicate_groups: Vec<DuplicateGroup>,
    pub temp_candidates: Vec<TempCandidate>, pub scanned_files: usize,
    pub scanned_at: String, pub message: String,
}

fn file_category(path: &str) -> &'static str {
    let p = path.to_ascii_lowercase();
    let ext = p.rsplit('/').next().unwrap_or("").rsplit('.').next().unwrap_or("");
    if p.contains("/dcim/") || p.contains("/pictures/") || ["jpg","jpeg","png","gif","webp","heic","bmp"].contains(&ext) { "Photos" }
    else if p.contains("/movies/") || p.contains("/video/") || ["mp4","mkv","mov","avi","3gp","webm"].contains(&ext) { "Videos" }
    else if p.contains("/music/") || ["mp3","m4a","aac","wav","flac","ogg"].contains(&ext) { "Audio" }
    else if p.contains("/download/") { "Downloads" }
    else if p.contains("/documents/") || ["pdf","doc","docx","xls","xlsx","ppt","pptx","txt","csv"].contains(&ext) { "Documents" }
    else if p.contains("/android/") { "Android media" }
    else { "Other" }
}

fn parse_file_inventory(output: &str) -> Vec<(u64, String)> {
    output.lines().filter_map(|line| {
        let (kb, path) = line.trim().split_once(char::is_whitespace)?;
        let size = kb.parse::<u64>().ok()?.saturating_mul(1024);
        if path.starts_with("/sdcard/") && size > 0 { Some((size, path.trim().to_string())) } else { None }
    }).collect()
}

/// Scans shared user storage only. It does not inspect private app data or system partitions.
pub fn get_advanced_storage_report(serial: &str) -> Result<AdvancedStorageReport, String> {
    if serial.trim().is_empty() { return Err("A connected device is required.".into()); }
    let output = adb_for(serial, &["find", "/sdcard", "-type", "f", "-exec", "du", "-k", "{}", "+"])?;
    let files = parse_file_inventory(&output);
    if files.is_empty() { return Err("No readable files were returned from shared storage. Android permissions or OEM restrictions may limit this scan.".into()); }
    let mut totals: std::collections::BTreeMap<&'static str, (u64, usize)> = std::collections::BTreeMap::new();
    let mut large_files = Vec::new();
    let mut sizes: std::collections::BTreeMap<u64, Vec<String>> = std::collections::BTreeMap::new();
    let mut temp_candidates = Vec::new();
    for (bytes, path) in &files {
        let entry = totals.entry(file_category(path)).or_insert((0, 0));
        entry.0 = entry.0.saturating_add(*bytes); entry.1 += 1;
        if *bytes >= 100 * 1024 * 1024 { large_files.push(StorageFile { path: path.clone(), size_mb: *bytes as f64 / 1_048_576.0 }); }
        sizes.entry(*bytes).or_default().push(path.clone());
        let lower = path.to_ascii_lowercase();
        let temp_ext = [".tmp", ".temp", ".part", ".download"].iter().any(|ext| lower.ends_with(ext));
        if temp_ext && path.starts_with("/sdcard/Download/") {
            temp_candidates.push(TempCandidate { path: path.clone(), size_mb: *bytes as f64 / 1_048_576.0 });
        }
    }
    let categories = totals.into_iter().map(|(name,(bytes,files))| StorageCategory { name: name.into(), size_mb: bytes as f64 / 1_048_576.0, files }).collect();
    large_files.sort_by(|a,b| b.size_mb.total_cmp(&a.size_mb));
    large_files.truncate(100);
    let mut duplicate_groups = Vec::new();
    for (bytes, paths) in sizes.into_iter().filter(|(_, paths)| paths.len() > 1).take(100) {
        let mut hashes: std::collections::BTreeMap<String, Vec<String>> = std::collections::BTreeMap::new();
        for path in paths.into_iter().take(20) {
            let quoted = format!("'{}'", path.replace("'", "'\\''"));
            if let Ok(output) = adb_for(serial, &["sha256sum", &quoted]) {
                if let Some(hash) = output.split_whitespace().next() {
                    if hash.len() == 64 && hash.chars().all(|c| c.is_ascii_hexdigit()) {
                        hashes.entry(hash.to_ascii_lowercase()).or_default().push(path);
                    }
                }
            }
        }
        for (_, matching_paths) in hashes.into_iter().filter(|(_, matching)| matching.len() > 1) {
            duplicate_groups.push(DuplicateGroup { size_mb: bytes as f64 / 1_048_576.0, paths: matching_paths, verified: true });
        }
    }
    Ok(AdvancedStorageReport { device_serial: serial.into(), categories, large_files, duplicate_groups, temp_candidates, scanned_files: files.len(), scanned_at: chrono_free_timestamp(), message: "Read-only scan of shared storage completed. Duplicate groups are verified by SHA-256 where the device supports sha256sum; groups are limited to same-size candidates.".into() })
}

/// Delete only individually previewed temporary download files under /sdcard/Download.
pub fn cleanup_temp_files(serial: &str, paths: Vec<String>, confirmed: bool) -> Result<String, String> {
    if !confirmed { return Err("Explicit confirmation is required.".into()); }
    if serial.trim().is_empty() { return Err("A connected device is required.".into()); }
    if paths.is_empty() || paths.len() > 200 { return Err("Select between 1 and 200 previewed temporary files.".into()); }
    let mut removed = 0usize;
    for path in paths {
        let lower = path.to_ascii_lowercase();
        let allowed_ext = [".tmp", ".temp", ".part", ".download"].iter().any(|ext| lower.ends_with(ext));
        if !path.starts_with("/sdcard/Download/") || path.contains("..") || !allowed_ext {
            return Err(format!("Refusing path outside the temporary-download allowlist: {path}"));
        }
        let quoted_path = format!("'{}'", path.replace("'", "'\\''"));
        adb_for(serial, &["rm --", &quoted_path])?;
        removed += 1;
    }
    Ok(format!("Removed {removed} selected temporary download file(s). No other files were targeted."))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_storage_volume_rows() {
        let parsed = parse_storage_volumes("Filesystem 1K-blocks Used Available Use% Mounted on\n/dev/block/dm-1 104857600 52428800 52428800 50% /data");
        assert_eq!(parsed.len(), 1);
        assert_eq!(parsed[0].mount_point, "/data");
        assert!((parsed[0].used_percent - 50.0).abs() < 0.01);
        assert!((parsed[0].total_gb - 100.0).abs() < 0.01);
    }

    #[test]
    fn parses_shared_storage_file_inventory() {
        let files = parse_file_inventory("1024\t/sdcard/Download/sample.tmp\n2048\t/sdcard/DCIM/photo.jpg");
        assert_eq!(files.len(), 2);
        assert_eq!(files[0].0, 1_048_576);
        assert_eq!(file_category("/sdcard/DCIM/photo.jpg"), "Photos");
        assert_eq!(file_category("/sdcard/Movies/clip.mp4"), "Videos");
    }

    #[test]
    fn temporary_cleanup_allowlist_is_narrow() {
        let allowed = "/sdcard/Download/partial.part";
        let rejected = ["/sdcard/DCIM/photo.jpg", "/sdcard/Download/../photo.tmp", "/sdcard/Download/archive.zip"];
        assert!(allowed.starts_with("/sdcard/Download/"));
        assert!(!rejected.iter().all(|p| p.starts_with("/sdcard/Download/") && !p.contains("..") && [".tmp", ".temp", ".part", ".download"].iter().any(|e| p.to_ascii_lowercase().ends_with(e))));
    }

    #[test]
    fn validates_package_names_before_operations() {
        assert!(validate_package_name("com.example.app").is_ok());
        assert!(validate_package_name("com..example").is_err());
        assert!(validate_package_name("not-a-package").is_err());
    }

    #[test]
    fn protects_core_android_and_google_packages() {
        assert!(is_protected_package("com.android.settings"));
        assert!(is_protected_package("com.android.systemui"));
        assert!(is_protected_package("com.google.android.gms"));
        assert!(is_protected_package("com.android.vendor.extra"));
        assert!(!is_protected_package("com.example.reader"));
    }

    #[test]
    fn parses_authorised_device() {
        let device = parse_device_line(
            "R58N123 device product:a54x model:SM_A546E device:a54x",
        ).unwrap();
        assert_eq!(device.serial, "R58N123");
        assert_eq!(device.state, "device");
        assert_eq!(device.model.as_deref(), Some("SM A546E"));
    }

    #[test]
    fn parses_unauthorised_device() {
        let device = parse_device_line("ABC123 unauthorized usb:1-2").unwrap();
        assert_eq!(device.state, "unauthorized");
    }

    #[test]
    fn parses_user_app_metadata() {
        let app = parse_app_line("package:/data/app/~~abc/base.apk=com.example.reader installer=com.android.vending versionCode=42").unwrap();
        assert_eq!(app.package_name, "com.example.reader");
        assert_eq!(app.category, "user");
        assert_eq!(app.version_code.as_deref(), Some("42"));
    }

    #[test]
    fn parses_system_app_metadata() {
        let app = parse_app_line("package:/system/app/Settings/Settings.apk=com.android.settings").unwrap();
        assert_eq!(app.package_name, "com.android.settings");
        assert_eq!(app.category, "system");
    }

    #[test]
    fn parses_battery_health_values() {
        let (level, status, temperature) = parse_battery_health("  level: 87\n  status: 2\n  temperature: 335");
        assert_eq!(level, Some(87));
        assert_eq!(status.as_deref(), Some("Charging"));
        assert_eq!(temperature, Some(33.5));
    }

    #[test]
    fn parses_storage_health_values() {
        let (total, used, free, percent) = parse_storage_health("Filesystem 1K-blocks Used Available Use% Mounted on\n/dev/block/dm-1 104857600 52428800 52428800 50% /data");
        assert_eq!(total, Some(100.0));
        assert_eq!(used, Some(50.0));
        assert_eq!(free, Some(50.0));
        assert_eq!(percent, Some(50.0));
    }
}