import type { InstalledApp } from '../types';

const UAD_SOURCES = [
  {
    name: 'GitHub raw',
    url: 'https://raw.githubusercontent.com/Universal-Debloater-Alliance/universal-android-debloater-next-generation/main/resources/assets/uad_lists.json',
    parse: async (response: Response): Promise<unknown> => response.json(),
  },
  {
    name: 'GitHub API',
    url: 'https://api.github.com/repos/Universal-Debloater-Alliance/universal-android-debloater-next-generation/contents/resources/assets/uad_lists.json?ref=main',
    parse: async (response: Response): Promise<unknown> => {
      const file = await response.json() as { encoding?: string; content?: string };
      if (file.encoding !== 'base64' || typeof file.content !== 'string') {
        throw new Error('GitHub API returned an unsupported file format.');
      }
      const binary = atob(file.content.replace(/\s/g, ''));
      const bytes = Uint8Array.from(binary, character => character.charCodeAt(0));
      return JSON.parse(new TextDecoder().decode(bytes));
    },
  },
  {
    name: 'jsDelivr mirror',
    url: 'https://cdn.jsdelivr.net/gh/Universal-Debloater-Alliance/universal-android-debloater-next-generation@main/resources/assets/uad_lists.json',
    parse: async (response: Response): Promise<unknown> => response.json(),
  },
] as const;
const CACHE_KEY = 'mifask-uad-list-cache-v1';
const CACHE_TIME_KEY = 'mifask-uad-list-cache-time-v1';
const MAX_CACHE_AGE_MS = 30 * 24 * 60 * 60 * 1000;
const REQUEST_TIMEOUT_MS = 12000;
export type UadRemoval = 'Recommended' | 'Advanced' | 'Expert' | 'Unsafe' | 'Unlisted';
export type DebloatRecommendation = {
  packageName: string;
  description: string;
  list: string;
  removal: UadRemoval;
  dependencies: string[];
  neededBy: string[];
  dependencyWarnings: string[];
  source: 'UAD-ng' | 'Unlisted';
  status: 'review' | 'protected' | 'unlisted';
};

export type UadPackage = {
  list?: string;
  description?: string;
  removal?: string;
  dependencies?: string[];
  neededBy?: string[];
  labels?: string[];
};
export type UadDatabase = Record<string, UadPackage>;

export function isValidUadDatabase(value: unknown): value is UadDatabase {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const entries = Object.entries(value as Record<string, unknown>);
  return entries.length > 0 && entries.every(([name, item]) =>
    /^[a-zA-Z0-9_]+(?:\.[a-zA-Z0-9_]+)+$/.test(name) &&
    !!item && typeof item === 'object' && !Array.isArray(item) &&
    typeof (item as UadPackage).description === 'string' &&
    typeof (item as UadPackage).removal === 'string' &&
    ['Recommended', 'Advanced', 'Expert', 'Unsafe', 'Unlisted'].includes(String((item as UadPackage).removal)) &&
    (!('list' in (item as object)) || typeof (item as UadPackage).list === 'string') &&
    (!('dependencies' in (item as object)) || (Array.isArray((item as UadPackage).dependencies) && (item as UadPackage).dependencies!.every(value => typeof value === 'string'))) &&
    (!('neededBy' in (item as object)) || (Array.isArray((item as UadPackage).neededBy) && (item as UadPackage).neededBy!.every(value => typeof value === 'string'))) &&
    (!('labels' in (item as object)) || (Array.isArray((item as UadPackage).labels) && (item as UadPackage).labels!.every(value => typeof value === 'string')))
  );
}

