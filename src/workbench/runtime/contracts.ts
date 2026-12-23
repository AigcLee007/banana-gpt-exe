import type { ModelDescriptor } from '../models/selection'

export type StoredConnection = { mask: string; persistent: boolean }
export type ConnectionResult = StoredConnection & {
  authorized: number
  models: ModelDescriptor[]
  unchanged?: true
}
export interface WorkbenchEvent {
  runId: string
  seq: number
  kind: string
  payload: Record<string, unknown>
}
export interface RunRequest {
  profileId: string
  modelId: string
  projectId: string
  threadId: string
  runId: string
  input: string
  attachmentIds?: string[]
  mode: 'chat' | 'plan' | 'code' | 'agent'
  permission: 'default' | 'readOnly' | 'ask'
}
export type Decision = { runId: string; approvalId: string; decision: 'accept' | 'decline' }
type H3Ids = { localId: string; remoteId: string; profileId: string }
type H3Request = H3Ids & ({ apiKey: string } | { sealedH3: string })
export interface WorkbenchBridge {
  protectH3(
    task: Omit<H3Ids, 'remoteId'> & { remoteId: string | null; apiKey: string },
  ): Promise<string | null>
  reauthorizeH3(ids: H3Ids): Promise<string>
  sealH3(task: H3Request & { apiKey: string }): Promise<string>
  resumeH3(task: H3Request): ReturnType<WorkbenchBridge['pollH3']>
  downloadH3(task: H3Request): Promise<{ bytes: Uint8Array<ArrayBuffer>; mime: 'video/mp4' | 'video/webm' }>
  pollH3(task: H3Request): Promise<{
    status: 'queued' | 'running' | 'succeeded' | 'failed'
    progress: number
  }>
  connectionStatus(): Promise<StoredConnection | null>
  connect(key: string): Promise<ConnectionResult>
  disconnect(): Promise<void>
  refreshModels(): Promise<ConnectionResult>
  listModels(request: { profileId: string; refresh?: boolean }): Promise<ModelDescriptor[]>
  start(request: RunRequest): Promise<{ runId: string }>
  stop(runId: string): Promise<void>
  decide(answer: Decision): Promise<void>
  replay(runId: string, afterSeq: number): Promise<WorkbenchEvent[]>
  chooseProject(): Promise<{ projectId: string; label: string } | null>
  onEvent(listener: (event: WorkbenchEvent) => void): () => void
}
declare global {
  interface Window {
    workbench?: WorkbenchBridge
  }
}
