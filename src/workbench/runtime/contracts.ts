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
export type Decision = { runId: string, approvalId: string, decision: 'accept' | 'decline' }
export interface WorkbenchBridge {
  start(request: RunRequest): Promise<{ runId: string }>
  stop(runId: string): Promise<void>
  decide(answer: Decision): Promise<void>
  replay(runId: string, afterSeq: number): Promise<WorkbenchEvent[]>
  chooseProject(): Promise<{ projectId: string, label: string } | null>
  onEvent(listener: (event: WorkbenchEvent) => void): () => void
}
declare global { interface Window { workbench?: WorkbenchBridge } }
