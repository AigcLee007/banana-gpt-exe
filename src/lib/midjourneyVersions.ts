export const MIDJOURNEY_MODEL = 'Midjourney-全系列'
export const MIDJOURNEY_FAST_MODEL = 'Midjourney-v8.2-Fast'
export const MIDJOURNEY_LOW = 'Midjourney v8.2-Low'
export const MIDJOURNEY_HIGH = 'Midjourney v8.2-High'
export const MIDJOURNEY_VERSIONS = ['8.2', '8.1', '8', '7', '6.1', '6', '5.2', '5.1', '5'] as const
export const NIJI_VERSIONS = ['7', '6', '5'] as const

export function isLegacyMidjourneyModel(model: string) {
  return model === MIDJOURNEY_LOW || model === MIDJOURNEY_HIGH
}

export function isMidjourneyModel(model: string) {
  return model === MIDJOURNEY_MODEL || model === MIDJOURNEY_FAST_MODEL || isLegacyMidjourneyModel(model)
}

export function isFixedMidjourneyVersion(model: string) { return model === MIDJOURNEY_FAST_MODEL }

export function getMidjourneyApiPrefix(model: string) {
  if (!isMidjourneyModel(model)) throw new Error('未知的 Midjourney 模型')
  return isFixedMidjourneyVersion(model) ? 'mouxihub-midjourney-v82' : 'midjourney-v82'
}

/** Exact matches only: custom-provider profiles must opt in separately. */
export function migrateMidjourneyModel(model: string): string {
  return isLegacyMidjourneyModel(model) ? MIDJOURNEY_MODEL : model
}

export interface MidjourneyVersionParams {
  midjourneyVersion?: string
  midjourneyNijiVersion?: string
}

/** Read history without rewriting it; only exact old names imply an absent version. */
export function getMidjourneyTaskParams<T extends MidjourneyVersionParams>(task: {
  params: T
  apiModel?: string
  apiProvider?: string
  midjourney?: { version?: string; nijiVersion?: string }
}): T {
  if ((task.apiProvider ?? 'openai') !== 'openai' || !isMidjourneyModel(task.apiModel ?? '')) return task.params
  if (isFixedMidjourneyVersion(task.apiModel!)) return { ...task.params, midjourneyVersion: '8.2', midjourneyNijiVersion: undefined }
  if (task.params.midjourneyVersion !== undefined || task.params.midjourneyNijiVersion !== undefined) return task.params
  if (task.midjourney?.nijiVersion) return { ...task.params, midjourneyNijiVersion: task.midjourney.nijiVersion }
  if (task.midjourney?.version) return { ...task.params, midjourneyVersion: task.midjourney.version }
  return isLegacyMidjourneyModel(task.apiModel!) ? { ...task.params, midjourneyVersion: '8.2' } : task.params
}

export function resolveMidjourneyVersion(params: MidjourneyVersionParams): { version: string; niji_version?: never } | { version?: never; niji_version: string } {
  if (params.midjourneyVersion !== undefined && params.midjourneyNijiVersion !== undefined) throw new Error('Midjourney 与 Niji 版本字段互斥')
  if (params.midjourneyNijiVersion !== undefined) {
    if (!(NIJI_VERSIONS as readonly unknown[]).includes(params.midjourneyNijiVersion)) throw new Error('Niji 版本必须为字符串 7、6、5')
    return { niji_version: params.midjourneyNijiVersion }
  }
  const version = params.midjourneyVersion ?? '8.2'
  if (!(MIDJOURNEY_VERSIONS as readonly unknown[]).includes(version)) throw new Error('Midjourney 版本无效，必须使用支持的版本字符串')
  return { version }
}

export function getMidjourneyVersionLabel(params: MidjourneyVersionParams, historicalModel?: string): string | undefined {
  if (!isMidjourneyModel(historicalModel ?? '')) return undefined
  if (isFixedMidjourneyVersion(historicalModel!)) return 'Midjourney 8.2'
  if (params.midjourneyNijiVersion) return `Niji ${params.midjourneyNijiVersion}`
  if (params.midjourneyVersion) return `Midjourney ${params.midjourneyVersion}`
  return isLegacyMidjourneyModel(historicalModel!) ? 'Midjourney 8.2' : undefined
}

export const MIDJOURNEY_VERSION_OPTIONS = [
  ...MIDJOURNEY_VERSIONS.map(version => ({ label: `Midjourney ${version}`, value: `mj:${version}` })),
  ...NIJI_VERSIONS.map(version => ({ label: `Niji ${version}`, value: `niji:${version}` })),
]

export function getMidjourneyVersionOptions(model: string) {
  return isFixedMidjourneyVersion(model) ? [{label:'Midjourney 8.2',value:'mj:8.2'}] : MIDJOURNEY_VERSION_OPTIONS
}

export function resolveMidjourneyVersionForModel(params: MidjourneyVersionParams, model: string) {
  return isFixedMidjourneyVersion(model) ? {version:'8.2' as const,niji_version:undefined} : resolveMidjourneyVersion(params)
}

export function midjourneyVersionSelection(value: string): MidjourneyVersionParams {
  const [series, version] = value.split(':')
  const params = series === 'niji'
    ? { midjourneyVersion: undefined, midjourneyNijiVersion: version }
    : { midjourneyVersion: version, midjourneyNijiVersion: undefined }
  resolveMidjourneyVersion(params)
  return params
}
