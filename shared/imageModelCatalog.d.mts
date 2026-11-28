export type CatalogScope = 'gallery' | 'agent'
export type CatalogVisibility = Record<CatalogScope, boolean>
export interface CatalogLine { model: string; label: string; shortLabel: string; visibleIn: CatalogVisibility }
export interface CatalogFamily { id: string; label: string; visibleIn: CatalogVisibility; lines: CatalogLine[] }
export interface ImageModelCatalog { schemaVersion: 1; families: CatalogFamily[] }
export function parseImageModelCatalog(value: unknown): ImageModelCatalog | null
