import { getBananaModelById } from './bananaModels'
import { isSeedream55Model, isSeedream55VisionaryModel } from './seedream55'

import { isMidjourneyModel } from './midjourneyVersions'
export { isMidjourneyModel, MIDJOURNEY_MODEL, MIDJOURNEY_LOW, MIDJOURNEY_HIGH } from './midjourneyVersions'
const RATIOS = ['1:1', '3:2', '2:3', '4:3', '3:4', '5:4', '4:5', '16:9', '9:16', '21:9'] as const

export function getMidjourneyRatios(_model?: string): readonly string[] {
  return RATIOS
}

export function getImageReferenceLimit(model: string): number {
  if (isSeedream55VisionaryModel(model)) return 9
  if (isSeedream55Model(model)) return 10
  const entry = getBananaModelById(model)
  if (entry?.providerRoute === 'visionary-images') return entry.familyId === 'nano-banana-2.1' ? 9 : 13
  return isMidjourneyModel(model) ? 5 : 16
}
