import type { ModelDescriptor } from '../models/selection'

export type StoredConnection = { mask: string; persistent: boolean }
export type ConnectionResult = StoredConnection & { authorized: number; models: ModelDescriptor[]; unchanged?: true }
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
export interface WorkbenchBridge {
  pollH3(task: { localId: string; remoteId: string; profileId: string; apiKey: string }): Promise<{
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
