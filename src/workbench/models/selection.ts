export interface ModelDescriptor {
  modelId: string
  displayName: string
  protocol: 'responses' | 'messages' | 'gemini'
  capabilities: string[]
  engines: ('codex' | 'general')[]
}
export function selectModel(models: ModelDescriptor[], modelId: string, needsTools: boolean) {
  return (
    models.find(
      (m) => m.modelId === modelId && m.engines.length > 0 && (!needsTools || m.capabilities.includes('tools')),
    ) ?? null
  )
}
