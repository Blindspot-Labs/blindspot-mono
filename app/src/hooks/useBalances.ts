import { useCallback, useEffect, useState } from "react";
import { useConnection } from "@solana/wallet-adapter-react";
import type { PublicKey } from "@solana/web3.js";
import { findAssociatedTokenAddress } from "@blindspot/sdk";
import { CONFIG } from "../config";
import { fetchTokenAmount } from "../lib/chain";

export interface Balances {
  sol?: bigint;
  /** Test USDC base units; null when the wallet has no token account for the mint. */
  token?: bigint | null;
  loading: boolean;
  refresh: () => Promise<void>;
}

export function useBalances(owner: PublicKey | null): Balances {
  const { connection } = useConnection();
  const [state, setState] = useState<{ sol?: bigint; token?: bigint | null; loading: boolean }>({ loading: false });
  const key = owner?.toBase58();
  const refresh = useCallback(async () => {
    if (!owner) {
      setState({ loading: false });
      return;
    }
    setState((s) => ({ ...s, loading: true }));
    try {
      const [lamports, token] = await Promise.all([
        connection.getBalance(owner, "confirmed"),
        fetchTokenAmount(connection, findAssociatedTokenAddress(owner, CONFIG.mint)),
      ]);
      setState({ sol: BigInt(lamports), token, loading: false });
    } catch {
      setState((s) => ({ ...s, loading: false }));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [connection, key]);
  useEffect(() => {
    void refresh();
  }, [refresh]);
  return { ...state, refresh };
}
