# app (Track B)

React app for Blindspot. Not created yet. Suggested start:

```bash
npm create vite@latest . -- --template react-ts
```

Screens: pay link (`/alice` turns into a deposit against a fresh commitment), deposit status, withdraw (prove in the browser, send to the relayer), and balance of unspent notes.

Notes are derived from a wallet signature so they can be recovered; never send secrets to any server.
