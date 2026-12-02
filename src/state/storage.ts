import { openDB, type IDBPDatabase } from 'idb';
import type { Project, Version } from './store';

let dbp: Promise<IDBPDatabase> | null = null;
// In sandboxed frames IndexedDB can be missing or throw: fall back to an in-memory store so the app still works.
const mem = { projects: new Map<string, unknown>(), versions: new Map<string, unknown>(), kv: new Map<string, unknown>() };
let memoryOnly = false;
export const isMemoryOnly = () => memoryOnly;
function memDb(): IDBPDatabase {
  const tbl = (n: string) => mem[n as keyof typeof mem];
  return {
    getAll: async (n: string) => [...tbl(n).values()],
    get: async (n: string, k: string) => tbl(n).get(k),
    put: async (n: string, v: { id?: string }, k?: string) => { tbl(n).set(k ?? v.id!, v); },
    delete: async (n: string, k: string) => { tbl(n).delete(k); },
    clear: async (n: string) => { tbl(n).clear(); },
    getAllFromIndex: async (n: string, _i: string, key: string) => [...tbl(n).values()].filter((v) => (v as { projectId?: string }).projectId === key),
  } as unknown as IDBPDatabase;
}
function db() {
  if (!dbp) dbp = openIdb().catch(() => { memoryOnly = true; return memDb(); });
  return dbp;
}
function openIdb() {
  if (typeof indexedDB === 'undefined') return Promise.reject(new Error('no indexedDB'));
  return openDB('codemind', 1, {
    upgrade(d) {
      d.createObjectStore('projects', { keyPath: 'id' });
      const v = d.createObjectStore('versions', { keyPath: 'id' });
      v.createIndex('project', 'projectId');
      d.createObjectStore('kv');
    },
  });
}

export const storage = {
  async listProjects(): Promise<Project[]> { return ((await (await db()).getAll('projects')) as Project[]).sort((a, b) => b.updatedAt - a.updatedAt); },
  async getProject(id: string): Promise<Project | undefined> { return (await db()).get('projects', id); },
  async saveProject(p: Project) { await (await db()).put('projects', JSON.parse(JSON.stringify(p))); },
  async deleteProject(id: string) {
    const d = await db();
    await d.delete('projects', id);
    for (const v of await d.getAllFromIndex('versions', 'project', id)) await d.delete('versions', (v as Version).id);
  },
  async listVersions(projectId: string): Promise<Version[]> { return ((await (await db()).getAllFromIndex('versions', 'project', projectId)) as Version[]).sort((a, b) => b.ts - a.ts); },
  async saveVersion(v: Version) {
    const d = await db();
    await d.put('versions', JSON.parse(JSON.stringify(v)));
    const all = (await d.getAllFromIndex('versions', 'project', v.projectId)) as Version[];
    const auto = all.filter((x) => x.auto).sort((a, b) => b.ts - a.ts);
    for (const old of auto.slice(30)) await d.delete('versions', old.id); // keep the last 30 automatic versions
  },
  async deleteVersion(id: string) { await (await db()).delete('versions', id); },
  async get<T>(k: string): Promise<T | undefined> { return (await db()).get('kv', k); },
  async set(k: string, v: unknown) { await (await db()).put('kv', v, k); },
  async clearAll() { const d = await db(); await d.clear('projects'); await d.clear('versions'); await d.clear('kv'); },
};
