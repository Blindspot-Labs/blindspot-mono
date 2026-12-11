// The hashing and proving libraries expect Node-style globals (PRD section 7). Imported first, in the page and the worker.
import { Buffer } from "buffer";

const g = globalThis as unknown as { Buffer?: typeof Buffer; global?: unknown };
if (!g.Buffer) g.Buffer = Buffer;
if (!g.global) g.global = globalThis;

export {};
