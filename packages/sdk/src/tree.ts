import type { Connection, PublicKey } from "@solana/web3.js";
import { FIELD_MODULUS, TREE_DEPTH } from "./constants.js";
import { fromBytesBE, isCanonical, toBytes32BE } from "./encoding.js";
import { getHasher } from "./note.js";

/** Two-input hash used for tree nodes. Must be Poseidon(left, right) in production. */
export type Hash2 = (inputs: bigint[]) => bigint;

/** What the circuit needs to prove a leaf is in the tree. */
export interface MerklePath {
  leafIndex: number;
  /** Sibling at each level, leaf level first. */
  pathElements: bigint[];
  /** Bit i of the leaf index: 0 = the node is the left child, 1 = the right child. */
  pathIndices: number[];
  root: bigint;
}

/** A DepositApproved event, decoded. */
export interface ApprovedEvent {
  commitment: bigint;
  leafIndex: number;
  root: bigint;
}

/**
 * The approved set, rebuilt off-chain. Same rules as docs/INTERFACES.md section 3 and the
 * program's insertion: depth 20, empty leaf 0, parent = Poseidon(left, right), leaves in approval order.
 */
export class ApprovedTree {
  readonly depth: number;
  /** zeros[i] = root of an empty subtree of height i. */
  readonly zeros: bigint[];
  private readonly hash: Hash2;
  /** Sparse storage: nodes[level].get(position). Missing = empty subtree. */
  private readonly nodes: Map<number, bigint>[];
  private leaves = 0;
  private commitmentToIndex = new Map<bigint, number>();

  constructor(hash: Hash2, depth: number = TREE_DEPTH) {
    this.hash = hash;
    this.depth = depth;
    this.zeros = [0n];
    for (let i = 0; i < depth; i++) this.zeros.push(hash([this.zeros[i], this.zeros[i]]));
    this.nodes = Array.from({ length: depth + 1 }, () => new Map<number, bigint>());
  }

  /** A tree that hashes with circomlib Poseidon. */
  static async create(depth: number = TREE_DEPTH): Promise<ApprovedTree> {
    return new ApprovedTree(await getHasher(), depth);
  }

  /** Number of leaves inserted so far (the program's next_leaf_index). */
  get size(): number {
    return this.leaves;
  }

  get root(): bigint {
    return this.node(this.depth, 0);
  }

  private node(level: number, position: number): bigint {
    return this.nodes[level].get(position) ?? this.zeros[level];
  }

  /** Appends a commitment as the next leaf. Returns its index and the new root. */
  insert(commitment: bigint): { leafIndex: number; root: bigint } {
    if (commitment <= 0n || commitment >= FIELD_MODULUS) throw new Error("commitment is not a valid non-zero field element");
    if (this.commitmentToIndex.has(commitment)) throw new Error("commitment is already in the tree");
    if (this.leaves >= 2 ** this.depth) throw new Error("tree is full");

    const leafIndex = this.leaves;
    let position = leafIndex;
    let current = commitment;
    this.nodes[0].set(position, current);
    for (let level = 0; level < this.depth; level++) {
      const sibling = this.node(level, position ^ 1);
      current = position % 2 === 0 ? this.hash([current, sibling]) : this.hash([sibling, current]);
      position = position >> 1;
      this.nodes[level + 1].set(position, current);
    }
    this.leaves++;
    this.commitmentToIndex.set(commitment, leafIndex);
    return { leafIndex, root: current };
  }

  /**
   * Applies one DepositApproved event. Events must arrive in leaf order, and the resulting root
   * must equal the event's root (INTERFACES.md section 3); otherwise this tree disagrees with the chain.
   */
  applyEvent(e: ApprovedEvent): void {
    if (e.leafIndex !== this.leaves) {
      throw new Error(`event for leaf ${e.leafIndex} but the tree expects leaf ${this.leaves} (missing or out-of-order event)`);
    }
    const { root } = this.insert(e.commitment);
    if (root !== e.root) {
      throw new Error(`root mismatch at leaf ${e.leafIndex}: rebuilt ${hex(root)}, event says ${hex(e.root)}`);
    }
  }

  /** Rebuilds a tree from events in any order. Throws on gaps, duplicates or root mismatches. */
  static async fromEvents(events: ApprovedEvent[], depth: number = TREE_DEPTH): Promise<ApprovedTree> {
    return ApprovedTree.fromEventsWith(await getHasher(), events, depth);
  }

  static fromEventsWith(hash: Hash2, events: ApprovedEvent[], depth: number = TREE_DEPTH): ApprovedTree {
    const tree = new ApprovedTree(hash, depth);
    const sorted = [...events].sort((a, b) => a.leafIndex - b.leafIndex);
    for (let i = 1; i < sorted.length; i++) {
      if (sorted[i].leafIndex === sorted[i - 1].leafIndex) throw new Error(`duplicate event for leaf ${sorted[i].leafIndex}`);
    }
    for (const e of sorted) tree.applyEvent(e);
    return tree;
  }

  /** Index of a commitment's leaf, or undefined while it is not approved yet. */
  indexOf(commitment: bigint): number | undefined {
    return this.commitmentToIndex.get(commitment);
  }

