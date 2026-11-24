# @blindspot/sdk (Track B)

Client library shared by the app, screener and relayer.

- `src/constants.ts`: program id, tree depth, seeds, field modulus, public input order.
- `src/encoding.ts`: field element and address encodings that must match the program.
- `src/idl/blindspot.json`: program interface. Track A re-exports it after changing the program (`anchor build`, then copy `target/idl/blindspot.json` here).

Still to build: notes and commitments, tree rebuild from events, proof generation and instruction builders.
