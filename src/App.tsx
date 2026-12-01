import { useCallback, useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import {
  Activity, AppWindow, Clock3, Database, HardDrive, LayoutDashboard, CalendarClock,
  ListChecks, Moon, RefreshCw, Settings, ShieldCheck, Smartphone, Sun,
  Usb, CircleHelp, CheckCircle2, History, Download, Trash2, FileJson, Upload, Power, Terminal
} from 'lucide-react';
import { scanDevices, scanInstalledApps, scanDeviceHealth, configureAdbPath, openAndroidAppSettings, disableAndroidUserPackage, restoreAndroidUserPackage, scanFastbootDevices, rebootAndroidDevice, scanStorage, trimAppCaches, scanAdvancedStorage, cleanupTempFiles } from './services/deviceService';
import type { AndroidDevice, DeviceScan, AppInventory, DeviceHealth } from './types';
import { classifyInstalledApps } from './services/debloatService';
import type { DebloatRecommendation } from './services/debloatService';

type Theme = 'dark' | 'light';
type ActivityEntry = { id: string; timestamp: number; action: string; detail: string; status: 'success' | 'warning' | 'info' };
const nav = [
  { label: 'Dashboard', icon: LayoutDashboard },
  { label: 'Connected devices', icon: Smartphone },
  { label: 'App manager', icon: AppWindow },
  { label: 'Debloat recommendations', icon: ListChecks },
  { label: 'Device tools', icon: Terminal },
  { label: 'Storage manager', icon: HardDrive },
  { label: 'Backup & restore', icon: Database },
  { label: 'Diagnostics & reports', icon: FileJson },
  { label: 'Activity history', icon: Clock3 },
  { label: 'Settings', icon: Settings },
  { label: 'Privacy & permissions', icon: ShieldCheck },
  { label: 'Health monitoring', icon: Activity },
  { label: 'Maintenance planner', icon: CalendarClock },
];

function App() {
  const [theme, setTheme] = useState<Theme>(() => {
    const saved = localStorage.getItem('mifask-theme');
    return saved === 'light' ? 'light' : 'dark';
  });
  const [active, setActive] = useState('Dashboard');
  const [adbPath, setAdbPath] = useState(() => localStorage.getItem('mifask-adb-path') || '');
  const [adbPathMessage, setAdbPathMessage] = useState('');
  const [devices, setDevices] = useState<AndroidDevice[]>([]);
  const refreshInFlightRef = useRef(false);
  const [deviceNotice, setDeviceNotice] = useState('');
  const previousConnectedRef = useRef<Set<string>>(new Set());
  const [disabledPackages, setDisabledPackages] = useState<string[]>(() => { try { return JSON.parse(localStorage.getItem('mifask-disabled-packages') || '[]') as string[]; } catch { return []; } });
  const [packageOperationBusy, setPackageOperationBusy] = useState('');
  const [selectedBulkPackages, setSelectedBulkPackages] = useState<string[]>([]);
  const [reviewedPackages, setReviewedPackages] = useState<string[]>(() => { try { return JSON.parse(localStorage.getItem('mifask-reviewed-packages') || '[]') as string[]; } catch { return []; } });
  const [scan, setScan] = useState<DeviceScan | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [inventory, setInventory] = useState<AppInventory | null>(null);
  const [debloatResults, setDebloatResults] = useState<DebloatRecommendation[]>([]);
  const [debloatDatabaseSource, setDebloatDatabaseSource] = useState<'online' | 'cache' | null>(null);
  const [debloatDatabaseSize, setDebloatDatabaseSize] = useState(0);
  const [debloatMessage, setDebloatMessage] = useState('');
  const [debloatFilter, setDebloatFilter] = useState<'all' | 'Recommended' | 'Advanced' | 'Expert' | 'protected' | 'unlisted'>('all');
  const [debloatSearch, setDebloatSearch] = useState('');
  const [appsBusy, setAppsBusy] = useState(false);
  const [appFilter, setAppFilter] = useState<'all' | 'user' | 'system' | 'unknown'>('all');
  const [appSearch, setAppSearch] = useState('');
  const [appSettingsMessage, setAppSettingsMessage] = useState('');
  const [selectedSerial, setSelectedSerial] = useState('');
  const [health, setHealth] = useState<DeviceHealth | null>(null);
  const [healthBusy, setHealthBusy] = useState(false);
  const [monitoringEnabled, setMonitoringEnabled] = useState(false);
  const [monitorInterval, setMonitorInterval] = useState<number>(60);
  const [healthHistory, setHealthHistory] = useState<DeviceHealth[]>(() => { try { const saved = JSON.parse(localStorage.getItem('mifask-health-history') || '[]'); return Array.isArray(saved) ? saved.slice(0, 100) : []; } catch { return []; } });
  const monitorInFlightRef = useRef(false);
  const [maintenanceIntervalDays, setMaintenanceIntervalDays] = useState<number>(() => { const saved = Number(localStorage.getItem('mifask-maintenance-interval-days') || '7'); return [7, 14, 30].includes(saved) ? saved : 7; });
  const [lastMaintenanceAt, setLastMaintenanceAt] = useState<number>(() => { const saved = Number(localStorage.getItem('mifask-maintenance-last-run') || '0'); return Number.isFinite(saved) ? saved : 0; });
  const [maintenanceBusy, setMaintenanceBusy] = useState(false);
  const [maintenanceMessage, setMaintenanceMessage] = useState('');
  const [fastbootState, setFastbootState] = useState<{ available: boolean; serials: string[]; message: string } | null>(null);
  const [deviceToolBusy, setDeviceToolBusy] = useState(false);
  const [deviceToolMessage, setDeviceToolMessage] = useState('');
  const [storageReport, setStorageReport] = useState<Awaited<ReturnType<typeof scanStorage>> | null>(null);
  const [storageBusy, setStorageBusy] = useState(false);
  const [storageMessage, setStorageMessage] = useState('');
  const [advancedStorage, setAdvancedStorage] = useState<Awaited<ReturnType<typeof scanAdvancedStorage>> | null>(null);
  const [advancedStorageBusy, setAdvancedStorageBusy] = useState(false);
  const [selectedTempPaths, setSelectedTempPaths] = useState<string[]>([]);



  const [activity, setActivity] = useState<ActivityEntry[]>(() => {
    try { return JSON.parse(localStorage.getItem('mifask-activity') || '[]') as ActivityEntry[]; }
    catch { return []; }
  });

  useEffect(() => { localStorage.setItem('mifask-activity', JSON.stringify(activity.slice(0, 100))); }, [activity]);
  useEffect(() => { localStorage.setItem('mifask-reviewed-packages', JSON.stringify(reviewedPackages)); }, [reviewedPackages]);
  useEffect(() => { localStorage.setItem('mifask-disabled-packages', JSON.stringify(disabledPackages)); }, [disabledPackages]);
  const clearLocalPrivacyData = useCallback(() => {
    const confirmed = window.confirm('Delete MIFASK local history, saved preferences, cached UAD data, backup history and package tracking records from this application? This cannot delete backup files already exported to your computer. The app will reload after clearing.');
    if (!confirmed) return;
    const keys = [
      'mifask-theme', 'mifask-adb-path', 'mifask-disabled-packages',
      'mifask-reviewed-packages', 'mifask-activity', 'mifask-health-history', 'mifask-maintenance-interval-days', 'mifask-maintenance-last-run', 'mifask-backup-history',
      'mifask-backup-retention', 'mifask-uad-list-cache-v1', 'mifask-uad-list-cache-time-v1'
    ];
    keys.forEach(key => localStorage.removeItem(key));
    window.location.reload();
  }, []);

  const runMaintenanceCheck = useCallback(async () => {
    if (maintenanceBusy) return;
    setMaintenanceBusy(true);
    setMaintenanceMessage('Running safe maintenance checks…');
    try {
      const deviceScan = await scanDevices();
      const ready = deviceScan.devices.filter(device => device.state === 'device');
      let detail = `ADB scan completed. ${ready.length} authorised device(s) detected.`;
      if (selectedSerial && ready.some(device => device.serial === selectedSerial)) {
        const [healthResult, storageResult] = await Promise.allSettled([scanDeviceHealth(selectedSerial), scanStorage(selectedSerial)]);
        if (healthResult.status === 'fulfilled') { setHealth(healthResult.value); setHealthHistory(previous => [healthResult.value, ...previous].slice(0, 100)); detail += ' Device health snapshot collected.'; }
        else detail += ' Device health scan unavailable.';
        if (storageResult.status === 'fulfilled') { setStorageReport(storageResult.value); detail += ' Storage summary collected.'; }
        else detail += ' Storage scan unavailable.';
      } else if (ready.length) {
        detail += ' Select a device in the device list to include health and storage checks.';
      }
      const completedAt = Date.now();
      setLastMaintenanceAt(completedAt);
      localStorage.setItem('mifask-maintenance-last-run', String(completedAt));
      localStorage.setItem('mifask-maintenance-interval-days', String(maintenanceIntervalDays));
      recordActivity('Maintenance check completed', detail, ready.length ? 'success' : 'warning');
      setMaintenanceMessage(detail);
    } catch (e) {
      const message = e instanceof Error ? e.message : 'Maintenance checks could not be completed.';
      setMaintenanceMessage(message);
      recordActivity('Maintenance check failed', message, 'warning');
    } finally { setMaintenanceBusy(false); }
  }, [maintenanceBusy, selectedSerial, maintenanceIntervalDays, recordActivity]);

  const recordActivity = useCallback((action: string, detail: string, status: ActivityEntry['status'] = 'success') => {
    setActivity(previous => [{ id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, timestamp: Date.now(), action, detail, status }, ...previous].slice(0, 100));
  }, []);
  const backupInputRef = useRef<HTMLInputElement>(null);
  const [backupMessage, setBackupMessage] = useState('');
  const [backupIntegrity, setBackupIntegrity] = useState('');
  const [backupHistory, setBackupHistory] = useState<Array<{ id: string; createdAt: string; fileName: string; checksum: string; sizeBytes: number; scope: string }>>(() => {
    try { const saved = JSON.parse(localStorage.getItem('mifask-backup-history') || '[]'); return Array.isArray(saved) ? saved.slice(0, 20) : []; } catch { return []; }
  });
  const [backupRetention, setBackupRetention] = useState<number>(() => {
    const saved = Number(localStorage.getItem('mifask-backup-retention') || '10');
    return [5, 10, 20].includes(saved) ? saved : 10;
  });
  const [restorePreview, setRestorePreview] = useState<{ fileName: string; theme: 'dark' | 'light'; activityCount: number; appCount: number; deviceSerial: string | null; checksum: string; payload: any } | null>(null);


  const exportFullBackup = useCallback(async () => {
    const payload = {
      format: 'mifask-android-cleaner-backup',
      version: 2,
      createdAt: new Date().toISOString(),
      scope: 'MIFASK application settings, activity history, device inventory metadata and tracked package state only.',
      settings: { theme },
      activity: activity.slice(0, 100),
      deviceSnapshot: inventory ? {
        deviceSerial: inventory.deviceSerial,
        scannedAt: inventory.scannedAt,
        apps: inventory.apps,
        health: health ?? null,
        disabledPackages: disabledPackages.filter(name => inventory.apps.some(app => app.packageName === name))
      } : null
    };
    const canonical = JSON.stringify(payload);
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(canonical));
    const checksum = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
    const bundle = { ...payload, integrity: { algorithm: 'SHA-256', checksum } };
    const backupText = JSON.stringify(bundle, null, 2);
    const blob = new Blob([backupText], { type: 'application/json' });
    const fileName = 'mifask-full-backup-' + new Date().toISOString().replace(/[:.]/g, '-') + '.json';
    const historyEntry = { id: crypto.randomUUID(), createdAt: payload.createdAt, fileName, checksum, sizeBytes: blob.size, scope: inventory ? 'Settings, activity, inventory and device metadata' : 'Settings and activity' };
    const nextHistory = [historyEntry, ...backupHistory].slice(0, backupRetention);
    setBackupHistory(nextHistory);
    localStorage.setItem('mifask-backup-history', JSON.stringify(nextHistory));
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url; anchor.download = fileName;
    document.body.appendChild(anchor); anchor.click(); anchor.remove(); URL.revokeObjectURL(url);
    recordActivity('Full MIFASK backup exported', 'Created a checksum-verified backup bundle');
    setBackupIntegrity('SHA-256 checksum created for this backup.');
    setBackupMessage('Backup exported. It contains MIFASK settings, activity and device inventory metadata only—not private app data or a full phone backup.');
  }, [theme, activity, inventory, health, disabledPackages, recordActivity, backupHistory, backupRetention]);

  const restoreFullBackup = useCallback(async (file?: File) => {
    if (!file) return;
    try {
      const parsed: unknown = JSON.parse(await file.text());
      if (!parsed || typeof parsed !== 'object') throw new Error('The selected file is not a valid backup.');
      const data = parsed as {
        format?: unknown; version?: unknown; settings?: { theme?: unknown };
        activity?: unknown; deviceSnapshot?: { deviceSerial?: unknown; scannedAt?: unknown; apps?: unknown; health?: unknown; disabledPackages?: unknown };
        integrity?: { algorithm?: unknown; checksum?: unknown };
      };
      if (data.format !== 'mifask-android-cleaner-backup' || data.version !== 2 || !data.settings || !data.integrity) throw new Error('Unsupported backup format. Select a MIFASK version 2 backup.');
      if (data.integrity.algorithm !== 'SHA-256' || typeof data.integrity.checksum !== 'string') throw new Error('Backup integrity metadata is missing or unsupported.');
      const { integrity, ...payload } = data;
      const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(payload)));
      const actual = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
      if (actual !== integrity.checksum) throw new Error('Backup checksum mismatch. The file may be damaged or altered; nothing was restored.');
      if (data.settings.theme !== 'dark' && data.settings.theme !== 'light') throw new Error('Backup theme setting is invalid.');
      if (!Array.isArray(data.activity) || data.activity.length > 100) throw new Error('Backup activity history is invalid.');
      const validActivity = data.activity.every((item: any) => !!item && typeof item.id === 'string' && typeof item.timestamp === 'number' && Number.isFinite(item.timestamp) && typeof item.action === 'string' && typeof item.detail === 'string' && ['success','warning','info'].includes(item.status));
      if (!validActivity) throw new Error('Backup activity records failed validation.');
      let restoredInventory: AppInventory | null = null;
      let restoredHealth: DeviceHealth | null = null;
      let restoredDisabled: string[] = [];
      if (data.deviceSnapshot !== null && data.deviceSnapshot !== undefined) {
        const snapshot = data.deviceSnapshot;
        if (typeof snapshot.deviceSerial !== 'string' || typeof snapshot.scannedAt !== 'string' || !Array.isArray(snapshot.apps) || snapshot.apps.length > 20000) throw new Error('Device inventory snapshot is invalid.');
        const snapshotApps = snapshot.apps as unknown[];
        const validApps = snapshotApps.every((item: any) => !!item && typeof item.packageName === 'string' && /^[A-Za-z0-9_]+(?:\.[A-Za-z0-9_]+)+$/.test(item.packageName) && ['user','system','unknown'].includes(item.category) && (item.apkPath === undefined || typeof item.apkPath === 'string') && (item.installer === undefined || typeof item.installer === 'string') && (item.versionCode === undefined || typeof item.versionCode === 'string'));
        if (!validApps) throw new Error('One or more app inventory records are invalid.');
        restoredInventory = { apps: snapshotApps as AppInventory['apps'], deviceSerial: snapshot.deviceSerial, scannedAt: snapshot.scannedAt, message: 'Restored from a local MIFASK metadata backup. This is not a live device scan.' };
        restoredHealth = snapshot.health && typeof snapshot.health === 'object' ? snapshot.health as DeviceHealth : null;
        restoredDisabled = Array.isArray(snapshot.disabledPackages) ? snapshot.disabledPackages.filter((name): name is string => typeof name === 'string' && snapshotApps.some((item: any) => item.packageName === name)) : [];
      }
      setRestorePreview({
        fileName: file.name,
        theme: data.settings.theme,
        activityCount: data.activity.length,
        appCount: restoredInventory?.apps.length ?? 0,
        deviceSerial: restoredInventory?.deviceSerial ?? null,
        checksum: actual,
        payload: { activity: data.activity, inventory: restoredInventory, health: restoredHealth, disabledPackages: restoredDisabled }
      });
      setBackupIntegrity('SHA-256 checksum verified successfully. Review the preview before restoring.');
      setBackupMessage('Restore preview is ready. No settings or device data have been changed yet.');
    } catch (e) {
      setBackupIntegrity('Backup verification failed.');
      setBackupMessage(e instanceof Error ? e.message : 'Could not restore this backup.');
    } finally {
      if (backupInputRef.current) backupInputRef.current.value = '';
    }
  }, [recordActivity]);

  const confirmRestoreBackup = useCallback(() => {
    if (!restorePreview) return;
    setTheme(restorePreview.theme);
    setActivity(restorePreview.payload.activity as ActivityEntry[]);
    setInventory(restorePreview.payload.inventory as AppInventory | null);
    setHealth(restorePreview.payload.health as DeviceHealth | null);
    setDisabledPackages(restorePreview.payload.disabledPackages as string[]);
    setRestorePreview(null);
    setBackupMessage('MIFASK backup restored. Saved inventory is historical metadata and is not a live device scan.');
    recordActivity('Full MIFASK backup restored', 'Restored checksum-verified local settings and metadata');
  }, [restorePreview, recordActivity]);

  const changeBackupRetention = useCallback((value: number) => {
    const safe = [5, 10, 20].includes(value) ? value : 10;
    setBackupRetention(safe);
    const next = backupHistory.slice(0, safe);
    setBackupHistory(next);
    localStorage.setItem('mifask-backup-retention', String(safe));
    localStorage.setItem('mifask-backup-history', JSON.stringify(next));
  }, [backupHistory]);

  const clearBackupHistory = useCallback(() => {
    if (!window.confirm('Clear MIFASK backup history? This removes only the local history list, not backup files already saved on your computer.')) return;
    setBackupHistory([]);
    localStorage.removeItem('mifask-backup-history');
  }, []);

  const exportSettingsBackup = useCallback(() => {
    const payload = { format: 'mifask-android-cleaner-backup', version: 1, createdAt: new Date().toISOString(), settings: { theme }, activity };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a'); anchor.href = url; anchor.download = `mifask-settings-backup-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(anchor); anchor.click(); anchor.remove(); URL.revokeObjectURL(url);
    recordActivity('Settings backup', 'Exported local preferences and activity history');
    setBackupMessage('Backup file created. It contains app preferences and activity history only.');
  }, [theme, activity, recordActivity]);
  const exportDeviceSnapshot = useCallback(() => {
    if (!inventory) { setBackupMessage('Scan an Android device in App manager before creating a device snapshot.'); return; }
    const snapshot = {
      format: 'mifask-device-inventory-snapshot', version: 1,
      createdAt: new Date().toISOString(),
      device: { serial: inventory.deviceSerial, model: health?.model ?? null, manufacturer: health?.manufacturer ?? null, androidVersion: health?.androidVersion ?? null },
      inventory: inventory.apps,
      disabledPackages: disabledPackages.filter(name => inventory.apps.some(app => app.packageName === name)),
      note: 'Inventory and device metadata only. This is not an APK, app-data, photo, contacts, or full-device backup.',
    };
    const blob = new Blob([JSON.stringify(snapshot, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a'); anchor.href = url;
    anchor.download = `mifask-device-snapshot-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(anchor); anchor.click(); anchor.remove(); URL.revokeObjectURL(url);
    recordActivity('Device snapshot exported', `Saved package inventory for ${health?.model || inventory.deviceSerial}`);
    setBackupMessage('Device inventory snapshot exported. It can help compare package state; it cannot restore deleted app data or the whole phone.');
  }, [inventory, health, disabledPackages, recordActivity]);

  const importSettingsBackup = useCallback(async (file?: File) => {
    if (!file) return;
    try {
      const parsed: unknown = JSON.parse(await file.text());
      if (!parsed || typeof parsed !== 'object') throw new Error('The selected file is not a valid backup.');
      const data = parsed as { format?: unknown; version?: unknown; settings?: { theme?: unknown; activity?: unknown } };
      if (data.format !== 'mifask-android-cleaner-backup' || data.version !== 1 || !data.settings || !Array.isArray(data.settings.activity)) throw new Error('Unsupported backup format or version.');
      if (data.settings.theme !== 'dark' && data.settings.theme !== 'light') throw new Error('Backup theme setting is invalid.');
      const imported = data.settings.activity.slice(0, 100);
      const valid = imported.every((item): item is ActivityEntry => !!item && typeof item === 'object' && typeof item.id === 'string' && typeof item.timestamp === 'number' && Number.isFinite(item.timestamp) && typeof item.action === 'string' && typeof item.detail === 'string' && ['success','warning','info'].includes(item.status));
      if (!valid) throw new Error('Backup activity records failed validation.');
      if (!window.confirm('Restore app theme and local activity history from this file? Existing local history will be replaced. No phone data will be changed.')) return;
      setTheme(data.settings.theme);
      setActivity(imported);
      recordActivity('Settings restore', 'Restored local preferences and activity history from backup');
      setBackupMessage('Backup restored successfully. No Android device data was changed.');
    } catch (e) { setBackupMessage(e instanceof Error ? e.message : 'Could not read this backup file.'); }
    finally { if (backupInputRef.current) backupInputRef.current.value = ''; }
  }, [recordActivity]);

  useEffect(() => {
    localStorage.setItem('mifask-theme', theme);
    document.documentElement.dataset.theme = theme;
  }, [theme]);

  const refresh = useCallback(async () => {
    if (refreshInFlightRef.current) return;
    refreshInFlightRef.current = true;
    setBusy(true);
    setError('');
    try {
      const result = await scanDevices();
      setScan(result);
      setDevices(result.devices);
      const nowConnected = new Set(result.devices.filter(device => device.state === 'device').map(device => device.serial));
      const newlyConnected = [...nowConnected].filter(serial => !previousConnectedRef.current.has(serial));
      if (newlyConnected.length) {
        const labels = result.devices.filter(device => newlyConnected.includes(device.serial)).map(device => device.model || 'Android device');
        setDeviceNotice(`${labels.join(', ')} connected successfully.`);
        recordActivity('Device connected', `${newlyConnected.length} Android device(s) authorised and connected`);
      }
      previousConnectedRef.current = nowConnected;
      if (!result.adbAvailable) setError(result.message);
      else if (result.devices.some((device) => device.state === 'unauthorized')) {
        setError('A phone is waiting for USB debugging authorisation. Unlock it and approve this computer.');
      }
    } catch (e) {
      setError(String(e));
      setScan(null);
    } finally {
      refreshInFlightRef.current = false;
      setBusy(false);
    }
  }, [recordActivity]);

  // Discover devices automatically only until the first authorised phone is found.
  // Once connected, stop the polling timer; the user can rescan manually to detect
  // another device or a reconnection. This avoids repeated ADB calls during app work.
  const connected = devices.filter((device) => device.state === 'device');
  const hasConnectedDeviceRef = useRef(false);
  hasConnectedDeviceRef.current = connected.length > 0;

  // Keep one polling timer. Do not depend on devices here: refresh updates devices,
  // so including devices would restart this effect and immediately rescan forever.
  useEffect(() => {
    void refresh();
    const timer = window.setInterval(() => {
      if (!hasConnectedDeviceRef.current && !refreshInFlightRef.current) void refresh();
    }, 5000);
    return () => window.clearInterval(timer);
  }, [refresh]);
  const selectedDevice = connected.find((device) => device.serial === selectedSerial) ?? connected[0];

  useEffect(() => {
    if (!connected.some((device) => device.serial === selectedSerial)) {
      setSelectedSerial(connected[0]?.serial ?? '');
    }
  }, [devices, selectedSerial]);



  const runStorageScan = useCallback(async () => {
    if (!selectedDevice) { setStorageMessage('Connect and authorise an Android device first.'); return; }
    setStorageBusy(true); setStorageMessage('');
    try {
      const report = await scanStorage(selectedDevice.serial);
      setStorageReport(report); setStorageMessage(report.message);
      recordActivity('Storage analysis', `Read ${report.volumes.length} storage volume(s) from ${selectedDevice.model || selectedDevice.serial}`, 'success');
    } catch (e) { setStorageMessage(String(e)); }
    finally { setStorageBusy(false); }
  }, [selectedDevice, recordActivity]);

  const runCacheTrim = useCallback(async () => {
    if (!selectedDevice) { setStorageMessage('Connect and authorise an Android device first.'); return; }
    const ok = window.confirm('Ask Android to trim eligible application cache files to target 512 MB free space? Android chooses which cache files can be removed. App data, photos, downloads and personal files are not targeted.');
    if (!ok) return;
    setStorageBusy(true); setStorageMessage('');
    try {
      const message = await trimAppCaches(selectedDevice.serial, 512);
      setStorageMessage(message);
      recordActivity('Android cache trim requested', message, 'warning');
      await runStorageScan();
    } catch (e) { setStorageMessage(String(e)); recordActivity('Cache trim failed', String(e), 'warning'); }
    finally { setStorageBusy(false); }
  }, [selectedDevice, recordActivity, runStorageScan]);


  const runAdvancedStorageScan = useCallback(async () => {
    if (!selectedDevice) { setStorageMessage('Connect and authorise an Android device first.'); return; }
    setAdvancedStorageBusy(true); setStorageMessage('');
    try {
      const report = await scanAdvancedStorage(selectedDevice.serial);
      setAdvancedStorage(report); setSelectedTempPaths([]);
      setStorageMessage(report.message);
      recordActivity('Advanced storage scan', `Scanned ${report.scannedFiles} shared-storage files on ${selectedDevice.model || selectedDevice.serial}`);
    } catch (e) { setStorageMessage(String(e)); }
    finally { setAdvancedStorageBusy(false); }
  }, [selectedDevice, recordActivity]);

  const runTempCleanup = useCallback(async () => {
    if (!selectedDevice || selectedTempPaths.length === 0) return;
    const ok = window.confirm(`Permanently remove ${selectedTempPaths.length} selected temporary file(s) from the Downloads folder? Review the exact paths first. Personal photos, videos, documents and app data are not targeted.`);
    if (!ok) return;
    setAdvancedStorageBusy(true);
    try {
      const message = await cleanupTempFiles(selectedDevice.serial, selectedTempPaths);
      setStorageMessage(message); recordActivity('Temporary files cleaned', message, 'warning');
      await runAdvancedStorageScan();
    } catch (e) { setStorageMessage(String(e)); recordActivity('Temporary cleanup failed', String(e), 'warning'); }
    finally { setAdvancedStorageBusy(false); }
  }, [selectedDevice, selectedTempPaths, recordActivity, runAdvancedStorageScan]);

  const exportAdvancedStorageReport = useCallback(() => {
    if (!advancedStorage) return;
    const payload = { ...advancedStorage, exportedAt: new Date().toISOString(), note: 'Shared-storage inventory only. Duplicate groups are possible matches by size, not verified identical content.' };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob); const anchor = document.createElement('a');
    anchor.href = url; anchor.download = `mifask-storage-report-${new Date().toISOString().slice(0,10)}.json`;
    document.body.appendChild(anchor); anchor.click(); anchor.remove(); URL.revokeObjectURL(url);
    recordActivity('Storage report exported', `Exported ${advancedStorage.scannedFiles} file records`);
  }, [advancedStorage, recordActivity]);

  const refreshFastboot = useCallback(async () => {
    setDeviceToolBusy(true); setDeviceToolMessage('');
    try {
      const result = await scanFastbootDevices();
      setFastbootState(result);
      setDeviceToolMessage(result.message);
      recordActivity('Fastboot detection', result.message, result.available ? 'success' : 'warning');
    } catch (e) { setDeviceToolMessage(String(e)); }
    finally { setDeviceToolBusy(false); }
  }, [recordActivity]);

  const requestDeviceReboot = useCallback(async (target: 'system' | 'recovery' | 'bootloader') => {
    if (!selectedDevice) { setDeviceToolMessage('Connect and authorise a device first.'); return; }
    const descriptions: Record<typeof target, string> = {
      system: 'restart Android normally',
      recovery: 'restart into the device recovery environment',
      bootloader: 'restart into the bootloader / Fastboot entry screen',
    };
    const warning = target === 'system'
      ? 'The phone will restart and disconnect temporarily.'
      : 'The phone will leave Android and enter a maintenance mode. You may need the phone buttons or a normal reboot command to return.';
    if (!window.confirm(`Confirm: ${descriptions[target]}? ${warning} This does not unlock, erase, or flash the phone.`)) return;
    setDeviceToolBusy(true); setDeviceToolMessage('');
    try {
      const message = await rebootAndroidDevice(selectedDevice.serial, target);
      setDeviceToolMessage(message);
      recordActivity('Device reboot', `Requested ${target} mode for ${selectedDevice.model || selectedDevice.serial}`, 'warning');
    } catch (e) { setDeviceToolMessage(String(e)); recordActivity('Device reboot failed', String(e), 'warning'); }
    finally { setDeviceToolBusy(false); }
  }, [selectedDevice, recordActivity]);

  const loadHealth = useCallback(async () => {
    if (!selectedDevice) { setError('Connect and authorise an Android device before running diagnostics.'); return; }
    setHealthBusy(true); setError('');
    try { const sample = await scanDeviceHealth(selectedDevice.serial); setHealth(sample); setHealthHistory(previous => [{ ...sample }, ...previous.filter(item => item.deviceSerial !== sample.deviceSerial || item.scannedAt !== sample.scannedAt)].slice(0, 100)); recordActivity('Device diagnostics', `Read-only diagnostics completed for ${selectedDevice.model || 'Android device'}`); }
    catch (e) { setError(`Device diagnostics failed: ${String(e)}`); }
    finally { setHealthBusy(false); }
  }, [selectedDevice, recordActivity]);

  useEffect(() => { setHealth(null); setMonitoringEnabled(false); }, [selectedSerial]);

  useEffect(() => { localStorage.setItem('mifask-health-history', JSON.stringify(healthHistory.slice(0, 100))); }, [healthHistory]);

  const collectHealthSample = useCallback(async () => {
    const target = selectedDevice;
    if (!target || monitorInFlightRef.current) return;
    monitorInFlightRef.current = true;
    try {
      const sample = await scanDeviceHealth(target.serial);
      setHealth(sample);
      setHealthHistory(previous => [{ ...sample }, ...previous.filter(item => item.deviceSerial !== sample.deviceSerial || item.scannedAt !== sample.scannedAt)].slice(0, 100));
    } catch (e) { setError('Health monitoring paused: ' + String(e)); setMonitoringEnabled(false); }
    finally { monitorInFlightRef.current = false; }
  }, [selectedDevice]);

  useEffect(() => {
    if (!monitoringEnabled || !selectedDevice) return;
    void collectHealthSample();
    const timer = window.setInterval(() => { void collectHealthSample(); }, monitorInterval * 1000);
    return () => window.clearInterval(timer);
  }, [monitoringEnabled, monitorInterval, selectedDevice, collectHealthSample]);

  const exportHealthHistory = useCallback(() => {
    const rows = [['Device serial','Model','Battery %','Battery status','Battery temp C','Storage used %','Storage free GB','Security patch','Scanned at'], ...healthHistory.map(item => [item.deviceSerial,item.model ?? '',item.batteryLevel ?? '',item.batteryStatus ?? '',item.batteryTemperatureC ?? '',item.storageUsedPercent ?? '',item.storageFreeGb ?? '',item.securityPatch ?? '',item.scannedAt])];
    const csv = rows.map(row => row.map(value => '"' + String(value).replace(/"/g,'""') + '"').join(',')).join('\r\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' }); const url = URL.createObjectURL(blob); const anchor = document.createElement('a'); anchor.href = url; anchor.download = 'mifask-health-history.csv'; document.body.appendChild(anchor); anchor.click(); anchor.remove(); URL.revokeObjectURL(url);
  }, [healthHistory]);

  const clearHealthHistory = useCallback(() => {
    if (!window.confirm('Clear locally saved device health history? This does not change the connected phone.')) return;
    setHealthHistory([]); localStorage.removeItem('mifask-health-history');
  }, []);


  const exportHealthReport = useCallback(() => {
    if (!health) return;
    const rows = [
      ['Field', 'Value'],
      ['Device serial', health.deviceSerial],
      ['Manufacturer', health.manufacturer ?? ''],
      ['Model', health.model ?? ''],
      ['Android version', health.androidVersion ?? ''],
      ['Android SDK', health.androidSdk ?? ''],
      ['One UI version', health.oneUiVersion ?? ''],
      ['Device codename', health.deviceCodename ?? ''],
      ['Security patch', health.securityPatch ?? ''],
      ['Battery level (%)', health.batteryLevel ?? ''],
      ['Battery status', health.batteryStatus ?? ''],
      ['Battery temperature (C)', health.batteryTemperatureC ?? ''],
      ['Storage total (GB)', health.storageTotalGb ?? ''],
      ['Storage used (GB)', health.storageUsedGb ?? ''],
      ['Storage free (GB)', health.storageFreeGb ?? ''],
      ['Storage used (%)', health.storageUsedPercent ?? ''],
      ['Scanned at (Unix seconds)', health.scannedAt],
    ];
    const csv = rows.map(row => row.map(value =>
      `"${String(value).replace(/"/g, '""')}"`
    ).join(',')).join('\r\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `mifask-device-health-${health.deviceSerial.replace(/[^a-zA-Z0-9_-]/g, '_')}.csv`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(url);
  }, [health]);

  const loadApps = useCallback(async () => {
    const target = selectedDevice;
    if (!target) { setError('Connect and authorise an Android device before scanning its apps.'); return; }
    setAppsBusy(true); setError('');
    try {
      const result = await scanInstalledApps(target.serial);
      setInventory(result);
      setHealth(null);
      recordActivity('App inventory scan', `${result.apps.length} package(s) inspected on ${target.model || 'Android device'}`);
      setDebloatMessage('');
      try {
        const analysis = await classifyInstalledApps(result.apps);
        setDebloatResults(analysis.recommendations);
        setDebloatDatabaseSource(analysis.databaseSource);
        setDebloatDatabaseSize(analysis.databaseSize);
        recordActivity('Debloat analysis', `${analysis.recommendations.filter(item => item.source === 'UAD-ng').length} packages matched against UAD-ng`);
      } catch (analysisError) {
        setDebloatResults([]);
        setDebloatDatabaseSource(null);
        setDebloatMessage(`The installed-app scan succeeded, but the UAD-ng database could not be loaded. No bloatware ratings are being inferred. ${String(analysisError)}`);
      }
    }
    catch (e) { setError(`App inventory failed: ${String(e)}`); }
    finally { setAppsBusy(false); }
  }, [selectedDevice, recordActivity]);

  const changePackageState = useCallback(async (packageName: string, restore: boolean) => {
    if (!selectedDevice) { setError('Connect an authorised Android device first.'); return; }
    const prompt = restore
      ? `Re-enable ${packageName} on ${selectedDevice.model || 'this device'}? This only restores the app's enabled state; it does not restore deleted app data.`
      : `Temporarily disable ${packageName} on ${selectedDevice.model || 'this device'}? The app may stop working until restored. This is reversible, but app data is not backed up by this action.`;
    if (!window.confirm(prompt)) return;
    setPackageOperationBusy(packageName); setError('');
    try {
      const result = restore
        ? await restoreAndroidUserPackage(selectedDevice.serial, packageName)
        : await disableAndroidUserPackage(selectedDevice.serial, packageName);
      if (!result.verified) throw new Error('Android package state could not be verified.');
      setDisabledPackages(previous => restore ? previous.filter(name => name !== packageName) : [...new Set([...previous, packageName])]);
      recordActivity(restore ? 'App restored' : 'App disabled', `${packageName} on ${selectedDevice.model || selectedDevice.serial}; verified state: ${result.resultingState}`);
      await loadApps();
    } catch (e) {
      setError(`Package operation failed: ${String(e)}`);
      recordActivity('Package operation blocked or failed', `${packageName}: ${String(e)}`, 'warning');
    } finally { setPackageOperationBusy(''); }
  }, [selectedDevice, recordActivity, loadApps]);



  const runBulkPackageAction = useCallback(async (restore: boolean) => {
    if (!selectedDevice || selectedBulkPackages.length === 0) return;
    if (selectedBulkPackages.length > 10) { setError('Select no more than 10 apps per batch.'); return; }
    const eligible = selectedBulkPackages.filter(name => {
      const app = inventory?.apps.find(item => item.packageName === name);
      const recommendation = debloatResults.find(item => item.packageName === name);
      return app?.category === 'user' && (restore
        ? disabledPackages.includes(name)
        : recommendation?.removal === 'Recommended' && recommendation.status === 'review' && recommendation.dependencyWarnings.length === 0);
    });
    if (eligible.length !== selectedBulkPackages.length) { setError('Some selections are not eligible. Batch disable requires a current Recommended, dependency-clear user-app review; restore is limited to recorded disabled apps.'); return; }
    const ok = window.confirm(restore
      ? 'Restore the enabled state of ' + eligible.length + ' selected user app(s)?'
      : 'Temporarily disable ' + eligible.length + ' selected user app(s) marked Recommended by UAD-ng? This is reversible; no app data is deleted.');
    if (!ok) return;
    setPackageOperationBusy('batch'); setError('');
    const completed: string[] = [];
    try {
      for (const packageName of eligible) {
        const result = restore
          ? await restoreAndroidUserPackage(selectedDevice.serial, packageName)
          : await disableAndroidUserPackage(selectedDevice.serial, packageName);
        if (!result.verified) throw new Error('Android could not verify the state of ' + packageName);
        completed.push(packageName);
      }
      setDisabledPackages(previous => restore ? previous.filter(name => !completed.includes(name)) : [...new Set([...previous, ...completed])]);
      setSelectedBulkPackages([]);
      recordActivity(restore ? 'Batch app restore' : 'Batch app disable', completed.length + ' user app(s) on ' + (selectedDevice.model || selectedDevice.serial), 'warning');
      await loadApps();
    } catch (e) {
      setError('Batch operation stopped after ' + completed.length + ' verified change(s): ' + String(e) + '. Review the device and restore any app if needed.');
      recordActivity('Batch app operation incomplete', completed.length + ' completed; ' + String(e), 'warning');
    } finally { setPackageOperationBusy(''); }
  }, [selectedDevice, selectedBulkPackages, inventory, debloatResults, disabledPackages, recordActivity, loadApps]);

  const allApps = inventory?.apps ?? [];
  const matchedDebloat = debloatResults.filter(item => item.source === 'UAD-ng');
  const debloatCounts = { Recommended: matchedDebloat.filter(item => item.removal === 'Recommended' && item.status === 'review').length, Advanced: matchedDebloat.filter(item => item.removal === 'Advanced' && item.status === 'review').length, Expert: matchedDebloat.filter(item => item.removal === 'Expert' && item.status === 'review').length, protected: matchedDebloat.filter(item => item.status === 'protected').length };
  const visibleDebloat = debloatResults.filter(item => {
    const matchesSearch = item.packageName.toLowerCase().includes(debloatSearch.toLowerCase()) || item.description.toLowerCase().includes(debloatSearch.toLowerCase());
    const matchesFilter = debloatFilter === 'all' || (debloatFilter === 'protected' ? item.status === 'protected' : debloatFilter === 'unlisted' ? item.status === 'unlisted' : item.removal === debloatFilter && item.status === 'review');
    return matchesSearch && matchesFilter;
  });
  const visibleApps = allApps.filter((app) =>
    (appFilter === 'all' || app.category === appFilter) &&
    app.packageName.toLowerCase().includes(appSearch.toLowerCase())
  );
  const appsWithoutInstaller = allApps.filter(app => app.category === 'user' && !app.installer);
  const userApps = allApps.filter(app => app.category === 'user');
  const systemApps = allApps.filter(app => app.category === 'system');
  const sourceCoverage = userApps.length
    ? Math.round(((userApps.length - appsWithoutInstaller.length) / userApps.length) * 100)
    : 0;


  const exportDiagnosticsReport = useCallback(() => {
    const report = {
      product: 'MIFASK Android Cleaner',
      reportType: 'Device diagnostics and audit',
      generatedAt: new Date().toISOString(),
      connection: { adbAvailable: scan?.adbAvailable ?? false, connectedDevices: devices.map(device => ({ model: device.model, state: device.state })) },
      selectedDevice: selectedDevice ? { model: selectedDevice.model, product: selectedDevice.product, state: selectedDevice.state } : null,
      health: health ?? null,
      appInventory: inventory ? { total: inventory.apps.length, user: inventory.apps.filter(item => item.category === 'user').length, system: inventory.apps.filter(item => item.category === 'system').length, unknown: inventory.apps.filter(item => item.category === 'unknown').length, scannedAt: inventory.scannedAt } : null,
      debloatReview: { databaseSource: debloatDatabaseSource, databaseSize: debloatDatabaseSize, recommendations: debloatResults.length, protected: debloatResults.filter(item => item.status === 'protected').length },
      storage: storageReport ?? null,
      advancedStorage: advancedStorage ? { scannedFiles: advancedStorage.scannedFiles, categories: advancedStorage.categories, largeFiles: advancedStorage.largeFiles.length, verifiedDuplicateGroups: advancedStorage.duplicateGroups.length, temporaryCandidates: advancedStorage.tempCandidates.length, scannedAt: advancedStorage.scannedAt } : null,
      recentActivity: activity.slice(0, 50),
      limitations: ['Only data already scanned in this app is included.', 'Android OEM permissions may limit reported information.', 'This report does not contain private app data or file contents.']
    };
    const blob = new Blob([JSON.stringify(report, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url; anchor.download = 'mifask-device-diagnostics-' + new Date().toISOString().slice(0,10) + '.json';
    document.body.appendChild(anchor); anchor.click(); anchor.remove(); URL.revokeObjectURL(url);
    recordActivity('Diagnostics report exported', 'Exported device status, scan summaries and recent activity');
  }, [scan, devices, selectedDevice, health, inventory, debloatDatabaseSource, debloatDatabaseSize, debloatResults, storageReport, advancedStorage, activity, recordActivity]);

  const exportInventoryReport = useCallback(() => {
    if (!inventory) return;
    const rows = [
      ['Package name', 'Category', 'APK path', 'Installer', 'Version code'],
      ...inventory.apps.map(app => [
        app.packageName, app.category, app.apkPath ?? '', app.installer ?? '', app.versionCode ?? ''
      ])
    ];
    const csv = rows.map(row => row.map(value =>
      `"${String(value).replace(/"/g, '""')}"`
    ).join(',')).join('\r\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `mifask-app-inventory-${inventory.deviceSerial.replace(/[^a-zA-Z0-9_-]/g, '_')}.csv`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(url);
  }, [inventory]);

  return (
    <div className="app-shell" data-theme={theme}>
      <aside className="sidebar">
        <div className="brand">
          <div className="brand-mark"><Smartphone size={23} /><span className="brand-spark" /></div>
          <div><b>MIFASK</b><small>ANDROID CLEANER</small></div>
        </div>
        <div className="nav-label">WORKSPACE</div>
        <nav>
          {nav.map(({ label, icon: Icon }) => (
            <button key={label} className={`nav-item ${active === label ? 'selected' : ''}`} onClick={() => setActive(label)}>
              <Icon size={18} /><span>{label}</span>
              {label === 'Connected devices' && <em>{devices.length}</em>}
            </button>
          ))}
        </nav>
        <div className="sidebar-bottom">
          <div className="safe-card"><ShieldCheck size={18} /><b>Safety first</b><p>Device changes require your review and confirmation.</p></div>
          <div className="version">MIFASK Android Cleaner <span>v1.0.0 · Preview</span></div>
        </div>
      </aside>

      <main className="main-area">
        <header className="topbar">
          <div className="crumb">Workspace <span>/</span> <b>{active}</b></div>
          <div className="top-actions">
            <span className="offline-pill"><span /> Local-first mode</span>
            <button className="icon-button" title="Toggle theme" aria-label="Toggle theme" onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}>
              {theme === 'dark' ? <Sun size={18} /> : <Moon size={18} />}
            </button>
            <div className="avatar">M</div>
          </div>
        </header>

        <section className="content">
          {deviceNotice && <div className="device-connected-toast" role="status" aria-live="polite"><CheckCircle2 size={18}/><span><b>Device connected</b>{deviceNotice}</span><button onClick={() => setDeviceNotice('')} aria-label="Dismiss device notification">×</button></div>}
          <div className="page-heading">
            <div><div className="eyebrow">DEVICE MANAGEMENT PLATFORM</div><h1>{active}</h1><p>Inspect your Android devices and understand what is installed.</p></div>
            <button className="primary-button" onClick={() => void refresh()} disabled={busy}>
              <RefreshCw size={16} className={busy ? 'spin' : ''} />{busy ? 'Scanning…' : 'Scan devices'}
            </button>
          </div>

          {error && <div className="notice"><CircleHelp size={18} /><div><b>ADB connection needs attention</b><p>{error}</p><small>Install Android Platform Tools, connect a phone by USB, enable USB debugging and approve this computer.</small></div></div>}

          {(active === 'Dashboard' || active === 'Connected devices') && (
            <section className="health-panel">
              <div className="section-row">
                <div><h2>Device Health &amp; Diagnostics</h2><p>Read-only battery, Android version and storage information from the selected phone.</p></div>
                <div className="inventory-actions">
                  {connected.length > 1 && <select className="device-picker" aria-label="Choose device for diagnostics" value={selectedDevice?.serial ?? ''} onChange={e => setSelectedSerial(e.target.value)}><option value="" disabled>Select device</option>{connected.map(device => <option key={device.serial} value={device.serial}>{device.model || device.serial} · {device.serial}</option>)}</select>}
                  <button className="subtle-button" onClick={exportHealthReport} disabled={!health}>Export report</button><button className="primary-button" onClick={() => void loadHealth()} disabled={healthBusy || !selectedDevice}>
                    <RefreshCw size={15} className={healthBusy ? 'spin' : ''} />{healthBusy ? 'Checking…' : 'Run diagnostics'}
                  </button>
                </div>
              </div>
              {!health ? (
                <div className="health-empty"><Smartphone size={19}/><span>{selectedDevice ? 'Run diagnostics to inspect this device.' : 'Connect and authorise a phone to view device health.'}</span></div>
              ) : (
                <>
                  <div className="health-device-line"><b>{health.manufacturer || ''} {health.model || 'Android device'}</b><span>Android {health.androidVersion || 'Unknown'}{health.oneUiVersion ? ` · One UI ${health.oneUiVersion}` : ''} · {health.deviceSerial}</span></div>
                  <div className="health-metrics">
                    <div><span className="health-icon"><Activity size={17}/></span><small>Battery level</small><strong>{health.batteryLevel == null ? '—' : `${health.batteryLevel}%`}</strong><em>{health.batteryStatus || 'Status unavailable'}</em></div>
                    <div><span className="health-icon"><Activity size={17}/></span><small>Battery temperature</small><strong>{health.batteryTemperatureC == null ? '—' : `${health.batteryTemperatureC.toFixed(1)}°C`}</strong><em>Device-reported reading</em></div>
                    <div><span className="health-icon"><HardDrive size={17}/></span><small>Storage free</small><strong>{health.storageFreeGb == null ? '—' : `${health.storageFreeGb.toFixed(1)} GB`}</strong><em>{health.storageTotalGb == null ? 'Total unavailable' : `of ${health.storageTotalGb.toFixed(1)} GB total`}</em></div>
                    <div><span className="health-icon"><ShieldCheck size={17}/></span><small>Security patch</small><strong className="patch-value">{health.securityPatch || 'Unknown'}</strong><em>Reported by Android</em></div>
                  </div>
                  {health.storageTotalGb != null && health.storageFreeGb != null && health.storageTotalGb > 0 && (
                    <div className="storage-usage">
                      <div><b>Storage usage</b><span>{(health.storageUsedPercent ?? ((health.storageTotalGb - health.storageFreeGb) / health.storageTotalGb) * 100).toFixed(1)}% used</span></div>
                      <div className="storage-track"><span style={{ width: `${Math.max(0, Math.min(100, health.storageUsedPercent ?? ((health.storageTotalGb - health.storageFreeGb) / health.storageTotalGb) * 100))}%` }} /></div>
                    </div>
                  )}
                  <p className="health-footnote">Diagnostics are read-only. Battery temperature and storage figures are reported by Android and may vary by device. Last scan: {new Date(Number(health.scannedAt) * 1000).toLocaleString()}.</p>
                </>
              )}
            </section>
          )}



          {active === 'Storage manager' && (
            <section className="device-tools-panel">
              <div className="section-row"><div><h2>Storage analysis &amp; cache cleaning</h2><p>Inspect Android storage and request a safe system-managed cache trim.</p></div>
                {connected.length > 1 && <select className="device-picker" aria-label="Choose Android device" value={selectedDevice?.serial ?? ''} onChange={e => { setSelectedSerial(e.target.value); setStorageReport(null); }}><option value="" disabled>Select device</option>{connected.map(device => <option key={device.serial} value={device.serial}>{device.model || device.serial}</option>)}</select>}
              </div>
              {connected.length === 0 ? <div className="empty-state"><HardDrive size={24}/><h3>No authorised device</h3><p>Connect and authorise an Android phone to inspect storage.</p></div> : <>
                <div className="device-tool-card"><div className="device-tool-heading"><HardDrive size={20}/><div><b>Storage usage</b><p>Read-only report from Android. Available mounts depend on the device and Android version.</p></div></div>
                  <button className="primary-button" disabled={storageBusy} onClick={() => void runStorageScan()}><RefreshCw size={14} className={storageBusy ? 'spin' : ''}/> {storageBusy ? 'Analysing…' : 'Analyse storage'}</button>
                  {storageReport && <div className="storage-volume-list">{storageReport.volumes.map((v,i)=><article className="storage-volume" key={v.mountPoint + i}><div><b>{v.mountPoint}</b><span>{v.usedGb.toFixed(2)} GB used of {v.totalGb.toFixed(2)} GB · {v.availableGb.toFixed(2)} GB free</span></div><div className="storage-meter"><i style={{width:`${v.usedPercent}%`}}/></div><small>{v.usedPercent.toFixed(1)}% used</small></article>)}</div>}
                </div>
                <div className="device-tool-card"><div className="device-tool-heading"><Trash2 size={20}/><div><b>System-managed app cache trim</b><p>Ask Android's package manager to trim eligible app caches. This is not a manual file deletion tool.</p></div></div>
                  <button className="subtle-button" disabled={storageBusy} onClick={() => void runCacheTrim()}><Trash2 size={14}/> Request safe cache trim (512 MB target)</button>
                  <p className="inventory-footnote">Android decides what cache files are eligible. This does not clear app data, sign-in information, photos, videos, downloads or documents. The amount reclaimed is not guaranteed.</p>
                </div>
              </>}

                <div className="device-tool-card">
                  <div className="device-tool-heading"><HardDrive size={20}/><div><b>Advanced storage inspection</b><p>Analyse shared storage categories, large files, possible duplicates and temporary downloads.</p></div></div>
                  <div className="inventory-actions">
                    <button className="primary-button" disabled={advancedStorageBusy} onClick={() => void runAdvancedStorageScan()}><RefreshCw size={14} className={advancedStorageBusy ? 'spin' : ''}/>{advancedStorageBusy ? 'Scanning…' : 'Scan shared storage'}</button>
                    <button className="subtle-button" disabled={!advancedStorage} onClick={exportAdvancedStorageReport}><Download size={14}/> Export report (JSON)</button>
                  </div>
                  {advancedStorage && <>
                    <p className="inventory-footnote">Scanned {advancedStorage.scannedFiles.toLocaleString()} files · {advancedStorage.scannedAt}. Scope: shared storage only; Android permissions and OEM restrictions may hide some locations.</p>
                    <h3>Storage by category</h3>
                    <div className="storage-category-grid">{advancedStorage.categories.map(category=><div className="storage-category" key={category.name}><b>{category.name}</b><strong>{category.sizeMb >= 1024 ? (category.sizeMb/1024).toFixed(2)+' GB' : category.sizeMb.toFixed(1)+' MB'}</strong><small>{category.files.toLocaleString()} files</small></div>)}</div>
                    <h3>Large files (100 MB or more)</h3>
                    {advancedStorage.largeFiles.length ? <div className="storage-file-list">{advancedStorage.largeFiles.map(file=><div key={file.path}><code>{file.path}</code><b>{file.sizeMb.toFixed(1)} MB</b></div>)}</div> : <p className="inventory-footnote">No files above 100 MB were found in the scanned locations.</p>}
                    <h3>Verified duplicate files (SHA-256)</h3>
                    {advancedStorage.duplicateGroups.length ? <div className="storage-file-list">{advancedStorage.duplicateGroups.map((group,i)=><div key={i}><span>{group.paths.length} files · {group.sizeMb.toFixed(1)} MB each</span><small>{group.paths.join(' · ')}</small><span className="storage-unverified">SHA-256 verified</span></div>)}</div> : <p className="inventory-footnote">No same-size file groups found.</p>}
                    <h3>Temporary downloads — preview before cleanup</h3>
                    {advancedStorage.tempCandidates.length ? <>
                      <p className="inventory-footnote">Only .tmp, .temp, .part and .download files directly under Downloads are eligible. Review each path before selecting.</p>
                      <div className="storage-file-list">{advancedStorage.tempCandidates.map(file=><label key={file.path}><input type="checkbox" checked={selectedTempPaths.includes(file.path)} onChange={e=>setSelectedTempPaths(old=>e.target.checked?[...old,file.path]:old.filter(path=>path!==file.path))}/><code>{file.path}</code><b>{file.sizeMb.toFixed(1)} MB</b></label>)}</div>
                      <button className="subtle-button" disabled={advancedStorageBusy || selectedTempPaths.length===0} onClick={()=>void runTempCleanup()}><Trash2 size={14}/> Clean selected ({selectedTempPaths.length})</button>
                    </> : <p className="inventory-footnote">No eligible temporary download files were found.</p>}
                  </>}
                </div>
              {storageMessage && <div className="backup-feedback" role="status">{storageMessage}</div>}
            </section>
          )}

          {active === 'Device tools' && (
            <section className="device-tools-panel">
              <div className="section-row">
                <div><h2>Device modes &amp; diagnostics</h2><p>Controlled reboot options and read-only Fastboot detection.</p></div>
                {connected.length > 1 && <select className="device-picker" aria-label="Choose Android device" value={selectedDevice?.serial ?? ''} onChange={e => setSelectedSerial(e.target.value)}><option value="" disabled>Select device</option>{connected.map(device => <option key={device.serial} value={device.serial}>{device.model || device.serial}</option>)}</select>}
              </div>
              <div className="device-tool-card">
                <div className="device-tool-heading"><Power size={20}/><div><b>Restart device</b><p>Choose a standard Android restart destination. Each action requires confirmation.</p></div></div>
                {connected.length === 0 ? <p className="inventory-footnote">No authorised Android device detected. Connect and approve USB debugging first.</p> : <>
                  <div className="device-tool-actions">
                    <button className="subtle-button" disabled={deviceToolBusy} onClick={() => void requestDeviceReboot('system')}>Restart Android</button>
                    <button className="subtle-button" disabled={deviceToolBusy} onClick={() => void requestDeviceReboot('recovery')}>Enter Recovery</button>
                    <button className="subtle-button" disabled={deviceToolBusy} onClick={() => void requestDeviceReboot('bootloader')}>Enter Bootloader</button>
                  </div>
                  <p className="inventory-footnote">Entering recovery or bootloader does not itself unlock the bootloader, wipe data, or install firmware. Menu availability varies by manufacturer and model.</p>
                </>}
              </div>
              <div className="device-tool-card">
                <div className="device-tool-heading"><Terminal size={20}/><div><b>Fastboot device detection</b><p>Check whether Android Platform Tools can see a device already in Fastboot mode. This check makes no device changes.</p></div></div>
                <button className="primary-button" disabled={deviceToolBusy} onClick={() => void refreshFastboot()}><RefreshCw size={14} className={deviceToolBusy ? 'spin' : ''}/> {deviceToolBusy ? 'Checking…' : 'Scan Fastboot devices'}</button>
                {fastbootState && <div className="fastboot-results"><b>{fastbootState.available ? `${fastbootState.serials.length} Fastboot device(s) detected` : 'Fastboot unavailable'}</b>{fastbootState.serials.map(serial => <code key={serial}>{serial}</code>)}<p>{fastbootState.message}</p></div>}
              </div>
              {deviceToolMessage && <div className="backup-feedback" role="status">{deviceToolMessage}</div>}
              <div className="safety-explainer"><ShieldCheck size={20}/><div><b>Safety boundary</b><p>This first phase does not unlock bootloaders, erase data, change partitions, flash firmware or install custom ROMs. Firmware tools will be added only with verified device compatibility and recovery safeguards.</p></div></div>
            </section>
          )}

          {active === 'Settings' && <section className="backup-panel"><h2>Android Debug Bridge (ADB)</h2><p>Enter the full path to adb.exe. MIFASK validates the executable before saving.</p><label htmlFor="adb-path">ADB executable path</label><input id="adb-path" className="adb-path-input" value={adbPath} onChange={e => setAdbPath(e.target.value)} placeholder="C:\\platform-tools\\adb.exe"/><div className="inventory-actions"><button className="primary-button" onClick={async () => { try { const result = await configureAdbPath(adbPath); localStorage.setItem('mifask-adb-path',adbPath.trim()); setAdbPathMessage('ADB configured: '+result); await refresh(); } catch(e) { setAdbPathMessage(String(e)); } }}>Save and test ADB</button><button className="subtle-button" onClick={async () => { setAdbPath(''); localStorage.removeItem('mifask-adb-path'); await configureAdbPath(''); await refresh(); setAdbPathMessage('Automatic detection enabled.'); }}>Automatic detection</button></div>{adbPathMessage && <p>{adbPathMessage}</p>}<p className="inventory-footnote">Try C:\\platform-tools\\adb.exe on this PC.</p></section>}

          {active === 'Privacy & permissions' && (
            <section className="backup-panel">
              <div className="section-row"><div><h2>Privacy &amp; permissions</h2><p>Review what MIFASK stores, what it connects to and which device actions it can request.</p></div></div>
              <div className="backup-notice"><ShieldCheck size={19}/><div><b>Local-first operation</b><p>Device discovery, app inventory, device health, storage scans and supported package actions run through the local ADB executable on your PC. MIFASK does not need an account or cloud service for these operations.</p></div></div>
              <div className="diagnostic-grid">
                <article><b>Local data stored</b><strong>On this PC</strong><small>Theme, ADB path, activity and device health history, maintenance schedule, last maintenance date, reviewed/disabled package tracking, UAD-ng database cache, backup history and retention preference are stored in application local storage.</small></article>
                <article><b>External network requests</b><strong>UAD-ng only</strong><small>When loading debloat recommendations, MIFASK requests the public UAD-ng package list from GitHub raw/API or jsDelivr and may cache the validated list locally. Device serials and inventory are not included in those requests.</small></article>
                <article><b>Telemetry & accounts</b><strong>Not implemented</strong><small>The inspected application code contains no analytics, advertising SDK, sign-in or telemetry integration. This statement applies to the current app code and dependencies reviewed for this phase.</small></article>
                <article><b>ADB permissions</b><strong>USB debugging consent</strong><small>Android requires the user to authorise this computer. MIFASK requests only the ADB commands used by the selected feature; Android may deny access to protected app data and system areas.</small></article>
                <article><b>Device changes</b><strong>Feature-specific</strong><small>App disable/restore, cache trimming, temporary-file cleanup and reboot actions can change device state. Use their individual confirmations and review package classifications before proceeding.</small></article>
                <article><b>Backup privacy</b><strong>Unencrypted JSON</strong><small>Backup files may contain device identifiers, installed package names and local activity details. SHA-256 checks integrity; it does not encrypt the file. Protect exported files yourself.</small></article>
              </div>
              <div className="backup-notice"><div><b>Permission boundary</b><p>The current Tauri configuration exposes the app's registered Rust commands through the application IPC bridge and applies a Content Security Policy limiting network destinations. No additional OS permission or capability plugin was found in the reviewed configuration. This is a code/configuration review, not a third-party penetration test.</p></div></div>
              <div className="backup-notice"><div><b>Clear local MIFASK data</b><p>Removes locally stored preferences, activity and health history, maintenance schedule, cached UAD data, package tracking and backup history. It does not remove Android apps, alter your phone, or delete backup files exported outside the app.</p><button className="subtle-button" onClick={clearLocalPrivacyData}><Trash2 size={15}/> Clear local MIFASK data</button></div></div>
              <p className="inventory-footnote">Privacy audit scope: application source, Tauri configuration, frontend storage and network call sites. Re-audit after adding integrations or new permissions.</p>
            </section>
          )}

          {active === 'Backup & restore' && (
            <section className="backup-panel">
              <div className="section-row"><div><h2>Local settings backup</h2><p>Protect your MIFASK app preferences and activity history.</p></div></div>
              <div className="backup-notice"><ShieldCheck size={19}/><div><b>Safe, limited backup</b><p>MIFASK backups include app settings, activity history and device inventory metadata. APK export is attempted only where Android grants ADB read access; many production devices deny access to /data/app, and this app will not use root or bypasses. Private app data and full-device images are not available through ordinary ADB backup on modern Android.</p></div></div>
              <div className="backup-actions">
                <article className="backup-card"><span className="backup-icon"><Database size={22}/></span><h3>Full MIFASK backup</h3><p>Export settings, activity history, device inventory metadata and tracked package state in one SHA-256 verified JSON backup.</p><button className="primary-button" onClick={()=>void exportFullBackup()}><Download size={15}/> Create full backup</button><button className="subtle-button" onClick={()=>backupInputRef.current?.click()}><Upload size={15}/> Restore full backup</button></article>
                <article className="backup-card"><span className="backup-icon"><Database size={22}/></span><h3>Device inventory snapshot</h3><p>Save the current package inventory, basic device metadata and MIFASK-tracked disabled packages. This is not a full phone backup.</p><button className="primary-button" onClick={exportDeviceSnapshot} disabled={!inventory}><Download size={15}/> Export device snapshot</button></article>
                <article className="backup-card"><span className="backup-icon"><FileJson size={22}/></span><h3>Create backup</h3><p>Download a JSON file containing your current theme preference and up to 100 recent activity records.</p><button className="primary-button" onClick={exportSettingsBackup}><Download size={15}/> Export backup</button></article>
                <article className="backup-card"><span className="backup-icon"><Upload size={22}/></span><h3>Restore backup</h3><p>Choose a MIFASK backup file. The contents are validated and you must confirm before existing local history is replaced.</p><input ref={backupInputRef} type="file" accept="application/json,.json" hidden onChange={e => void restoreFullBackup(e.target.files?.[0])}/><button className="subtle-button" onClick={() => backupInputRef.current?.click()}><Upload size={15}/> Choose backup file</button></article>
              </div>
              {backupIntegrity && <div className="backup-feedback" role="status">{backupIntegrity}</div>}
              {restorePreview && <div className="backup-notice"><ShieldCheck size={19}/><div><b>Restore preview — {restorePreview.fileName}</b><p>Checksum verified: {restorePreview.checksum.slice(0, 16)}…</p><p>Theme: {restorePreview.theme}. Activity records: {restorePreview.activityCount}. Inventory entries: {restorePreview.appCount}. Device: {restorePreview.deviceSerial || 'No device snapshot'}.</p><p>Confirming replaces local MIFASK settings and metadata only. It does not modify the connected Android device.</p><div className="backup-actions"><button className="primary-button" onClick={confirmRestoreBackup}>Confirm restore</button><button className="subtle-button" onClick={()=>setRestorePreview(null)}>Cancel</button></div></div></div>}
              <div className="backup-notice"><div><b>Backup history & retention</b><p>History stores metadata only. Backup files remain in the folder where you saved them; trimming this list never deletes those files.</p><label>Keep recent backup records <select value={backupRetention} onChange={e=>changeBackupRetention(Number(e.target.value))}><option value={5}>5 records</option><option value={10}>10 records</option><option value={20}>20 records</option></select></label><button className="subtle-button" onClick={clearBackupHistory} disabled={!backupHistory.length}>Clear history</button></div></div>
              {backupHistory.length > 0 && <div className="backup-history"><h3>Recent backups</h3>{backupHistory.map(item=><div className="backup-history-row" key={item.id}><div><b>{item.fileName}</b><p>{new Date(item.createdAt).toLocaleString()} · {(item.sizeBytes/1024).toFixed(1)} KB · {item.scope}</p><small>SHA-256: {item.checksum.slice(0,24)}…</small></div></div>)}</div>}{backupMessage && <div className="backup-feedback" role="status">{backupMessage}</div>}
              <p className="inventory-footnote">Backup files are not encrypted; SHA-256 detects accidental or unauthorised changes but does not provide confidentiality. Store them privately. Full phone or private app-data restoration is not supported.</p>
            </section>
          )}


          {active === 'Health monitoring' && (
            <section className="device-tools-panel">
              <div className="section-row"><div><h2>Device health monitoring</h2><p>Collect local, read-only health snapshots for the selected authorised Android device.</p></div><div className="inventory-actions"><select className="device-picker" aria-label="Monitoring interval" value={monitorInterval} onChange={e => setMonitorInterval(Number(e.target.value))}><option value={30}>Every 30 seconds</option><option value={60}>Every 1 minute</option><option value={300}>Every 5 minutes</option></select><button className={monitoringEnabled ? 'subtle-button' : 'primary-button'} disabled={!selectedDevice || healthBusy} onClick={() => setMonitoringEnabled(value => !value)}>{monitoringEnabled ? 'Stop monitoring' : 'Start monitoring'}</button></div></div>
              <div className="backup-notice"><Activity size={18}/><div><b>{monitoringEnabled ? 'Monitoring active' : 'Monitoring stopped'}</b><p>{selectedDevice ? 'Target: ' + (selectedDevice.model || selectedDevice.serial) + '. Sampling runs only while monitoring is enabled and the device remains connected.' : 'Connect and authorise a phone before starting monitoring.'} Monitoring uses ADB snapshots; it is not a continuous hardware sensor or benchmark.</p></div></div>
              <div className="diagnostic-grid"><article><b>Latest battery</b><strong>{health?.batteryLevel == null ? '—' : health.batteryLevel + '%'}</strong><small>{health?.batteryStatus || 'No reading yet'}</small></article><article><b>Battery temperature</b><strong>{health?.batteryTemperatureC == null ? '—' : health.batteryTemperatureC.toFixed(1) + ' °C'}</strong><small>Device-reported value</small></article><article><b>Storage used</b><strong>{health?.storageUsedPercent == null ? '—' : health.storageUsedPercent.toFixed(1) + '%'}</strong><small>{health?.storageFreeGb == null ? 'Free space unavailable' : health.storageFreeGb.toFixed(1) + ' GB free'}</small></article><article><b>Saved samples</b><strong>{healthHistory.length}</strong><small>Up to 100 recent local samples across devices</small></article></div>
              <div className="section-row"><div><h3>Monitoring history</h3><p>Stored locally on this PC. No telemetry upload.</p></div><div className="inventory-actions"><button className="subtle-button" onClick={exportHealthHistory} disabled={!healthHistory.length}><Download size={14}/> Export CSV</button><button className="subtle-button" onClick={clearHealthHistory} disabled={!healthHistory.length}><Trash2 size={14}/> Clear history</button></div></div>
              {healthHistory.length ? <div className="activity-list">{healthHistory.filter(item => !selectedDevice || item.deviceSerial === selectedDevice.serial).slice(0, 30).map((item,index) => <article className="activity-row" key={item.deviceSerial + item.scannedAt + index}><div><b>{item.model || item.deviceSerial}</b><small>{new Date(Number(item.scannedAt) * 1000).toLocaleString()} · Battery {item.batteryLevel == null ? '—' : item.batteryLevel + '%'} · {item.batteryStatus || 'status unknown'}</small></div><span>{item.storageUsedPercent == null ? 'Storage —' : item.storageUsedPercent.toFixed(1) + '% used'}{item.batteryTemperatureC == null ? '' : ' · ' + item.batteryTemperatureC.toFixed(1) + ' °C'}</span></article>)}</div> : <div className="health-empty"><Activity size={18}/><span>No health samples saved yet. Run diagnostics or start monitoring.</span></div>}
              <p className="inventory-footnote">Readings depend on what Android and the device manufacturer expose over ADB. This feature does not measure CPU/GPU benchmark performance, battery capacity/health percentage, or diagnose hardware faults.</p>
            </section>
          )}
          {active === 'Maintenance planner' && (
            <section className="device-tools-panel">
              <div className="section-row"><div><h2>Maintenance planner</h2><p>Run a guided, local maintenance review. Checks are read-only and never disable apps, delete files, trim caches or reboot your phone.</p></div></div>
              <div className="backup-notice"><CalendarClock size={19}/><div><b>{lastMaintenanceAt ? 'Last completed: ' + new Date(lastMaintenanceAt).toLocaleString() : 'No maintenance check recorded'}</b><p>{lastMaintenanceAt ? 'Next reminder is due ' + (Date.now() >= lastMaintenanceAt + maintenanceIntervalDays * 86400000 ? 'now.' : 'in ' + Math.ceil((lastMaintenanceAt + maintenanceIntervalDays * 86400000 - Date.now()) / 86400000) + ' day(s).') : 'Run your first check to start the maintenance reminder schedule.'} Reminders are shown inside the app; they do not run while the app is closed.</p></div></div>
              <div className="diagnostic-grid">
                <article><b>Reminder interval</b><strong><select className="device-picker" value={maintenanceIntervalDays} onChange={event => { const value = Number(event.target.value); setMaintenanceIntervalDays(value); localStorage.setItem('mifask-maintenance-interval-days', String(value)); }}><option value={7}>Every 7 days</option><option value={14}>Every 14 days</option><option value={30}>Every 30 days</option></select></strong><small>Local reminder preference</small></article>
                <article><b>ADB connectivity</b><strong>Included</strong><small>Checks whether authorised devices are detected</small></article>
                <article><b>Device health</b><strong>{selectedSerial ? 'Included' : 'Awaiting device selection'}</strong><small>Battery, OS patch and storage details when a device is selected</small></article>
                <article><b>Storage summary</b><strong>Read-only</strong><small>Collects available storage metrics; does not remove files</small></article>
              </div>
              <div className="backup-actions"><article className="backup-card"><span className="backup-icon"><ShieldCheck size={22}/></span><h3>Run maintenance check</h3><p>Check ADB connectivity and, when a selected authorised device is available, refresh its health and storage summaries.</p><button className="primary-button" onClick={() => void runMaintenanceCheck()} disabled={maintenanceBusy}>{maintenanceBusy ? 'Checking…' : 'Run safe maintenance check'}</button></article></div>
              {maintenanceMessage && <div className="backup-feedback" role="status">{maintenanceMessage}</div>}
              <p className="inventory-footnote">This is an in-app planner, not a Windows background service. No scheduled work runs while MIFASK is closed. Destructive maintenance remains separate and requires its own explicit action and confirmation.</p>
            </section>
          )}
          {active === 'Diagnostics & reports' && (
            <section className="device-tools-panel">
              <div className="section-row"><div><h2>Diagnostics &amp; reports</h2><p>Review what has been scanned and export a local diagnostic snapshot.</p></div>
                <button className="primary-button" onClick={exportDiagnosticsReport}><Download size={14}/> Export diagnostics (JSON)</button>
              </div>
              <div className="diagnostic-grid">
                <article><b>ADB availability</b><strong>{scan?.adbAvailable ? 'Available' : 'Not confirmed'}</strong><small>{scan?.message ?? 'Run a device scan to check Android Platform Tools.'}</small></article>
                <article><b>Connected devices</b><strong>{devices.length}</strong><small>Authorised or detected devices in the current session</small></article>
                <article><b>App inventory</b><strong>{inventory ? inventory.apps.length + ' packages' : 'Not scanned'}</strong><small>{inventory ? 'Last scan: ' + inventory.scannedAt : 'Scan installed apps to populate this report.'}</small></article>
                <article><b>Device health</b><strong>{health ? 'Collected' : 'Not scanned'}</strong><small>{health ? 'Battery, OS and storage details where Android exposes them.' : 'Run the device health scan from the dashboard.'}</small></article>
                <article><b>UAD-ng intelligence</b><strong>{debloatDatabaseSource ? 'Available' : 'Not loaded'}</strong><small>{debloatDatabaseSource ? debloatDatabaseSize.toLocaleString() + ' database entries · ' + debloatDatabaseSource : 'Load debloat recommendations to include this data.'}</small></article>
                <article><b>Storage analysis</b><strong>{advancedStorage ? advancedStorage.scannedFiles.toLocaleString() + ' files' : storageReport ? 'Basic scan complete' : 'Not scanned'}</strong><small>Only already collected storage results are included in the report.</small></article>
              </div>
              <div className="device-tool-card"><div className="device-tool-heading"><ShieldCheck size={20}/><div><b>Privacy and diagnostic scope</b><p>The report is generated locally on this PC. It includes device metadata, scan summaries and recent app activity. It does not upload the report or include file contents, private app data, passwords or personal documents.</p></div></div></div>
            </section>
          )}
          {active === 'Activity history' && (
            <section className="activity-panel">
              <div className="section-row">
                <div><h2>Local activity history</h2><p>Recent scans, package actions and diagnostics recorded locally on this computer.</p></div>
                <div className="inventory-actions">
                  <button className="subtle-button" onClick={() => {
                    const rows = [['Time','Action','Details','Status'], ...activity.map(item => [new Date(item.timestamp).toISOString(), item.action, item.detail, item.status])];
                    const csv = rows.map(row => row.map(value => `"${String(value).replace(/"/g, '""')}"`).join(',')).join('\\r\\n');
                    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8;' }));
                    const anchor = document.createElement('a'); anchor.href = url; anchor.download = 'mifask-activity-history.csv'; anchor.click(); URL.revokeObjectURL(url);
                  }} disabled={activity.length === 0}><Download size={14}/> Export history</button>
                  <button className="subtle-button" onClick={() => { if (window.confirm('Clear the activity history saved on this computer?')) setActivity([]); }} disabled={activity.length === 0}><Trash2 size={14}/> Clear history</button>
                </div>
              </div>
              {activity.length === 0 ? (
                <div className="empty-state"><div className="empty-icon"><History size={24}/></div><h3>No activity recorded yet</h3><p>Device scans, app inventory scans and diagnostics will appear here.</p></div>
              ) : (
                <div className="activity-list">{activity.map(item => (
                  <article className="activity-row" key={item.id}>
                    <span className={`activity-status ${item.status}`}/>
                    <div className="activity-copy"><b>{item.action}</b><p>{item.detail}</p></div>
                    <time dateTime={new Date(item.timestamp).toISOString()}>{new Date(item.timestamp).toLocaleString()}</time>
                  </article>
                ))}</div>
              )}
              <p className="inventory-footnote">History is stored in this browser's local storage, limited to the latest 100 events, and can be cleared at any time.</p>
            </section>
          )}

          {active === 'App manager' && (
            <div className="inventory-panel">
              <div className="section-row">
                <div><h2>Installed application inventory</h2><p>Read-only package metadata from the selected authorised device.</p></div>
                <div className="inventory-actions">
                  {connected.length > 1 && <select className="device-picker" aria-label="Choose Android device" value={selectedDevice?.serial ?? ''} onChange={e => { setSelectedSerial(e.target.value); setInventory(null); }}><option value="" disabled>Select device</option>{connected.map(device => <option key={device.serial} value={device.serial}>{device.model || device.serial} · {device.serial}</option>)}</select>}
                  <button className="subtle-button" onClick={() => setActive('Debloat recommendations')} disabled={!inventory}>Open Safety Centre</button>
                  <button className="primary-button" onClick={() => void loadApps()} disabled={appsBusy || connected.length === 0}>
                    <RefreshCw size={15} className={appsBusy ? 'spin' : ''} />{appsBusy ? 'Scanning apps…' : 'Scan installed apps'}
                  </button>
                </div>
              </div>
              {connected.length === 0 ? <div className="empty-state"><div className="empty-icon"><Smartphone size={25}/></div><h3>No authorised device</h3><p>Connect and authorise an Android phone, then return here to scan its installed packages.</p></div> : null}
              {inventory && (
                <>
                  <div className="inventory-summary">
                    <span><b>{inventory.apps.length}</b> packages found</span>
                    <span><b>{inventory.apps.filter(a => a.category === 'user').length}</b> user apps</span>
                    <span><b>{inventory.apps.filter(a => a.category === 'system').length}</b> system apps</span>
                    <span><b>{inventory.apps.filter(a => a.category === 'unknown').length}</b> unclassified</span>
                  </div>
                  <div className="inventory-controls">
                    <input aria-label="Search packages" placeholder="Search package name…" value={appSearch} onChange={e => setAppSearch(e.target.value)} />
                    <select aria-label="Filter app category" value={appFilter} onChange={e => setAppFilter(e.target.value as typeof appFilter)}>
                      <option value="all">All categories</option><option value="user">User apps</option><option value="system">System apps</option><option value="unknown">Unknown</option>
                    </select>
                  </div>
                  <div className="inventory-actions batch-app-actions">
                    <span>{selectedBulkPackages.length} selected (max 10)</span>
                    <button className="subtle-button" disabled={packageOperationBusy !== '' || selectedBulkPackages.length===0} onClick={()=>void runBulkPackageAction(false)}>Disable selected (Recommended only)</button>
                    <button className="subtle-button" disabled={packageOperationBusy !== '' || selectedBulkPackages.length===0} onClick={()=>void runBulkPackageAction(true)}>Restore selected</button>
                    <button className="subtle-button" disabled={selectedBulkPackages.length===0} onClick={()=>setSelectedBulkPackages([])}>Clear selection</button>
                  </div><div className="inventory-table-wrap">
                    <table className="inventory-table">
                      <thead><tr><th>Package</th><th>Category</th><th>Version code</th><th>Installer</th><th>Review</th></tr></thead>
                      <tbody>{visibleApps.map(app => <tr key={app.packageName}>
                        <td><label className="app-select-cell"><input type="checkbox" checked={selectedBulkPackages.includes(app.packageName)} disabled={app.category !== 'user' || (selectedBulkPackages.length>=10 && !selectedBulkPackages.includes(app.packageName))} onChange={e=>setSelectedBulkPackages(old=>e.target.checked?[...old,app.packageName]:old.filter(name=>name!==app.packageName))}/><span><b>{app.packageName}</b><small>{app.apkPath ?? 'APK path not reported'}</small></span></label></td>
                        <td><span className={`category-tag ${app.category}`}>{app.category}</span></td>
                        <td>{app.versionCode ?? '—'}</td><td>{app.installer ?? 'Unknown'}</td><td><button className="subtle-button" onClick={async () => { try { const message = await openAndroidAppSettings(selectedDevice!.serial, app.packageName); setAppSettingsMessage(message); recordActivity('Opened Android app settings', app.packageName, 'info'); } catch (e) { setAppSettingsMessage(String(e)); } }}>Open settings</button></td>
                      </tr>)}</tbody>
                    </table>
                    {visibleApps.length === 0 && <p className="inventory-empty">No packages match this search and filter.</p>}
                  </div>
                  {appSettingsMessage && <p className="backup-feedback" role="status">{appSettingsMessage}</p>}<p className="inventory-footnote">Classification is based on the reported APK path, not a safety verdict. This screen does not disable, uninstall or modify apps.</p>
                </>
              )}
            </div>
          )}
          {active === 'Debloat recommendations' && (
            <div className="safety-centre">
              <div className="section-row">
                <div><h2>Application Intelligence &amp; Safety Centre</h2><p>Evidence-based visibility into installed packages. No automatic blocking, disabling or removal.</p></div>
                <div className="inventory-actions">
                  {connected.length > 1 && <select className="device-picker" aria-label="Choose Android device" value={selectedDevice?.serial ?? ''} onChange={e => { setSelectedSerial(e.target.value); setInventory(null); }}><option value="" disabled>Select device</option>{connected.map(device => <option key={device.serial} value={device.serial}>{device.model || device.serial} · {device.serial}</option>)}</select>}
                  <button className="subtle-button" onClick={exportInventoryReport} disabled={!inventory}>Export CSV report</button>
                  <button className="primary-button" onClick={() => void loadApps()} disabled={appsBusy || connected.length === 0}>
                    <RefreshCw size={15} className={appsBusy ? 'spin' : ''} />{appsBusy ? 'Reviewing…' : 'Refresh analysis'}
                  </button>
                </div>
              </div>
              {!inventory ? (
                <div className="empty-state"><div className="empty-icon"><ShieldCheck size={25}/></div><h3>Scan installed apps to begin</h3><p>The centre needs a current read-only inventory before it can explain package categories and installer metadata.</p></div>
              ) : (
                <>
                  <div className="safety-metrics">
                    <div><small>Total packages</small><b>{allApps.length}</b></div>
                    <div><small>User-installed</small><b>{userApps.length}</b></div>
                    <div><small>System packages</small><b>{systemApps.length}</b></div>
                    <div><small>Installer metadata coverage</small><b>{sourceCoverage}%</b></div>
                  </div>
                  <div className="safety-explainer">
                    <div className="safety-explainer-icon"><ShieldCheck size={20}/></div>
                    <div><b>How to interpret this review</b><p>System/user labels are based on Android's reported APK location. Missing installer information is a visibility gap, not proof that an app is unsafe. Review unfamiliar apps using the phone's own app settings and a trusted source before taking action.</p></div>
                  </div>
                  {health?.manufacturer?.toLowerCase().includes('samsung') && (
                    <div className="samsung-guidance">
                      <div className="section-row"><div><h3>Samsung device profile</h3><p>{health.model || 'Samsung device'} · Android {health.androidVersion || 'unknown'}{health.oneUiVersion ? ` · One UI ${health.oneUiVersion}` : ''} · codename {health.deviceCodename || 'not reported'}</p></div><span className="review-count">Vendor package review</span></div>
                      <p>Samsung vendor packages are identified from the installed package names. This is not a bloatware verdict: One UI, phone, security, update, account and connectivity components can depend on one another. MIFASK will not mark Samsung packages safe to remove based on their prefix.</p>
                      <div className="samsung-package-count"><b>{allApps.filter(app => app.packageName.toLowerCase().startsWith('com.samsung.')).length}</b><span>packages with the com.samsung. prefix in this scan</span></div>
                      <div className="samsung-package-list">{allApps.filter(app => app.packageName.toLowerCase().startsWith('com.samsung.')).slice(0, 40).map(app => <code key={app.packageName}>{app.packageName}</code>)}</div>
                      <small>Package identity is based on this device's live inventory. The prefix alone does not establish whether a component is removable.</small>
                    </div>
                  )}
                  <div className="safety-findings">
                    <h3>Items worth checking</h3>
                    {appsWithoutInstaller.length === 0 ? (
                      <div className="finding-row"><span className="finding-dot good" /><div><b>No missing installer metadata in user apps</b><p>This scan found installer metadata for every user-category package.</p></div></div>
                    ) : (
                      <>
                        <div className="finding-row"><span className="finding-dot review" /><div><b>{appsWithoutInstaller.length} user apps have no installer recorded</b><p>This can happen with preloaded, restored or manually installed apps. It is a prompt to verify the app's origin, not a malware detection.</p></div></div>
                        <div className="finding-package-list">
                          {appsWithoutInstaller.slice(0, 20).map(app => <div key={app.packageName}><code>{app.packageName}</code><span>Origin not reported</span></div>)}
                          {appsWithoutInstaller.length > 20 && <small>Showing first 20 of {appsWithoutInstaller.length} packages.</small>}
                        </div>
                      </>
                    )}
                    <div className="finding-row"><span className="finding-dot info" /><div><b>{systemApps.length} system-category packages</b><p>These are located outside the standard user-app directory. System status alone does not indicate whether a package is safe or needed.</p></div></div>
                  </div>
                  <div className="uad-panel">
                    <div className="section-row"><div><h3>UAD-ng community package intelligence</h3><p>Installed packages matched case-insensitively against the Universal Android Debloater Next Generation list.</p></div>
                      <span className={`uad-source ${debloatDatabaseSource === "online" ? "online" : "cached"}`}>{debloatDatabaseSource === "online" ? "Live database" : debloatDatabaseSource === "cache" ? "Cached database" : "Database unavailable"}</span></div>
                    {debloatMessage && <div className="backup-feedback" role="status">{debloatMessage}</div>}
                    {debloatDatabaseSource && <>
                      <div className="uad-summary"><div><small>Database entries</small><b>{debloatDatabaseSize.toLocaleString()}</b></div><div><small>Matched packages</small><b>{matchedDebloat.length}</b></div><div><small>Recommended</small><b>{debloatCounts.Recommended}</b></div><div><small>Dependency / unsafe holds</small><b>{debloatCounts.protected}</b></div></div>
                      <div className="uad-filters">
                        <button className={debloatFilter === "all" ? "selected" : ""} onClick={() => setDebloatFilter("all")}>All matched ({matchedDebloat.length})</button>
                        <button className={debloatFilter === "Recommended" ? "selected" : ""} onClick={() => setDebloatFilter("Recommended")}>Recommended ({debloatCounts.Recommended})</button>
                        <button className={debloatFilter === "Advanced" ? "selected" : ""} onClick={() => setDebloatFilter("Advanced")}>Advanced ({debloatCounts.Advanced})</button>
                        <button className={debloatFilter === "Expert" ? "selected" : ""} onClick={() => setDebloatFilter("Expert")}>Expert ({debloatCounts.Expert})</button>
                        <button className={debloatFilter === "protected" ? "selected" : ""} onClick={() => setDebloatFilter("protected")}>Protected / hold ({debloatCounts.protected})</button>\n                        <button className={debloatFilter === "unlisted" ? "selected" : ""} onClick={() => setDebloatFilter("unlisted")}>Unlisted ({debloatResults.filter(item => item.status === "unlisted").length})</button>
                      </div>
                      {visibleDebloat.length === 0 ? <p className="inventory-footnote">No packages in this category matched your installed inventory.</p> : <div className="uad-list">
                        {visibleDebloat.slice(0, 80).map(item => <article className="uad-row" key={item.packageName}>
                          <div className="uad-row-head"><b>{item.packageName}</b><span className={`uad-risk ${item.status === "protected" ? "protected" : item.removal.toLowerCase()}`}>{item.status === "protected" ? "Protected / dependency hold" : item.removal}</span></div>
                          <p>{item.description}</p><small>List: {item.list} · Source: {item.source}</small>
                          {item.dependencyWarnings.length > 0 && <div className="uad-warning">{item.dependencyWarnings.join("; ")}</div>}
                          {item.status === "review" && <div className="uad-warning">Review only. This classification is not an instruction to remove the package. MIFASK has not changed your phone.</div>}
                        </article>)}
                        {visibleDebloat.length > 80 && <p className="inventory-footnote">Showing 80 of {visibleDebloat.length} packages.</p>}
                      </div>}
                    </>}
                    <p className="inventory-footnote">Source: UAD-ng. Package matching and dependency checks run locally after downloading the public list. Your installed-app inventory is not uploaded. Unsafe and dependency-linked entries are held from recommendations. No package operation is available in this phase.</p>
                  </div>
                  <div className="debloat-review">
                    <div className="section-row"><div><h3>Safe debloat review queue</h3><p>Review user-installed packages individually. MIFASK does not uninstall, disable or alter apps.</p></div><span className="review-count">{userApps.length - reviewedPackages.filter(name => userApps.some(app => app.packageName === name)).length} to review</span></div>
                    {userApps.length === 0 ? <p className="inventory-footnote">Run an app inventory scan to create a review queue.</p> : <div className="review-app-list">
                      {userApps.map(app => <div className="review-app-row" key={app.packageName}>
                        <div><b>{app.packageName}</b><small>{app.installer ? `Installer: ${app.installer}` : 'Installer not reported'} · {app.versionCode ? `Version ${app.versionCode}` : 'Version unavailable'}</small></div>
                        <div className="review-app-actions">
                          <label><input type="checkbox" checked={reviewedPackages.includes(app.packageName)} onChange={e => setReviewedPackages(previous => e.target.checked ? [...previous, app.packageName] : previous.filter(name => name !== app.packageName))}/> Reviewed</label>
                          {disabledPackages.includes(app.packageName)
                            ? <button className="subtle-button" disabled={packageOperationBusy === app.packageName} onClick={() => void changePackageState(app.packageName, true)}>{packageOperationBusy === app.packageName ? 'Restoring…' : 'Restore app'}</button>
                            : <button className="subtle-button" disabled={packageOperationBusy === app.packageName} onClick={() => void changePackageState(app.packageName, false)}>{packageOperationBusy === app.packageName ? 'Disabling…' : 'Disable temporarily'}</button>}
                        </div>
                      </div>)}
                    </div>}
                    <p className="inventory-footnote">A user-app label does not mean an app is unnecessary. Check its purpose and dependencies in Android Settings before deciding what to keep. System packages are not placed in this queue.</p>
                  </div>
                  <p className="inventory-footnote">Analysis timestamp (UTC epoch seconds): {inventory.scannedAt}. This centre does not upload app lists, classify apps using cloud reputation services, or modify the connected device.</p>
                </>
              )}
            </div>
          )}


          <div className="stats-grid">
            <Stat icon={<Smartphone />} label="Connected devices" value={String(connected.length)} detail={`${devices.length} detected by ADB`} />
            <Stat icon={<AppWindow />} label="Apps scanned" value={inventory ? String(inventory.apps.length) : "—"} detail={inventory ? "Installed packages in latest scan" : "Open App manager to scan packages"} />
            <Stat icon={<ShieldCheck />} label="Safety status" value="Protected" detail="No changes made to your phone" />
            <Stat icon={<HardDrive />} label="Saved snapshots" value="0" detail="No snapshots created yet" />
          </div>

          <div className="section-row"><div><h2>Device connections</h2><p>Phones authorised through Android Debug Bridge.</p></div><button className="text-button" onClick={() => void refresh()}><RefreshCw size={14} /> Refresh</button></div>

          {devices.length === 0 ? (
            <div className="empty-state">
              <div className="empty-icon"><Usb size={27} /></div><h3>No Android device connected</h3>
              <p>Connect your Android phone with a USB cable. Unlock it, enable USB debugging in Developer options, then approve the computer’s RSA prompt.</p>
              <div className="steps"><span><b>01</b> Connect USB</span><span><b>02</b> Authorise PC</span><span><b>03</b> Scan again</span></div>
              {scan?.adbAvailable && <small className="muted">ADB is ready; no authorised device was returned.</small>}
            </div>
          ) : (
            <div className="device-list">
              {devices.map((device) => (
                <div className="device-row" key={device.serial}>
                  <div className="device-icon"><Smartphone /></div>
                  <div className="device-meta"><b>{device.model || device.device || 'Android device'}</b><small>{device.serial} · {device.product || 'Product unknown'}</small></div>
                  <span className={`state ${device.state === 'device' ? 'ok' : 'pending'}`}><i />{device.state}</span>
                  <button className="subtle-button" onClick={() => { setSelectedSerial(device.serial); setActive('App manager'); }}>Inspect apps</button>
                </div>
              ))}
            </div>
          )}

          <div className="section-row lower"><div><h2>Built-in safeguards</h2><p>Protection is active before any package operation is introduced.</p></div></div>
          <div className="safeguard-grid">
            <Info icon={<ShieldCheck />} title="Protected package checks" text="Core Android packages are excluded from routine recommendations." />
            <Info icon={<CheckCircle2 />} title="Review before action" text="No disable or uninstall action runs without explicit approval." />
            <Info icon={<Activity />} title="Action history" text="Operations will be recorded locally for traceability." />
          </div>
          <footer>© 2026 MIFASK · Built for careful Android device management <span>ADB {scan?.adbAvailable ? 'available' : 'not detected'}</span></footer>
        </section>
      </main>
    </div>
  );
}

function Stat({ icon, label, value, detail }: { icon: ReactNode; label: string; value: string; detail: string }) {
  return <div className="stat-card"><div className="stat-top"><span className="stat-icon">{icon}</span><span className="stat-label">{label}</span></div><strong>{value}</strong><small>{detail}</small></div>;
}

function Info({ icon, title, text }: { icon: ReactNode; title: string; text: string }) {
  return <div className="info-card"><span>{icon}</span><div><b>{title}</b><p>{text}</p></div></div>;
}

export default App;
