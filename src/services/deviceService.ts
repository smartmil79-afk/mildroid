import { invoke } from '@tauri-apps/api/core';
import type { AppInventory, DeviceHealth, DeviceScan } from '../types';

export async function configureAdbPath(path: string): Promise<string> {
  return invoke<string>('configure_adb_path', { path: path.trim() || null });
}

export async function scanDevices(): Promise<DeviceScan> {
  await configureAdbPath(localStorage.getItem('mifask-adb-path') || '');
  return invoke<DeviceScan>('list_android_devices');
}

export async function scanInstalledApps(serial: string): Promise<AppInventory> {
  return invoke<AppInventory>('list_installed_android_apps', { serial });
}

export async function scanDeviceHealth(serial: string): Promise<DeviceHealth> {
  return invoke<DeviceHealth>('get_android_device_health', { serial });
}

export async function openAndroidAppSettings(serial: string, packageName: string): Promise<string> {
  return invoke<string>('open_android_app_settings', { serial, packageName });
}

export type PackageOperation = {
  deviceSerial: string; packageName: string; action: string;
  previousState: string; resultingState: string; timestamp: string; verified: boolean;
};
export async function disableAndroidUserPackage(serial: string, packageName: string): Promise<PackageOperation> {
  return invoke<PackageOperation>('disable_android_user_package', { serial, packageName, confirmed: true });
}
export async function restoreAndroidUserPackage(serial: string, packageName: string): Promise<PackageOperation> {
  return invoke<PackageOperation>('restore_android_user_package', { serial, packageName, confirmed: true });
}

export type FastbootScan = { available: boolean; serials: string[]; message: string };
export async function scanFastbootDevices(): Promise<FastbootScan> {
  return invoke<FastbootScan>('list_fastboot_android_devices');
}
export async function rebootAndroidDevice(serial: string, target: 'system' | 'recovery' | 'bootloader'): Promise<string> {
  return invoke<string>('reboot_android_device_mode', { serial, target, confirmed: true });
}

export type StorageVolume = {
  filesystem: string; mountPoint: string; totalGb: number; usedGb: number;
  availableGb: number; usedPercent: number;
};
export type StorageReport = {
  deviceSerial: string; volumes: StorageVolume[]; scannedAt: string; message: string;
};
export async function scanStorage(serial: string): Promise<StorageReport> {
  return invoke<StorageReport>('get_android_storage_report', { serial });
}
export async function trimAppCaches(serial: string, targetFreeMb = 512): Promise<string> {
  return invoke<string>('trim_android_app_caches', { serial, targetFreeMb, confirmed: true });
}

export type StorageCategory = { name: string; sizeMb: number; files: number };
export type StorageFile = { path: string; sizeMb: number };
export type DuplicateGroup = { sizeMb: number; paths: string[]; verified: boolean };
export type TempCandidate = { path: string; sizeMb: number };
export type AdvancedStorageReport = {
  deviceSerial: string; categories: StorageCategory[]; largeFiles: StorageFile[];
  duplicateGroups: DuplicateGroup[]; tempCandidates: TempCandidate[];
  scannedFiles: number; scannedAt: string; message: string;
};
export async function scanAdvancedStorage(serial: string): Promise<AdvancedStorageReport> {
  return invoke<AdvancedStorageReport>('get_advanced_android_storage_report', { serial });
}
export async function cleanupTempFiles(serial: string, paths: string[]): Promise<string> {
  return invoke<string>('cleanup_android_temp_files', { serial, paths, confirmed: true });
}
