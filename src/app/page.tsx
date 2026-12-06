export default function Home() {
  return (
    <main className="min-h-screen flex items-center justify-center p-8 bg-slate-950 text-slate-100">
      <div className="max-w-xl w-full rounded-2xl border border-slate-800 bg-slate-900/70 p-8 space-y-4">
        <h1 className="text-2xl font-semibold tracking-tight">TrueWorth</h1>
        <p className="text-slate-300 text-sm leading-relaxed">
          Solana token cash-out reality check and plain-English safety API.
        </p>
        <div className="text-xs text-slate-400 space-y-1 font-mono">
          <div>GET /api/token-check?address=&lt;SPL_MINT&gt;&amp;amount=&lt;OPTIONAL&gt;</div>
          <div>GET /api/wallet-scan?address=&lt;WALLET_PUBKEY&gt;</div>
          <div>GET /api/discover</div>
        </div>
      </div>
    </main>
  );
}
