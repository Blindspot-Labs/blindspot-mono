import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { useConnection } from "@solana/wallet-adapter-react";
import type { PublicKey } from "@solana/web3.js";
import { fetchPool, findVaultAddress, type PoolAccount } from "@blindspot/sdk";
import { CONFIG, GENESIS_HASH } from "../config";
import { fetchMintDecimals } from "../lib/chain";
import { friendlyError } from "../lib/errors";
import { usePolling } from "../hooks/usePolling";

type Status = "loading" | "ready" | "wrong-cluster" | "error";

interface ChainState {
  status: Status;
  error?: string;
  pool: PoolAccount | null;
  decimals: number;
  vault: PublicKey;
  refreshPool: () => Promise<void>;
}

const Ctx = createContext<ChainState | null>(null);

export function ChainProvider({ children }: { children: ReactNode }) {
  const { connection } = useConnection();
  const [status, setStatus] = useState<Status>("loading");
  const [error, setError] = useState<string>();
  const [pool, setPool] = useState<PoolAccount | null>(null);
  const [decimals, setDecimals] = useState(6);
  const vault = useMemo(() => findVaultAddress(CONFIG.pool), []);

  const refreshPool = useCallback(async () => {
    try {
      setPool(await fetchPool(connection, CONFIG.pool));
    } catch {
      /* keep the last known pool */
    }
  }, [connection]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        // Wallets do not tell the app their cluster, so the app checks its own RPC instead (PRD 6.1).
        const genesis = await connection.getGenesisHash();
        const expected = GENESIS_HASH[CONFIG.cluster];
        if (expected && genesis !== expected) {
          if (!cancelled) setStatus("wrong-cluster");
          return;
        }
        const [p, d] = await Promise.all([fetchPool(connection, CONFIG.pool), fetchMintDecimals(connection, CONFIG.mint)]);
        if (!p.mint.equals(CONFIG.mint)) throw new Error("The configured pool uses a different token than VITE_MINT.");
        if (!cancelled) {
          setPool(p);
          setDecimals(d);
          setStatus("ready");
        }
      } catch (e) {
        if (!cancelled) {
          setError(friendlyError(e).title);
          setStatus("error");
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [connection]);

  usePolling(refreshPool, 12_000, status === "ready");

  return <Ctx.Provider value={{ status, error, pool, decimals, vault, refreshPool }}>{children}</Ctx.Provider>;
}

export function useChain(): ChainState {
  const v = useContext(Ctx);
  if (!v) throw new Error("useChain outside ChainProvider");
  return v;
}
