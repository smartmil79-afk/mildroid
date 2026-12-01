mod adb;

use adb::{disable_user_package, restore_user_package, get_device_health, list_devices, list_installed_apps, open_app_settings, set_adb_path, AppInventory, DeviceHealth, DeviceScan, PackageOperation, FastbootScan, list_fastboot_devices, reboot_android_device};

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
            reboot_android_device_mode
        ])
        .run(tauri::generate_context!())
        .expect("error while running MIFASK Android Cleaner");
}
