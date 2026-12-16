import { useEffect, useState } from "react";

/** True once the page has scrolled a little; used to firm up the header. */
export function useScrolled(offset = 8): boolean {
  const [s, setS] = useState(false);
  useEffect(() => {
    const on = () => setS(window.scrollY > offset);
    on();
    window.addEventListener("scroll", on, { passive: true });
    return () => window.removeEventListener("scroll", on);
  }, [offset]);
  return s;
}
