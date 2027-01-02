// The runtime is prepended at build time. There is no preload bridge in this worker.
self.onmessage = async ({ data }) => {
  await self.runStudy(data)
  self.postMessage(self.studyReply)
}
