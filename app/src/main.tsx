import "./polyfills";
import "./fonts";
import "@solana/wallet-adapter-react-ui/styles.css";
import "./styles.css";
import { StrictMode, useMemo } from "react";
import { createRoot } from "react-dom/client";
import { ConnectionProvider, WalletProvider } from "@solana/wallet-adapter-react";
import { WalletModalProvider } from "@solana/wallet-adapter-react-ui";
import { SceneProvider } from "./scene/SceneContext";
import { EyeProvider } from "./scene/EyeContext";
import { ToastProvider } from "./components/Toast";
import { CONFIG } from "./config";
import { ChainProvider } from "./state/ChainContext";
import { NotesProvider } from "./state/NotesContext";
import App from "./App";

function Root() {
  // Phantom, Solflare and Backpack register through the Wallet Standard, so no adapter list is needed.
  const wallets = useMemo(() => [], []);
  return (
    <ConnectionProvider endpoint={CONFIG.rpcUrl} config={{ commitment: "confirmed" }}>
      <WalletProvider wallets={wallets} autoConnect>
        <WalletModalProvider>
          <ToastProvider>
            <EyeProvider>
              <SceneProvider>
                <ChainProvider>
                  <NotesProvider>
                    <App />
                  </NotesProvider>
                </ChainProvider>
              </SceneProvider>
            </EyeProvider>
          </ToastProvider>
        </WalletModalProvider>
      </WalletProvider>
    </ConnectionProvider>
  );
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <Root />
  </StrictMode>
);
