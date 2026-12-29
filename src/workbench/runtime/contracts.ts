import type { ModelDescriptor } from '../models/selection'

export type StoredConnection = { mask: string; persistent: boolean }
export type TextTurn = { prompt: string; answer: string; status: 'running' | 'done' | 'error'; error: string }
export type TaskMode = 'chat' | 'general' | 'codex'
export type ProjectFolder = { id: string; label: string }
export type SelectedProject = { label: string; selection: string; writable: boolean; terminal: boolean; paused?: boolean }
export type CodePolicy = 'assist' | 'full' | 'host'
export type CodeGrant = { selection: string; access: 'read' | 'edit'; token?: string }
export type CodeList = {
  entries: { path: string; kind: 'file' | 'folder' }[]
  next: number | null
  truncated: boolean
}
export type CodeFile = { path: string; version: string; text: string; next: number | null }
export type CodeSearch = {
  matches: { path: string; line: number; excerpt: string; version: string; position: number; length: number; offsets: number[] }[]
  skipped: number
  truncated: boolean
}
export type CodeDiff = { added: number | null; removed: number | null; diff: string; truncated: boolean }
export type GitChange = CodeDiff & {
  path: string; kind: 'staged' | 'unstaged' | 'untracked'; status: 'A' | 'M' | 'D' | '?'
  eolInferred?: boolean; rawAdded?: number; rawRemoved?: number
}
export type CodeChange = CodeDiff & {
  id: string; runId: string; at: number; path: string; created: boolean
  deferred?: boolean; local?: boolean
  status: 'ready' | 'conflict' | 'unknown' | 'undone'
}
export type CommandInfo = { cwd?: string; hostAction?: 'open' | 'input' | 'read' | 'close' | 'run' | 'start' | 'stop' | 'status'; port?: number; id: string; runId: string; at: number; program: string; args: string[]; files?: number; skipped?: number; local?: boolean }
export type CodeCommand = CommandInfo & {
  status: 'unknown' | 'done'; stdout?: string; stderr?: string; exitCode?: number | null
  cancelled?: boolean; timedOut?: boolean; truncated?: boolean; durationMs?: number
  tests?: { total: number; passed: number; failed: number; skipped: number; cancelled: number; todo: number } | null
  incomplete?: boolean; summary?: string
}
export type CodeReview = {
  git: { status: 'ready' | 'none' | 'unavailable'; changes: GitChange[]; skipped: number; truncated: boolean }
  changes: CodeChange[]; commands: CodeCommand[]; truncated: boolean; spaceLow?: boolean
}
export type CodeView = { selection: string } & (
  { kind: 'list'; folder: string; offset: number } | { kind: 'read'; path: string; offset: number }
  | { kind: 'search'; query: string } | { kind: 'review' } | { kind: 'change'; id: string }
)
export type CodeApproval = { runId: string; approvalId: string; expires: number; label: string; local?: boolean } & (
  ({ kind: 'edit'; path: string; created: boolean } & CodeDiff)
  | { kind: 'command'; program: string; args: string[]; hostAction?: string; cwd?: string; prior?: { status: string; at: number; exitCode?: number | null }; files: number; skipped: number; timeoutMs: number }
)
export type LocalAction = { kind: 'test' | 'check' | 'script'; path: string }
  | { kind: 'edit'; path: string; version: string; text: string }
  | { kind:'site'; code:string; seconds:number; assets:{id:string;digest:string}[] }
