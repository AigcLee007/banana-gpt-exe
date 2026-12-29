// Resolve only packaged character maps, never a URL supplied by a PDF.
const maps = import.meta.glob<string>('/node_modules/pdfjs-dist/cmaps/*.bcmap', {
  eager:true, query:'?url&inline', import:'default',
})
export class LocalMaps {
  async fetch({name}:{name:string}) {
    const url = maps['/node_modules/pdfjs-dist/cmaps/'+name+'.bcmap']
    if (!url?.startsWith('data:')) throw Error('Missing local character map')
    return { cMapData:Uint8Array.from(atob(url.split(',')[1]),c=>c.charCodeAt(0)), isCompressed:true }
  }
}