  /** Merkle path for a leaf, against the tree's current root. */
  getPath(leafIndex: number): MerklePath {
    if (!Number.isInteger(leafIndex) || leafIndex < 0 || leafIndex >= this.leaves) throw new Error(`no leaf at index ${leafIndex}`);
    const pathElements: bigint[] = [];
    const pathIndices: number[] = [];
    let position = leafIndex;
    for (let level = 0; level < this.depth; level++) {
      pathElements.push(this.node(level, position ^ 1));
      pathIndices.push(position & 1);
      position = position >> 1;
    }
    return { leafIndex, pathElements, pathIndices, root: this.root };
  }

  /** Merkle path for a commitment. Throws if it is not approved yet. */
  getPathFor(commitment: bigint): MerklePath {
    const i = this.indexOf(commitment);
    if (i === undefined) throw new Error("commitment is not in the approved set yet");
    return this.getPath(i);
  }

  /** Recomputes the root from a leaf and its path, the way the circuit does. */
  static computeRoot(hash: Hash2, leaf: bigint, path: Pick<MerklePath, "pathElements" | "pathIndices">): bigint {
    let current = leaf;
    for (let i = 0; i < path.pathElements.length; i++) {
      current = path.pathIndices[i] === 0 ? hash([current, path.pathElements[i]]) : hash([path.pathElements[i], current]);
    }
    return current;
  }
}

const hex = (x: bigint) => "0x" + x.toString(16).padStart(64, "0");

// ---------------------------------------------------------------------------------------------
// Reading DepositApproved events from the chain
// ---------------------------------------------------------------------------------------------

/** Anchor event discriminator for DepositApproved (from the IDL). */
export const DEPOSIT_APPROVED_DISCRIMINATOR = Uint8Array.from([229, 217, 230, 247, 42, 220, 160, 243]);

/**
 * Decodes the payload of a "Program data: <base64>" log line.
 * Layout after the 8-byte discriminator: pool (32) | commitment (32) | leaf_index u32 LE | root (32).
 * Returns undefined for any other event or a malformed payload.
 */
export function decodeDepositApproved(base64: string): (ApprovedEvent & { pool: Uint8Array }) | undefined {
  const data = Uint8Array.from(Buffer.from(base64, "base64"));
  if (data.length !== 8 + 32 + 32 + 4 + 32) return undefined;
  for (let i = 0; i < 8; i++) if (data[i] !== DEPOSIT_APPROVED_DISCRIMINATOR[i]) return undefined;
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const commitment = fromBytesBE(data.slice(40, 72));
  const root = fromBytesBE(data.slice(76, 108));
  if (!isCanonical(commitment) || !isCanonical(root)) return undefined;
  return { pool: data.slice(8, 40), commitment, leafIndex: view.getUint32(72, true), root };
}

/** Pulls every DepositApproved event for `pool` out of a transaction's log messages. */
export function parseApprovedLogs(logs: readonly string[], pool?: Uint8Array): ApprovedEvent[] {
  const prefix = "Program data: ";
  const out: ApprovedEvent[] = [];
  for (const line of logs) {
    if (!line.startsWith(prefix)) continue;
    const e = decodeDepositApproved(line.slice(prefix.length).trim());
    if (!e) continue;
    if (pool && !e.pool.every((b, i) => b === pool[i])) continue;
    out.push({ commitment: e.commitment, leafIndex: e.leafIndex, root: e.root });
  }
  return out;
}

/**
 * Reads all DepositApproved events for a pool by walking the pool account's transaction history.
 * Failed transactions are skipped. Pass `before` to continue an earlier walk. Public RPC nodes
 * only keep recent history, so a long-running service should keep the events it has seen.
 */
export async function fetchApprovedEvents(
  connection: Connection,
  pool: PublicKey,
  opts: { limit?: number; commitment?: "confirmed" | "finalized" } = {}
): Promise<ApprovedEvent[]> {
  const commitment = opts.commitment ?? "confirmed";
  const poolBytes = pool.toBytes();
  const events = new Map<number, ApprovedEvent>();
  let before: string | undefined;
  for (;;) {
    const sigs = await connection.getSignaturesForAddress(pool, { before, limit: opts.limit ?? 1000 }, commitment);
    if (sigs.length === 0) break;
    for (const s of sigs) {
      if (s.err) continue;
      const tx = await connection.getTransaction(s.signature, { commitment, maxSupportedTransactionVersion: 0 });
      if (!tx || tx.meta?.err) continue;
      for (const e of parseApprovedLogs(tx.meta?.logMessages ?? [], poolBytes)) events.set(e.leafIndex, e);
    }
    before = sigs[sigs.length - 1].signature;
    if (sigs.length < (opts.limit ?? 1000)) break;
  }
  return [...events.values()].sort((a, b) => a.leafIndex - b.leafIndex);
}

/** Convenience: fetch the events and rebuild the tree, checking every root against the chain. */
export async function rebuildTreeFromChain(connection: Connection, pool: PublicKey, depth: number = TREE_DEPTH): Promise<ApprovedTree> {
  return ApprovedTree.fromEvents(await fetchApprovedEvents(connection, pool), depth);
}

/** 32-byte big-endian root, as the program stores it. */
export function rootToBytes(root: bigint): Uint8Array {
  return toBytes32BE(root);
}
