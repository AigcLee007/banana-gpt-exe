// A private one-shot port to the isolated preload. The page cannot submit metadata.
function verifyLocal(frame, storage, id, digest, origin, includeBytes=false) {
  const { MessageChannelMain } = require('electron')
  const { port1, port2 } = new MessageChannelMain()
  return new Promise((resolve, reject) => {
    const timer = setTimeout(fail, 20000)
    function fail() {
      clearTimeout(timer)
      port1.close()
      reject(Error('Unavailable asset'))
    }
    port1.once('message', ({ data }) => {
      if (!data || (!includeBytes && data.digest !== digest)) return fail()
      clearTimeout(timer)
      port1.close()
      if(includeBytes)return resolve(data)
      const { mime, width, height, durationMs } = data
      resolve({ assetId: (storage === 'images' ? 'image:' : 'media:') + id, storage, storageId: id,
        outputIndex: 0, mime, width, height, durationMs, coverId: storage === 'media' ? id : null })
    })
    port1.start()
    try { frame.postMessage('workbench:verifyLocal', { storage, id, origin, includeBytes }, [port2]) }
    catch { port2.close(); fail() }
  })
}
module.exports = { verifyLocal }
