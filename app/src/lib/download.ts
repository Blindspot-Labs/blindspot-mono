export function downloadText(filename: string, content: string, type = "text/plain"): void {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.rel = "noopener";
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function noteFileText(noteText: string): string {
  return [
    "Blindspot recovery note (Solana devnet, test funds)",
    "",
    "This note is the only way to withdraw this payment. Anyone who has it can withdraw the money.",
    "Store it like a password. If it's lost, the payment can't be recovered.",
    "",
    noteText,
    "",
  ].join("\n");
}

export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}
