import { WalletMultiButton } from "@solana/wallet-adapter-react-ui";
import { CONFIG } from "./config";
import { useHashRoute } from "./hooks/useHashRoute";
import { useChain } from "./state/ChainContext";
import { useScrolled } from "./hooks/useMotion";
import { Wordmark } from "./components/Wordmark";
import { PoolCard } from "./components/PoolCard";
import { Home } from "./pages/Home";
import { Receive } from "./pages/Receive";
import { Pay } from "./pages/Pay";
import { Activity } from "./pages/Activity";
import { Withdraw } from "./pages/Withdraw";
import { Notes } from "./pages/Notes";
import { Button, Notice, Panel } from "./components/ui";

export default function App() {
  const [page, ...rest] = useHashRoute();
  const { status, error } = useChain();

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
      </div>
      <Header page={page} />
      {page ? (
        <main className="main">
          <div className="workspace">
            <div className="workspace__main">{content}</div>
            <PoolCard />
          </div>
        </main>
      ) : (
        <main className="main main--home">{content}</main>
      )}
    </div>
  );
}

function Header({ page }: { page?: string }) {
  const nav: [string, string][] = [
    ["receive", "Request"],
    ["notes", "Requests"],
    ["withdraw", "Withdraw"],
    ["activity", "Activity"],
  ];
  return (
    <header className={useScrolled() ? "head is-scrolled" : "head"}>
      <a className="brand" href="#/" aria-label="Blindspot home">
        <Wordmark />
      </a>
      <nav className="nav">
        {nav.map(([id, label]) => (
          <a key={id} href={`#/${id}`} className={page === id ? "is-on" : ""}>
            {label}
          </a>
        ))}
      </nav>
      <div className="head__right">
        <WalletMultiButton />
      </div>
    </header>
  );
}
