export type Launch = { prompt: string; image?: File; nonce: string; restore?: boolean; stepId?: string; seconds?: number; count?: number }
export type CreationProps = {
  session: string
  project: string
  task: string
  owner: string
  choice?: import('../TextChat').TextChoice
  locate?: { id: string }
  launch?: Launch
  onEdit: (file: File) => void
  onVideo: (file: File, prompt: string) => void
  onLibrary: () => void
}
