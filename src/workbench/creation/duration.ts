// Chromium capture uses a streaming segment with unknown length and 1 ms ticks.
// Only extend that exact Info layout. Leave unfamiliar muxer output untouched.
export async function withDuration(blob: Blob, seconds: number) {
  const header = new Uint8Array(await blob.slice(0,512).arrayBuffer())
  const match = (i: number, ...pattern: number[]) => pattern.every((byte,j) => header[i+j] === byte)
  const segment = header.findIndex((_,i) => match(i,0x18,0x53,0x80,0x67,1,255,255,255,255,255,255,255))
  const info = segment+12
  if (segment < 0 || !match(info,0x15,0x49,0xa9,0x66)) return blob
  const size = header[info+4]
  const end = info+5+(size & 127)
  if (size < 128 || size >= 244 || !match(info+5,0x2a,0xd7,0xb1,0x83,0x0f,0x42,0x40) ||
      !match(end,0x16,0x54,0xae,0x6b)) return blob
  for (let i=info+5;i<end;i++) if (match(i,0x44,0x89)) return blob
  const duration = new Uint8Array(11)
  duration.set([0x44,0x89,0x88])
  new DataView(duration.buffer).setFloat64(3,seconds*1000)
  header[info+4] += duration.length
  return new Blob([header.slice(0,end),duration,blob.slice(end)],{type:blob.type})
}
