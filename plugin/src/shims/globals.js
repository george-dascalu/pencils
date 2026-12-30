// esbuild puts these in place of Node's global names, on the desktop also: there Obsidian has Node's own
// Buffer and process, and a test with them would hide what the phone does not have.
export const Buffer = {
  byteLength: (text) => new TextEncoder().encode(text).length,
  from(text, encoding) {
    if (encoding !== "base64") throw new Error(`The Buffer shim has no ${encoding}.`);
    return Uint8Array.from(atob(text), (letter) => letter.charCodeAt(0));
  },
};
export const process = { pid: 0, kill() {} };
