/** "blindspot", with the dot of the i drawn as a bird: your payment, in the name. */
export function Wordmark({ className = "" }: { className?: string }) {
  return (
    <span className={`wordmark ${className}`} aria-label="Blindspot" role="img">
      bl
      <span className="wordmark__i" aria-hidden="true">
        ı
        <svg viewBox="0 0 24 12">
          <path d="M0 7C4 2 8 2 12 7C16 2 20 2 24 7C20 4.6 16 5 12 9.4C8 5 4 4.6 0 7Z" />
        </svg>
      </span>
      ndspot
    </span>
  );
}
