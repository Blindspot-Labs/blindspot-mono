// Token amounts are bigint base units everywhere (PRD section 7). Never convert them to floating point.

export function formatUnits(value: bigint, decimals: number): string {
  const negative = value < 0n;
  const abs = negative ? -value : value;
  const base = 10n ** BigInt(decimals);
  const whole = abs / base;
  const fraction = decimals === 0 ? "" : (abs % base).toString().padStart(decimals, "0").replace(/0+$/, "");
  return `${negative ? "-" : ""}${whole.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",")}${fraction ? "." + fraction : ""}`;
}

export const formatSol = (lamports: bigint): string => formatUnits(lamports, 9);

/** 32-byte field element as 64 lowercase hex characters. */
export function toHex64(value: bigint): string {
  return value.toString(16).padStart(64, "0");
}

/** Strict hex parsing: only [0-9a-f], exact length if given. */
export function fromHex(hex: string, length?: number): bigint {
  const h = hex.trim().toLowerCase();
  if (!/^[0-9a-f]+$/.test(h) || (length !== undefined && h.length !== length)) {
    throw new Error("not valid hex");
  }
  return BigInt("0x" + h);
}

export function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

export function shortAddress(value: string, keep = 4): string {
  return value.length <= keep * 2 + 1 ? value : `${value.slice(0, keep)}…${value.slice(-keep)}`;
}

export function formatTime(unixSeconds: bigint | number): string {
  return new Date(Number(unixSeconds) * 1000).toLocaleString();
}

export function formatDuration(seconds: number): string {
  if (seconds <= 0) return "now";
  const d = Math.floor(seconds / 86400);
  const h = Math.floor((seconds % 86400) / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  if (d > 0) return `${d}d ${h}h`;
  if (h > 0) return `${h}h ${m}m`;
  return `${Math.max(m, 1)}m`;
}