export type LocalOperation = { selection: string; localId: string }
export type LocalProgress = Pick<TaskProgress, 'approval' | 'liveCommand'>
export type LocalResult = { failed: boolean; detail: string }
export type UndoRequest = { selection: string; runId: string; ids: string[] }
export type UndoResult = { id: string; path: string; status: 'undone' | 'conflict' | 'skipped' | 'unavailable' | 'unknown' }
// limit, spent, held and uncertain are micro-yuan. Rates are yuan per million tokens.
export type AgentBudget = { limit: number; input: number; output: number }
export type ReasoningEffort = 'low' | 'medium' | 'high'
export interface TaskSubmission {
  effort?: ReasoningEffort
  budget?: AgentBudget
  localId: string
  session: string
  task: string
  project: string
  turn: number
  model: string
  accountId: string
  mode: TaskMode
  documents: boolean
  code?: CodeGrant
  resume: string | null
}
export interface TaskProgress extends Pick<TaskSubmission, 'turn' | 'model' | 'mode' | 'documents'> {
  id: string
  protocol: ModelDescriptor['protocol']
  previousModel?: string
  status: 'running' | 'paused' | 'done'
  compressed: number
  compactions?: number
  contextSavedBytes?: number
  recovery?: { verified: number; review: number; more: number }
  duplicates?: number
  skippedCommands?: number
  work?: { phase: 'plan' | 'implement' | 'review' | 'advance' | 'redirect' | 'repair' | 'finish'
    edits: number; exits: number; issues: number; stale: number }
  interrupted?: boolean
  disconnected?: boolean
  restored?: number
  budget?: AgentBudget & { model: string; spent: number; held: number; uncertain: number }
  requests: number
  receipts?: { index: number; at: number; model: string; http?: number; digest?: string; input?: number; output?: number }[]
  priorRequests?: number
  priorTokens?: number
  inputTokens: number
  outputTokens: number
  plan: { step: string; status: 'pending' | 'in_progress' | 'completed' }[]
  activity: { name: string; detail: string; failed?: boolean; file?: string }[]
  code?: CodeGrant['access']
  codeGroup?: string
  approvalPolicy?: CodePolicy
  approval?: CodeApproval
  liveCommand?: CommandInfo & { stdout: string; stderr: string }
}
export type TextTask = { id: string; project: string; draft: string; turns: TextTurn[]; title?: string; archived?: boolean; opened?: number }
export type WorkspaceProject = { id: string; name: string; pinned?: boolean; archived?: boolean }
export type WorkspaceData = { active: string; projects: WorkspaceProject[]; tasks: TextTask[] }
export type AccountBalance = { total: number; used: number; remaining: number }
export type ConnectionResult = StoredConnection & {
  authorized: number
  models: ModelDescriptor[]
  previewNames?: string[]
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
export type H3Account = { accountId: string; mask: string }
export type H3Post = Omit<H3Ids,'remoteId'> & (
  { apiKey: string; accountId?: never } | { accountId: string; apiKey?: never }
) & {
  payload: {model:string; prompt:string; seconds:number; metadata:Record<string, unknown>}
    | {model:string; prompt?:string; seconds:string; aspect_ratio:string; resolution:string; images?:string[]; media?:{type:string;url:string}[]}
  files?: {field:string; name:string; mime:string; bytes:Uint8Array}[]
}
export type ImagePost = {
  localId: string
  accountId: string
  origin?: {session:string;task:string;project:string}
  fields: Record<string, unknown>
  files?: {field:string; bytes:Uint8Array; mime:string}[]
}
export type ImageFrame = {b64:string; partial:boolean; index?:number}
export type ProjectDocument = { ref:string; name:string; text:string; created:number; source:string }
export type SkillGrant = { token: string; refs: string[] }
export type LocalTool = {id:string; name:string}
export type TextCount = {lines:number; characters:number}
export type SkillAction = {kind:'mcpConnect'; token:string} | {kind:'mcpRun'|'mcpClose'; token:string; id:string} |
  {kind:'status'} | {kind:'grant'; refs:string[]} | {kind:'run'|'revoke'; token:string}
export type SkillDocument = Pick<ProjectDocument, 'name'|'text'>
export type DocumentEntry = Omit<ProjectDocument,'text'> & { length:number }
export type DocumentAction = {kind:'list'} | {kind:'read'|'remove'; ref:string} | {kind:'add'; name:string; text:string}
export type DesktopProgress={state:'waiting'|'typing'|'paused'|'cancelled'|'verified'|'blocked';count:number}
export interface WorkbenchBridge {
  desktopAvailable?: boolean
  desktopAction?(session:string,task:string,request:{kind:'start';text:string;click:boolean}|{kind:'stop'|'pause'},
    onProgress?:(state:DesktopProgress)=>void):Promise<DesktopProgress|boolean>
  creationDraft(session:string, task:string, project:string, kind:'image'|'video'|'plan'|'canvas', value?:string): Promise<string|null>
  officeDocument(session:string, task:string, project:string, action:
    {kind:'read'; name:string; bytes:Uint8Array} | {kind:'export'; token:string; format:'pptx'|'pdf'; cover?:Uint8Array}):
    Promise<{error?:string; text?:string; bytes?:Uint8Array}>
  projectSkill<A extends SkillAction>(session:string, task:string, project:string, action:A):
    Promise<A extends {kind:'mcpConnect'} ? LocalTool : A extends {kind:'mcpRun'} ? TextCount[] :
      A extends {kind:'run'} ? SkillDocument[] : A extends {kind:'grant'} ? SkillGrant : SkillGrant | null>
  projectDocuments<A extends DocumentAction>(session:string, task:string, project:string, action:A):
    Promise<A extends {kind:'list'} ? DocumentEntry[] : A extends {kind:'read'} ? ProjectDocument : A extends {kind:'remove'} ? boolean : string>
  imageAccount(): Promise<{accountId:string; mask:string}>
  agentAccount(): Promise<{accountId:string; mask:string}>
  openWorkspace(): Promise<{session: string; mediaPartition?: string; data: WorkspaceData | null; folders?: ProjectFolder[]}>
  saveWorkspace(session: string, data: WorkspaceData): Promise<void>
  saveDraft(session: string, id: string, draft: string): Promise<void>
  saveReply(session: string, id: string, patch: { count: number; offset: number; delta: string; status: TextTurn['status']; error: string }): Promise<void>
  textOptions(session: string): Promise<{
    accountId: string; mask: string; models: string[]
    options: (Pick<ModelDescriptor, 'modelId' | 'displayName' | 'protocol'> & {
      agentOnly?: boolean; coreUnavailable?: boolean
    })[]
    agents: { modelId: string; mode: Exclude<TaskMode,'chat'>; preview: boolean }[]
    preview: string[]
  }>
  taskProgress(session: string, task: string): Promise<TaskProgress | null>
  taskTimeline(session: string, task: string): Promise<TaskProgress[]>
  submitTask(job: TaskSubmission, onDelta: (text: string) => void, onProgress: (progress: TaskProgress) => void):
    Promise<{ text: string; inputTokens?: number; outputTokens?: number; toolCalls?: number }>
  submitAgentText(job: {
    localId: string
    accountId: string
    imageId: string
    model: string
    input: unknown
    instructions: string
    tools: Record<string, unknown>[]
  }): Promise<import('../../types').ResponsesApiResponse>
  submitAgentText(job: {
    localId: string
    accountId: string
    model: string
    input: { role: 'user' | 'assistant'; content: string }[]
  }, onDelta?: (text: string) => void): Promise<{ text: string }>
  cancelAgentText(id: string): Promise<void>
  submitImage(job: ImagePost): Promise<ImageFrame | {midjourneyId:string;failed?:boolean} | {rejected:number} |
    {partial:false; images:{mime:'image/png'|'image/jpeg'|'image/webp'; b64:string}[]}>
  nextImage(localId:string): Promise<ImageFrame>
  cancelImage(localId:string): Promise<void>
  h3Account(): Promise<H3Account>
  submitH3(task: H3Post): Promise<{rejected:number} | {remoteTaskId:string; status:'queued'|'running'; sealedH3?:string}>
  cancelH3(localId:string): Promise<void>
  h3Receipt(ids: Omit<H3Ids,'remoteId'>): Promise<string | null>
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
  importProfile(key: string): Promise<ConnectionResult>
  cancelConnect(): Promise<boolean>
  disconnect(): Promise<void>
  refreshModels(): Promise<ConnectionResult>
  queryBalance(): Promise<AccountBalance>
  listModels(request: { profileId: string; refresh?: boolean }): Promise<ModelDescriptor[]>
  start(request: RunRequest): Promise<{ runId: string }>
  startExample(id: string, scenario: import('../toolSimulation').Scenario): Promise<{ runId: string }>
  resumeExample(id: string): Promise<void>
  stop(runId: string): Promise<void>
  decide(answer: Decision): Promise<void>
  replay(runId: string, afterSeq: number): Promise<WorkbenchEvent[]>
  previewLocalAsset(storage: 'images' | 'media', id: string): Promise<{
    preview: string, width: number, height: number, digest: string, durationMs: number | null
  } | null>
  removeProjectAsset(session: string, task: string, project: string, assetId: string): Promise<boolean>
  bindProjectAsset(session: string, task: string, project: string, storage: 'images' | 'media', id: string,
    digest: string): Promise<{ added: boolean, page: number }>
  listProjectAssets(session: string, task: string, page: number): Promise<{
    items: import('../media/assets').AssetLink[]
    more: boolean
  }>
  chooseProject(session: string, task: string): Promise<SelectedProject | null>
  openFolderProject(session: string, task: string): Promise<ProjectFolder | null>
  restoreProject(session: string, task: string): Promise<SelectedProject | null>
  setProjectReading(session: string, task: string, action: { selection: string; enabled: boolean }): Promise<SelectedProject>
  codeView<A extends CodeView>(session: string, task: string, action: A): Promise<
    A extends {kind:'list'} ? CodeList : A extends {kind:'search'} ? CodeSearch : A extends {kind:'read'} ? CodeFile :
      A extends {kind:'change'} ? CodeDiff : CodeReview>
  projectService(session: string, task: string, request: { action: 'status' | 'stop' | 'read' | 'open' | 'close'; token: string } | { action: 'input'; token: string; line: string }):
    Promise<{ port: number; running: boolean; stdout: string; stderr: string }>
  codePolicy(session: string, task: string, request: { revoke: string } | {
    selection: string; accountId: string; model: string; policy: CodePolicy
  }): Promise<string | null>
  codeDecision(session: string, task: string, reply: Decision): Promise<boolean>
  runLocalCode(session: string, task: string, request: LocalOperation & LocalAction, onProgress: (progress: LocalProgress) => void):
    Promise<LocalResult>
  stopLocalCode(session: string, task: string, request: LocalOperation): Promise<boolean>
  undoCode(session: string, task: string, request: UndoRequest): Promise<UndoResult[]>
  previewProject(session: string, task: string): Promise<{
    entries: { name: string; kind: 'folder' | 'file' }[]
    truncated: boolean
    limit?: 'scan' | 'display'
  }>
  releaseProject(session: string, task: string): Promise<void>
  leaveWorkspace(session: string): Promise<void>
  onEvent(listener: (event: WorkbenchEvent) => void): () => void
}
declare global {
  interface Window {
    workbench?: WorkbenchBridge
  }
}
