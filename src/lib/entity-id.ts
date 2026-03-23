// src/lib/entity-id.ts
//
// Client-side entity ID generation matching the Rust convention:
// {prefix}_{5-char-base36}
// Uses crypto.getRandomValues for better entropy than Math.random.

const BASE36 = "0123456789abcdefghijklmnopqrstuvwxyz";

function randomBase36(len: number): string {
  const bytes = new Uint8Array(len);
  crypto.getRandomValues(bytes);
  let result = "";
  for (let i = 0; i < len; i++) {
    result += BASE36[bytes[i] % 36];
  }
  return result;
}

export function clipId(): string {
  return `c_${randomBase36(5)}`;
}

export function requestId(): string {
  return `r_${randomBase36(5)}`;
}

export function snapshotId(): string {
  return `n_${randomBase36(5)}`;
}
