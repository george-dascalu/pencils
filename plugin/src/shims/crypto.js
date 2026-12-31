// node:crypto for the store: randomUUID, randomBytes and SHA-256 with no promise (Web Crypto has only a
// promise, and the store asks for a hash in the middle of its work).
const K = new Uint32Array(64), START = new Uint32Array(8);
for (let n = 2, found = 0; found < 64; n++) {
  let prime = true;
  for (let d = 2; d * d <= n; d++) if (n % d === 0) prime = false;
  if (!prime) continue;
  const part = (power) => ((n ** power) % 1) * 2 ** 32;
  if (found < 8) START[found] = part(1 / 2);
  K[found++] = part(1 / 3);
}
function sha256(bytes) {
  const size = bytes.length, whole = new Uint8Array(((size + 72) >> 6) << 6), view = new DataView(whole.buffer), H = START.slice(), W = new Uint32Array(64);
  whole.set(bytes);
  whole[size] = 128;
  view.setUint32(whole.length - 8, Math.floor(size / 2 ** 29));
  view.setUint32(whole.length - 4, size << 3);
  for (let at = 0; at < whole.length; at += 64) {
    for (let i = 0; i < 16; i++) W[i] = view.getUint32(at + i * 4);
    for (let i = 16; i < 64; i++) {
      const a = W[i - 15], b = W[i - 2];
      W[i] = W[i - 16] + W[i - 7] + ((a >>> 7 | a << 25) ^ (a >>> 18 | a << 14) ^ a >>> 3) + ((b >>> 17 | b << 15) ^ (b >>> 19 | b << 13) ^ b >>> 10);
    }
    let [a, b, c, d, e, f, g, h] = H;
    for (let i = 0; i < 64; i++) {
      const one = (h + ((e >>> 6 | e << 26) ^ (e >>> 11 | e << 21) ^ (e >>> 25 | e << 7)) + (e & f ^ ~e & g) + K[i] + W[i]) | 0;
      const two = (((a >>> 2 | a << 30) ^ (a >>> 13 | a << 19) ^ (a >>> 22 | a << 10)) + (a & b ^ a & c ^ b & c)) | 0;
      h = g; g = f; f = e; e = (d + one) | 0; d = c; c = b; b = a; a = (one + two) | 0;
    }
    [a, b, c, d, e, f, g, h].forEach((value, i) => { H[i] += value; });
  }
  return [...H].map((word) => word.toString(16).padStart(8, "0")).join("");
}
export function createHash(name) {
  if (name !== "sha256") throw new Error(`The crypto shim has no ${name}.`);
  const parts = [];
  const hash = {
    update(data) { parts.push(typeof data === "string" ? new TextEncoder().encode(data) : data); return hash; },
    digest(form) {
      if (form !== "hex") throw new Error("The crypto shim gives only hex.");
      if (parts.length === 1) return sha256(parts[0]);
      const all = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
      let at = 0;
      for (const part of parts) { all.set(part, at); at += part.length; }
      return sha256(all);
    },
  };
  return hash;
}
export const randomUUID = () => crypto.randomUUID();
export const randomBytes = (count) => crypto.getRandomValues(new Uint8Array(count));
