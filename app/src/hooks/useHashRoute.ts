import { useEffect, useState } from "react";

// Hash routing: the payment link's commitment sits in the fragment, which browsers never send to the server,
// and static hosting needs no rewrite rules.

function parse(): string[] {
  const raw = window.location.hash.replace(/^#\/?/, "");
  if (!raw) return [];
  return raw.split("/").filter(Boolean).map((part) => {
    try {
      return decodeURIComponent(part);
    } catch {
      return part;
    }
  });
}

export function useHashRoute(): string[] {
  const [route, setRoute] = useState(parse);
  useEffect(() => {
    const on = () => {
      setRoute(parse());
      window.scrollTo({ top: 0 });
    };
    window.addEventListener("hashchange", on);
    return () => window.removeEventListener("hashchange", on);
  }, []);
  return route;
}

export function navigate(path: string): void {
  window.location.hash = path.startsWith("#") ? path : `#${path}`;
}
