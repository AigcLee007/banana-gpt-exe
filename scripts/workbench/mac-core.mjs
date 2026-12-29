import { open } from 'node:fs/promises'

// The pinned Codex archives contain thin little-endian 64-bit executables.
// Validate the Mach-O CPU independently of the filename and digest table.
export async function verifyMacCore(file, target) {
  const expected = { 'darwin-arm64': 0x0100000c, 'darwin-x64': 0x01000007 }[target]
  const handle = await open(file, 'r')
  try {
    const header = Buffer.alloc(32)
    const { bytesRead } = await handle.read(header, 0, header.length, 0)
    if (bytesRead !== header.length || header.readUInt32LE(0) !== 0xfeedfacf ||
        header.readUInt32LE(4) !== expected || header.readUInt32LE(12) !== 2)
      throw Error('Expected a Mach-O executable for ' + target)
  } finally { await handle.close() }
}
