# fixtures

Shared test data, so each track can test against the other before integration.

- `poseidon.json` (Track B): input/output pairs for Poseidon(1) and Poseidon(2), checked by both the SDK and the program tests.
- `proofs/` (Track B): sample withdraw proofs with their public inputs, for the IX-05 tests.
- `tree.json` (Track B): commitments inserted in order and the expected root after each, for the IX-03 tests.
