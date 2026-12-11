import { useEffect } from "react";
import { useWallet } from "@solana/wallet-adapter-react";
import { WalletMultiButton } from "@solana/wallet-adapter-react-ui";
import { CONFIG, TOKEN_SYMBOL } from "./config";
import { useHashRoute } from "./hooks/useHashRoute";
import { useBalances } from "./hooks/useBalances";
import { formatSol, formatUnits, shortAddress } from "./lib/format";
import { useChain } from "./state/ChainContext";
import { useScene } from "./scene/SceneContext";
import { useDemoMode } from "./hooks/useDemoMode";
import { useScrolled } from "./hooks/useMotion";
import { SeedMark } from "./components/Logo";
import { Home } from "./pages/Home";
import { Receive } from "./pages/Receive";
import { Pay } from "./pages/Pay";
import { Activity } from "./pages/Activity";
import { Withdraw } from "./pages/Withdraw";
import { Notes } from "./pages/Notes";
import { Button, Notice, Panel } from "./components/ui";

export default function App() {
  const [page, ...rest] = useHashRoute();
  const { status, error, pool, decimals } = useChain();
  const scene = useScene();
  // Home: the flock is the picture on the right. App pages: it moves into the right margin, beside the form.
  useEffect(() => (page ? scene.setFocus(0.85, 0.72) : scene.setFocus(0.73, 1)), [page, scene]);
  // One bird per accepted payment would look empty on a young pool, so the drawing is scaled; the real number is always printed.
  const accepted = pool?.nextLeafIndex ?? 0;
  useEffect(() => scene.setFlockSize(700 + 80 * accepted), [accepted, scene]);
  const demo = useDemoMode(scene);
  // Past the hero, the flock steps back so the content below leads.
  const far = useScrolled(520);
  useEffect(() => {
    document.documentElement.classList.toggle("is-far", far);
  }, [far]);

  let content;
  if (status === "wrong-cluster") {
    content = (
      <Panel eyebrow="Network" title="Wrong network">
        <Notice tone="warn">This app is set to {CONFIG.cluster}, but its RPC answers for a different cluster. Check VITE_RPC_URL.</Notice>
      </Panel>
    );
  } else if (status === "error") {
    content = (
      <Panel eyebrow="Network" title="Can't connect to Solana">
        <Notice tone="warn">{error}</Notice>
        <Button onClick={() => window.location.reload()}>Reload</Button>
      </Panel>
    );
  } else if (!page) content = <Home />;
  else if (page === "receive") content = <Receive resume={rest[0]} />;
  else if (page === "notes") content = <Notes />;
  else if (page === "pay") content = <Pay poolParam={rest[0]} commitmentParam={rest[1]} />;
  else if (page === "activity") content = <Activity />;
  else if (page === "withdraw") content = <Withdraw preselect={rest[0]} />;
  else
    content = (
      <Panel title="Not found">
        <a className="link" href="#/">Go to the start</a>
      </Panel>
    );

  return (
    <div className={`shell ${!page ? "shell--home" : ""}`}>
      <div className="ribbon" role="note">
        <b>DEVNET</b> Devnet proof of concept. Test USDC only. Development trusted setup, not audited.
        {demo && <i className="ribbon__demo" title="Shift+D to turn off">Demo animation</i>}
      </div>
      <Header page={page} />
      <main className="main">{content}</main>
      <footer className="foot">
        <div className="foot__stats">
          <span>
            <b>{pool?.nextLeafIndex ?? "–"}</b> payments in pool
          </span>
          <span>
            <b>{pool ? pool.withdrawals.toString() : "–"}</b> withdrawals
          </span>
          <span>
            <b>{pool ? formatUnits(pool.depositAmount, decimals) : "–"}</b> {TOKEN_SYMBOL} per payment
          </span>
        </div>
      </footer>
    </div>
  );
}

function Header({ page }: { page?: string }) {
  const wallet = useWallet();
  const b = useBalances(wallet.publicKey);
  const { decimals } = useChain();
  const nav: [string, string][] = [
    ["receive", "New request"],
    ["notes", "My requests"],
    ["activity", "Sent payments"],
    ["withdraw", "Withdraw"],
  ];
  return (
    <header className={useScrolled() ? "head is-scrolled" : "head"}>
      <a className="brand" href="#/">
        <SeedMark size={30} className="brand__mark" />
        Blindspot
      </a>
      <nav className="nav">
        {nav.map(([id, label]) => (
          <a key={id} href={`#/${id}`} className={page === id ? "is-on" : ""}>
            {label}
          </a>
        ))}
      </nav>
      <div className="head__right">
        {wallet.publicKey && (
          <div className="walletinfo mono">
            <span className="walletinfo__net">{CONFIG.cluster}</span>
            <span>{shortAddress(wallet.publicKey.toBase58(), 4)}</span>
            <span>{b.sol !== undefined ? `${formatSol(b.sol)} SOL` : "…"}</span>
            <span>{b.token !== undefined ? `${b.token === null ? "0" : formatUnits(b.token, decimals)} USDC` : "…"}</span>
          </div>
        )}
        <WalletMultiButton />
      </div>
    </header>
  );
}
