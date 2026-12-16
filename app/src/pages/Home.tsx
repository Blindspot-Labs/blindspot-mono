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
    </div>
  );
}
