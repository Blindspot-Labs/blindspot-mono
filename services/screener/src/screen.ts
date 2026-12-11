// Decides whether a payer may enter the pool. Pure logic, separate from the chain so it can be tested.

export type Verdict =
  | { decision: "approve" }
  | { decision: "decline"; reason: string }
  /** Could not check (for example the sanctions API failed): leave the deposit pending and retry. */
  | { decision: "retry"; reason: string };

export interface ScreeningSources {
  /** Local blocklist of base58 addresses. */
  blocklist: ReadonlySet<string>;
  /** Optional remote sanctions check. Resolves to a reason if the address is sanctioned, undefined if clean. */
  sanctions?: (address: string) => Promise<string | undefined>;
}

/**
 * Screens a payer. The blocklist is checked first and needs no network. A failing remote check never
 * approves: it returns "retry", so the deposit stays pending (fail closed).
 */
export async function screen(payer: string, sources: ScreeningSources): Promise<Verdict> {
  if (sources.blocklist.has(payer)) return { decision: "decline", reason: "on the local blocklist" };
  if (sources.sanctions) {
    try {
      const hit = await sources.sanctions(payer);
      if (hit) return { decision: "decline", reason: hit };
    } catch (e) {
      return { decision: "retry", reason: `sanctions check failed: ${(e as Error).message}` };
    }
  }
  return { decision: "approve" };
}

/** Parses config/blocklist.json: { "addresses": ["<base58>", ...] }. */
export function parseBlocklist(json: string): Set<string> {
  const parsed = JSON.parse(json) as { addresses?: unknown };
  if (!Array.isArray(parsed.addresses) || !parsed.addresses.every((a) => typeof a === "string")) {
    throw new Error('blocklist must look like { "addresses": ["<base58 address>", ...] }');
  }
  return new Set(parsed.addresses.map((a) => a.trim()));
}

/**
 * Chainalysis free sanctions screening API. Returns a reason when the address has identifications.
 * Endpoint and response shape per Chainalysis' public sanctions API; not yet tested with a real key.
 */
export function chainalysisSanctions(apiKey: string, fetchImpl: typeof fetch = fetch) {
  return async (address: string): Promise<string | undefined> => {
    const res = await fetchImpl(`https://public.chainalysis.com/api/v1/address/${address}`, {
      headers: { "X-API-Key": apiKey, Accept: "application/json" },
    });
    if (!res.ok) throw new Error(`Chainalysis answered HTTP ${res.status}`);
    const body = (await res.json()) as { identifications?: { category?: string; name?: string }[] };
    if (!Array.isArray(body.identifications)) throw new Error("unexpected Chainalysis response");
    const first = body.identifications[0];
    return first ? `sanctioned (${first.category ?? "sanctions"}${first.name ? `: ${first.name}` : ""})` : undefined;
  };
}
