/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_CLUSTER?: string;
  readonly VITE_RPC_URL: string;
  readonly VITE_POOL: string;
  readonly VITE_MINT: string;
  readonly VITE_RELAYER_URL: string;
  readonly VITE_WASM_URL: string;
  readonly VITE_ZKEY_URL: string;
  readonly VITE_DISABLE_CSP?: string;
  readonly VITE_SITE_URL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
