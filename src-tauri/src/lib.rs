mod adb;

use adb::{disable_user_package, restore_user_package, get_device_health, list_devices, list_installed_apps, open_app_settings, set_adb_path, AppInventory, DeviceHealth, DeviceScan, PackageOperation, FastbootScan, list_fastboot_devices, reboot_android_device, StorageReport, get_storage_report, trim_android_caches, AdvancedStorageReport, get_advanced_storage_report, cleanup_temp_files};

#[tauri::command]
fn configure_adb_path(path: Option<String>) -> Result<String, String> {
    set_adb_path(path)
}

#[tauri::command]
fn list_android_devices() -> DeviceScan {
    list_devices()
}

#[tauri::command]
fn list_installed_android_apps(serial: String) -> Result<AppInventory, String> {
    list_installed_apps(&serial)
}

#[tauri::command]
fn open_android_app_settings(serial: String, package_name: String) -> Result<String, String> {
    open_app_settings(&serial, &package_name)
}

#[tauri::command]
fn get_android_device_health(serial: String) -> Result<DeviceHealth, String> {
    get_device_health(&serial)
}

#[tauri::command]
fn disable_android_user_package(serial: String, package_name: String, confirmed: bool) -> Result<PackageOperation, String> {
    disable_user_package(&serial, &package_name, confirmed)
}

#[tauri::command]
fn restore_android_user_package(serial: String, package_name: String, confirmed: bool) -> Result<PackageOperation, String> {
    restore_user_package(&serial, &package_name, confirmed)
}


#[tauri::command]
fn list_fastboot_android_devices() -> FastbootScan {
    list_fastboot_devices()
}

#[tauri::command]
fn reboot_android_device_mode(serial: String, target: String, confirmed: bool) -> Result<String, String> {
    reboot_android_device(&serial, &target, confirmed)
}


#[tauri::command]
fn get_android_storage_report(serial: String) -> Result<StorageReport, String> {
    get_storage_report(&serial)
}

#[tauri::command]
fn trim_android_app_caches(serial: String, target_free_mb: u32, confirmed: bool) -> Result<String, String> {
    trim_android_caches(&serial, target_free_mb, confirmed)
}


#[tauri::command]
fn get_advanced_android_storage_report(serial: String) -> Result<AdvancedStorageReport, String> {
    get_advanced_storage_report(&serial)
}

#[tauri::command]
fn cleanup_android_temp_files(serial: String, paths: Vec<String>, confirmed: bool) -> Result<String, String> {
    cleanup_temp_files(&serial, paths, confirmed)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![
            configure_adb_path,
            list_android_devices,
            list_installed_android_apps,
            get_android_device_health,
            open_android_app_settings,
            disable_android_user_package,
            restore_android_user_package,
            list_fastboot_android_devices,
            reboot_android_device_mode,
            get_android_storage_report,
            trim_android_app_caches,
            get_advanced_android_storage_report,
            cleanup_android_temp_files
        ])
        .run(tauri::generate_context!())
        .expect("error while running MIFASK Android Cleaner");
}