function readCache(): UadDatabase | null {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    const savedAt = Number(localStorage.getItem(CACHE_TIME_KEY) || 0);
    if (!raw || !savedAt || Date.now() - savedAt > MAX_CACHE_AGE_MS) return null;
    const parsed: unknown = JSON.parse(raw);
    return isValidUadDatabase(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

export function decodeGitHubContentsPayload(value: unknown): unknown {
  if (!value || typeof value !== 'object') throw new Error('GitHub API response is not an object.');
  const file = value as { encoding?: unknown; content?: unknown };
  if (file.encoding !== 'base64' || typeof file.content !== 'string') {
    throw new Error('GitHub API returned an unsupported file format.');
  }
  const binary = atob(file.content.replace(/\s/g, ''));
  const bytes = Uint8Array.from(binary, character => character.charCodeAt(0));
  return JSON.parse(new TextDecoder().decode(bytes));
}

async function loadDatabase(): Promise<{ database: UadDatabase; source: 'online' | 'cache' }> {
  const failures: string[] = [];
  for (const source of UAD_SOURCES) {
    try {
      const response = await fetch(source.url, {
        method: 'GET',
        cache: 'no-store',
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const parsed: unknown = source.name === 'GitHub API'
        ? decodeGitHubContentsPayload(await response.json())
        : await response.json();
      if (!isValidUadDatabase(parsed)) throw new Error('Downloaded database failed validation.');
      try {
        localStorage.setItem(CACHE_KEY, JSON.stringify(parsed));
        localStorage.setItem(CACHE_TIME_KEY, String(Date.now()));
      } catch {
        // A validated in-memory database remains usable if storage is unavailable.
      }
      return { database: parsed, source: 'online' };
    } catch (error) {
      failures.push(`${source.name}: ${error instanceof Error ? error.message : 'request failed'}`);
    }
  }

  const cached = readCache();
  if (cached) return { database: cached, source: 'cache' };
  throw new Error(`UAD-ng database unavailable. Tried all official/mirror sources. ${failures.join(' | ')}`);
}

/** Pure, local-only matching. Community labels are informational and never execute device changes. */
export function classifyUadPackages(apps: InstalledApp[], database: UadDatabase): DebloatRecommendation[] {
  const keys = new Map(Object.keys(database).map(key => [key.toLowerCase(), key]));
  const installed = new Set(apps.map(app => app.packageName.toLowerCase()));

  return apps.map(app => {
    const canonicalKey = keys.get(app.packageName.toLowerCase());
    const entry = canonicalKey ? database[canonicalKey] : undefined;
    if (!entry) {
      return {
        packageName: app.packageName,
        description: 'No matching entry was found in the UAD-ng community list. No removal recommendation is available.',
        list: 'Unlisted', removal: 'Unlisted', dependencies: [], neededBy: [],
        dependencyWarnings: [], source: 'Unlisted', status: 'unlisted',
      };
    }

    const dependencies = Array.isArray(entry.dependencies) ? entry.dependencies : [];
    const neededBy = Array.isArray(entry.neededBy) ? entry.neededBy : [];
    const dependencyWarnings = new Set<string>();
    for (const packageName of neededBy) {
      if (installed.has(packageName.toLowerCase()) && packageName.toLowerCase() !== app.packageName.toLowerCase()) {
        dependencyWarnings.add(`Required by installed package ${packageName}`);
      }
    }
    for (const other of apps) {
      if (other.packageName.toLowerCase() === app.packageName.toLowerCase()) continue;
      const otherEntry = database[keys.get(other.packageName.toLowerCase()) || ''];
      if (otherEntry?.dependencies?.some(name => name.toLowerCase() === app.packageName.toLowerCase())) {
        dependencyWarnings.add(`Listed as a dependency of installed package ${other.packageName}`);
      }
    }

    const rawRemoval = String(entry.removal || 'Unlisted');
    const removal = (['Recommended', 'Advanced', 'Expert', 'Unsafe'].includes(rawRemoval) ? rawRemoval : 'Unlisted') as UadRemoval;
    const blocked = removal === 'Unsafe' || removal === 'Unlisted' || dependencyWarnings.size > 0;
    return {
      packageName: app.packageName,
      description: entry.description || 'No description supplied by UAD-ng.',
      list: entry.list || 'Unlisted',
      removal,
      dependencies,
      neededBy,
      dependencyWarnings: [...dependencyWarnings],
      source: 'UAD-ng',
      status: blocked ? 'protected' : 'review',
    };
  });
}

export async function classifyInstalledApps(apps: InstalledApp[]): Promise<{
  recommendations: DebloatRecommendation[];
  databaseSource: 'online' | 'cache';
  databaseSize: number;
}> {
  const { database, source } = await loadDatabase();
  return {
    recommendations: classifyUadPackages(apps, database),
    databaseSource: source,
    databaseSize: Object.keys(database).length,
  };
}
