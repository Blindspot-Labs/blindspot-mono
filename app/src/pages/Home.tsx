import { Button } from "../components/ui";
import { navigate } from "../hooks/useHashRoute";
import { LivingEye } from "../scene/EyeContext";

export function Home() {
  return (
    <div className="home">
      <section className="hero">
        <LivingEye variant="hero" className="hero__eye" label="An eye made of birds that follows your cursor" />
        <div className="hero__copy">
          <h1 className="hero__title">Get paid. Stay unseen.</h1>
          <p className="hero__lede">
            A private payment link for USDC. Payments are screened, then pooled, so your withdrawal can't be traced to the payer.
          </p>
          <div className="hero__actions">
            <Button variant="primary" className="btn--cta" onClick={() => navigate("/receive")}>
              Request a payment
            </Button>
            <Button variant="ghost" className="btn--cta" onClick={() => navigate("/withdraw")}>
              Withdraw
            </Button>
          </div>
        </div>
      </section>
      <ol className="how">
        <li>
          <span>01</span>
          <b>Request</b>
          <small>Send a link. Your recovery note stays on this device.</small>
        </li>
        <li>
          <span>02</span>
          <b>Screened</b>
          <small>Each payment is checked against sanctions lists before it joins the pool.</small>
        </li>
        <li>
          <span>03</span>
          <b>Withdraw</b>
          <small>A zero-knowledge proof releases it to any wallet. A relayer pays the gas.</small>
        </li>
      </ol>
    </div>
  );
}
