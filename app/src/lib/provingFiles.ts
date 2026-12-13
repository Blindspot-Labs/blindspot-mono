import { CONFIG } from "../config";

/**
 * The proving files (circuit and proving key, a few MB) are downloaded on the first withdrawal and kept in the
 * browser's Cache Storage, so later withdrawals start at once (PRD 7). The worker gets them as blob: URLs.
 * Bump the cache name when the files change.
 */
const CACHE_NAME = "blindspot-proving-v1";

export interface DownloadProgress {
  loaded: number;
  total: number; // 0 when the server does not send a length
}

type Listener = (p: DownloadProgress | null) => void;

let loading: Promise<{ wasm: string; zkey: string }> | null = null;
let progress: DownloadProgress | null = null;
const listeners = new Set<Listener>();

function emit(p: DownloadProgress | null) {
  progress = p;
  for (const l of listeners) l(p);
}

/** Subscribe to download progress (null when nothing is downloading). Returns an unsubscribe function. */
export function onProvingProgress(l: Listener): () => void {
  listeners.add(l);
  l(progress);
  return () => listeners.delete(l);
}

async function openCache(): Promise<Cache | null> {
  try {
    return typeof caches === "undefined" ? null : await caches.open(CACHE_NAME);
  } catch {
    return null; // private windows and some browsers refuse Cache Storage; the files are then downloaded each session
  }
}

/** First bytes of each file: wasm modules start with "\0asm", snarkjs proving keys with "zkey". */
const MAGIC: Record<"wasm" | "zkey", number[]> = { wasm: [0x00, 0x61, 0x73, 0x6d], zkey: [0x7a, 0x6b, 0x65, 0x79] };

/**
 * Many hosts (and `vite dev`) answer a missing file with index.html and status 200, so a bad file must be caught
 * by its content, or it would be cached and break every later withdrawal.
 */
async function hasMagic(blob: Blob, kind: "wasm" | "zkey"): Promise<boolean> {
  const head = new Uint8Array(await blob.slice(0, 4).arrayBuffer());
  return MAGIC[kind].every((b, i) => head[i] === b);
}

async function fetchOne(url: string, kind: "wasm" | "zkey", cache: Cache | null, add: (loaded: number, total: number) => void): Promise<Blob> {
  const hit = await cache?.match(url).catch(() => undefined);
  if (hit) {
    const cached = await hit.blob();
    if (await hasMagic(cached, kind)) return cached;
    await cache?.delete(url).catch(() => undefined); // a bad copy from an earlier version of this code
  }
  const res = await fetch(url, { cache: "no-store" });
  if (!res.ok) throw new Error(`Couldn't download the proving files (HTTP ${res.status}). Check VITE_WASM_URL and VITE_ZKEY_URL.`);
  const total = Number(res.headers.get("content-length")) || 0;
  add(0, total);
  let blob: Blob;
  if (res.body) {
    const reader = res.body.getReader();
    const chunks: BlobPart[] = [];
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      add(value.byteLength, 0);
    }
    blob = new Blob(chunks);
  } else {
    blob = await res.blob();
    add(blob.size, 0);
  }
  if (!(await hasMagic(blob, kind))) {
    throw new Error(`The proving file at ${url} is missing or not a ${kind} file. Copy withdraw.wasm and withdraw_final.zkey into app/public/zk/ (see README).`);
  }
  await cache?.put(url, new Response(blob)).catch(() => undefined);
  return blob;
}

/** Downloads (or reads from cache) both proving files once per page load and returns blob: URLs for the worker. */
export function loadProvingFiles(): Promise<{ wasm: string; zkey: string }> {
  if (loading) return loading;
  loading = (async () => {
    const cache = await openCache();
    let loaded = 0;
    let total = 0;
    const add = (l: number, t: number) => {
      loaded += l;
      total += t;
      emit({ loaded, total });
    };
    try {
      const [wasm, zkey] = await Promise.all([fetchOne(CONFIG.wasmUrl, "wasm", cache, add), fetchOne(CONFIG.zkeyUrl, "zkey", cache, add)]);
      return { wasm: URL.createObjectURL(wasm), zkey: URL.createObjectURL(zkey) };
    } finally {
      emit(null);
    }
  })();
  loading.catch(() => (loading = null)); // allow a retry after a failed download
  return loading;
}

/** True when both files are already in Cache Storage. */
export async function provingFilesCached(): Promise<boolean> {
  const cache = await openCache();
  if (!cache) return false;
  const [a, b] = await Promise.all([cache.match(CONFIG.wasmUrl), cache.match(CONFIG.zkeyUrl)]).catch(() => [undefined, undefined]);
  return !!a && !!b;
}
