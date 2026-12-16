import { defineConfig, loadEnv, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import { nodePolyfills } from "vite-plugin-node-polyfills";

const polyfills = () => nodePolyfills({ include: ["buffer", "process", "crypto", "stream", "util", "events"], globals: { Buffer: true, process: true, global: true } });

/** Origin of a URL from .env, or "" for relative paths and the "mock"/"self" relayer modes. */
function origin(url: string | undefined): string {
  if (!url || !/^https?:\/\//.test(url)) return "";
  try {
    return new URL(url).origin;
  } catch {
    return "";
  }
}

/**
 * PRD section 10: no third-party scripts. The production build gets a Content-Security-Policy that only allows
 * this site, the RPC, the relayer and the proving files. Not applied in `vite dev` (React refresh needs inline scripts).
 */
function contentSecurityPolicy(env: Record<string, string>): Plugin {
  const connect = new Set(["'self'", "blob:", origin(env.VITE_RPC_URL), origin(env.VITE_RELAYER_URL), origin(env.VITE_WASM_URL), origin(env.VITE_ZKEY_URL)]);
  connect.delete("");
  const policy = [
    "default-src 'self'",
    "script-src 'self' 'wasm-unsafe-eval'",
    "worker-src 'self' blob:",
    `connect-src ${[...connect].join(" ")}`,
    "img-src 'self' data:",
    "style-src 'self' 'unsafe-inline'",
    "font-src 'self' data:",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'none'",
  ].join("; ");
  return {
    name: "blindspot-csp",
    apply: "build",
    transformIndexHtml(html) {
      if (env.VITE_DISABLE_CSP === "true") return html;
      return html.replace("<head>", `<head>\n    <meta http-equiv="Content-Security-Policy" content="${policy}" />`);
    },
  };
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "VITE_");
  return {
    plugins: [react(), polyfills(), contentSecurityPolicy(env)],
    worker: { format: "es", plugins: () => [polyfills()] },
    optimizeDeps: { esbuildOptions: { target: "es2022" } },
    build: { target: "es2022", sourcemap: false },
  };
});
