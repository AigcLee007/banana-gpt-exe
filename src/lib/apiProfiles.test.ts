import { describe, expect, it } from 'vitest'
import {
  DEFAULT_RESPONSES_MODEL,
  DEFAULT_FAL_BASE_URL,
  DEFAULT_FAL_MODEL,
  DEFAULT_IMAGES_MODEL,
  DEFAULT_OPENAI_PROFILE_ID,
  DEFAULT_SETTINGS,
  createDefaultOpenAIProfile,
  createDefaultFalProfile,
  findEquivalentApiProfile,
  importCustomProviderDefinitionFromJson,
  importCustomProviderSettingsFromJson,
  mergeImportedSettings,
  mergePortalProfile,
  redactManagedKeys,
  normalizeSettings,
  switchApiProfileProvider,
} from './apiProfiles'

describe('mergeImportedSettings', () => {
  it('replaces retired Seedream 5 Pro selections with the Seedream 5.5 official line', () => {
    const former = createDefaultOpenAIProfile({ model: 'seedream-5-pro' })
    const merged = mergeImportedSettings(DEFAULT_SETTINGS, {
      profiles: [former], activeProfileId: former.id, agentImageModel: 'seedream-5-pro',
    })
    expect(merged.model).toBe('seedream-v5.5')
    expect(merged.agentImageModel).toBe('seedream-v5.5')
  })
  it('restores retired Flare choices with the corresponding Sunburst lines', () => {
    const gallery = createDefaultOpenAIProfile({ model: 'gpt-image-2.5-flare' })
    const responses = createDefaultOpenAIProfile({
      id: 'responses', apiMode: 'responses', model: 'gpt-6.1-sol', imageGenerationModel: 'gpt-image-2.6-flare-1k',
    })
    const merged = mergeImportedSettings(DEFAULT_SETTINGS, {
      profiles: [gallery, responses], activeProfileId: gallery.id, agentImageModel: 'gpt-image-2.6-flare',
    })

    expect(merged.model).toBe('gpt-image-2.5-sunburst')
    expect(merged.agentImageModel).toBe('gpt-image-2.6-sunburst')
    expect(merged.profiles.find(profile => profile.id === responses.id)).toMatchObject({
      model: 'gpt-6.1-sol', imageGenerationModel: 'gpt-image-2.6-sunburst-1k',
    })
  })

  it('restores retired gallery and Agent selections to the default image model', () => {
    const former = createDefaultOpenAIProfile({ model: 'openai/gemini-3.1-flash-image-preview' })
    const lite = createDefaultOpenAIProfile({ id: 'lite', model: 'Nano Banana 2 Lite' })
    const current = createDefaultOpenAIProfile({ id: 'current', model: 'nano-banana-2.1-T3' })
    const merged = mergeImportedSettings(DEFAULT_SETTINGS, {
      profiles: [former, lite, current],
      activeProfileId: former.id,
      agentImageModel: 'gemini-3.1-flash-lite-image',
    })

    expect(merged.model).toBe(DEFAULT_IMAGES_MODEL)
    expect(merged.agentImageModel).toBe(DEFAULT_IMAGES_MODEL)
    expect(merged.profiles.find(profile => profile.id === lite.id)?.model).toBe(DEFAULT_IMAGES_MODEL)
    expect(merged.profiles.find(profile => profile.id === current.id)?.model).toBe(current.model)
  })

  it('keeps profiles with different image tools or SVG authoring models distinct', () => {
    const first = createDefaultOpenAIProfile({ id: 'one', apiMode: 'responses', model: 'gpt-6.1-sol', imageGenerationModel: 'gpt-image-2.6-sunburst', svgModel: 'gpt-6.1-sol' })
    const current = normalizeSettings({ ...DEFAULT_SETTINGS, profiles: [first], activeProfileId: first.id })
    const merged = mergeImportedSettings(current, { profiles: [
      { ...first, id: 'two', imageGenerationModel: 'gpt-image-2.6-sunburst-better' },
      { ...first, id: 'three', svgModel: 'gpt-6-luna' },
    ] })
    expect(merged.profiles).toHaveLength(3)
  })
  it('restores separate authoring and image tool models after switching providers', () => {
    const original = createDefaultOpenAIProfile({ imageGenerationModel: 'gpt-image-2.6-sunburst', svgModel: 'gpt-6.1-sol' })
    const fal = switchApiProfileProvider(original, 'fal')
    const changed = normalizeSettings({ profiles: [{ ...fal, imageGenerationModel: 'other', svgModel: 'gpt-6-luna' }] }).profiles[0]
    expect(switchApiProfileProvider(changed, 'openai')).toMatchObject({ imageGenerationModel: 'gpt-image-2.6-sunburst', svgModel: 'gpt-6.1-sol' })
  })
  it('replaces the default OpenAI profile with legacy imported settings when current settings are untouched', () => {
    const merged = mergeImportedSettings(DEFAULT_SETTINGS, {
      baseUrl: 'https://api.example.com/v1',
      apiKey: 'imported-key',
      model: 'imported-model',
      timeout: 120,
      apiMode: 'responses',
      codexCli: true,
      apiProxy: true,
    })

    expect(merged.profiles).toHaveLength(1)
    expect(merged.activeProfileId).toBe(DEFAULT_OPENAI_PROFILE_ID)
    expect(merged.profiles[0]).toMatchObject({
      id: DEFAULT_OPENAI_PROFILE_ID,
      provider: 'openai',
      baseUrl: 'https://api.example.com/v1',
      apiKey: 'imported-key',
      model: 'imported-model',
      timeout: 120,
      apiMode: 'responses',
      codexCli: true,
      apiProxy: true,
    })
  })

  it('replaces the default provider list with imported profiles when current settings are untouched', () => {
    const merged = mergeImportedSettings(DEFAULT_SETTINGS, {
      profiles: [
        {
          id: 'imported-openai',
          name: 'Imported OpenAI',
          provider: 'openai',
          baseUrl: 'https://api.example.com/v1',
          apiKey: 'openai-key',
          model: DEFAULT_IMAGES_MODEL,
          timeout: 300,
          apiMode: 'images',
          codexCli: false,
          apiProxy: false,
        },
        {
          id: 'imported-fal',
          name: 'Imported fal',
          provider: 'fal',
          baseUrl: DEFAULT_FAL_BASE_URL,
          apiKey: 'fal-key',
          model: DEFAULT_FAL_MODEL,
          timeout: 300,
          apiMode: 'images',
          codexCli: false,
          apiProxy: false,
        },
      ],
      activeProfileId: 'imported-fal',
    })

    expect(merged.profiles.map((profile) => profile.id)).toEqual(['imported-openai', 'imported-fal'])
    expect(merged.activeProfileId).toBe('imported-fal')
  })

  it('deduplicates imported profiles when replacing untouched default settings', () => {
    const merged = mergeImportedSettings(DEFAULT_SETTINGS, {
      profiles: [
        {
          id: 'imported-openai-a',
          name: 'Imported OpenAI A',
          provider: 'openai',
          baseUrl: 'https://api.example.com/v1',
          apiKey: 'openai-key',
          model: DEFAULT_IMAGES_MODEL,
          timeout: 300,
          apiMode: 'images',
          codexCli: false,
          apiProxy: false,
        },
        {
          id: 'imported-openai-b',
          name: 'Imported OpenAI B',
          provider: 'openai',
          baseUrl: 'https://api.example.com/v1/',
          apiKey: 'openai-key',
          model: DEFAULT_IMAGES_MODEL,
          timeout: 600,
          apiMode: 'images',
          codexCli: true,
          apiProxy: true,
        },
      ],
      activeProfileId: 'imported-openai-b',
    })

    expect(merged.profiles).toHaveLength(1)
    expect(merged.profiles[0].id).toBe('imported-openai-a')
    expect(merged.activeProfileId).toBe('imported-openai-a')
  })

  it('appends imported legacy settings as a new profile when current settings are customized', () => {
    const current = mergeImportedSettings(DEFAULT_SETTINGS, {
      baseUrl: 'https://current.example.com/v1',
      apiKey: 'current-key',
      model: 'current-model',
    })
    const merged = mergeImportedSettings(current, {
      baseUrl: 'https://imported.example.com/v1',
      apiKey: 'imported-key',
      model: 'imported-model',
    })

    expect(merged.profiles).toHaveLength(2)
    expect(merged.activeProfileId).toBe(DEFAULT_OPENAI_PROFILE_ID)
    expect(merged.profiles[0]).toMatchObject({ apiKey: 'current-key', model: 'current-model' })
    expect(merged.profiles[1]).toMatchObject({
      provider: 'openai',
      baseUrl: 'https://imported.example.com/v1',
      apiKey: 'imported-key',
      model: 'imported-model',
    })
    expect(merged.profiles[1].id).not.toBe(DEFAULT_OPENAI_PROFILE_ID)
  })

  it('appends imported profiles as new profiles when current settings are customized', () => {
    const current = mergeImportedSettings(DEFAULT_SETTINGS, {
      baseUrl: 'https://current.example.com/v1',
      apiKey: 'current-key',
      model: 'current-model',
    })
    const merged = mergeImportedSettings(current, {
      profiles: [
        {
          id: 'imported-openai',
          name: 'Imported OpenAI',
          provider: 'openai',
          baseUrl: 'https://imported.example.com/v1',
          apiKey: 'imported-key',
          model: DEFAULT_IMAGES_MODEL,
          timeout: 300,
          apiMode: 'images',
          codexCli: false,
          apiProxy: false,
        },
        {
          id: 'imported-fal',
          name: 'Imported fal',
          provider: 'fal',
          baseUrl: DEFAULT_FAL_BASE_URL,
          apiKey: 'fal-key',
          model: DEFAULT_FAL_MODEL,
          timeout: 300,
          apiMode: 'images',
          codexCli: false,
          apiProxy: false,
        },
      ],
      activeProfileId: 'imported-fal',
    })

    expect(merged.profiles).toHaveLength(3)
    expect(merged.activeProfileId).toBe(DEFAULT_OPENAI_PROFILE_ID)
    expect(merged.profiles[0]).toMatchObject({ apiKey: 'current-key', model: 'current-model' })
    expect(merged.profiles[1]).toMatchObject({ name: 'Imported OpenAI', provider: 'openai', apiKey: 'imported-key' })
    expect(merged.profiles[2]).toMatchObject({ name: 'Imported fal', provider: 'fal', apiKey: 'fal-key' })
    expect(new Set(merged.profiles.map((profile) => profile.id)).size).toBe(3)
  })

  it('skips imported profiles that already exist in current customized settings', () => {
    const current = mergeImportedSettings(DEFAULT_SETTINGS, {
      baseUrl: 'https://current.example.com/v1',
      apiKey: 'current-key',
      model: 'current-model',
    })
    const merged = mergeImportedSettings(current, {
      profiles: [
        {
          id: 'duplicate-openai',
          name: 'Duplicate OpenAI',
          provider: 'openai',
          baseUrl: 'https://current.example.com/v1/',
          apiKey: 'current-key',
          model: 'current-model',
          timeout: 600,
          apiMode: 'images',
          codexCli: true,
          apiProxy: true,
        },
        {
          id: 'new-fal',
          name: 'New fal',
          provider: 'fal',
          baseUrl: DEFAULT_FAL_BASE_URL,
          apiKey: 'fal-key',
          model: DEFAULT_FAL_MODEL,
          timeout: 300,
          apiMode: 'images',
          codexCli: false,
          apiProxy: false,
        },
      ],
    })

    expect(merged.profiles).toHaveLength(2)
    expect(merged.profiles[0]).toMatchObject({ apiKey: 'current-key', model: 'current-model' })
    expect(merged.profiles[1]).toMatchObject({ provider: 'fal', apiKey: 'fal-key', model: DEFAULT_FAL_MODEL })
  })

  it('reuses an existing keyed profile when importing the same custom profile without an API key', () => {
    const current = mergeImportedSettings(DEFAULT_SETTINGS, {
      customProviders: [{
        id: 'custom-json',
        name: 'Custom JSON',
        submit: {
          path: 'images/generations',
          method: 'POST',
          contentType: 'json',
          body: { model: '$profile.model', prompt: '$prompt' },
          result: { imageUrlPaths: ['data.*.url'], b64JsonPaths: [] },
        },
      }],
      profiles: [{
        id: 'existing-custom',
        name: 'Existing Custom',
        provider: 'custom-json',
        baseUrl: 'https://custom.example.com/v1',
        apiKey: 'existing-key',
        model: 'custom-model',
        timeout: 300,
        apiMode: 'images',
        codexCli: false,
        apiProxy: false,
      }],
      activeProfileId: 'existing-custom',
    })
    const imported = normalizeSettings({
      customProviders: [{
        id: 'custom-json',
        name: 'Custom JSON',
        submit: {
          path: 'images/generations',
          method: 'POST',
          contentType: 'json',
          body: { model: '$profile.model', prompt: '$prompt' },
          result: { imageUrlPaths: ['data.*.url'], b64JsonPaths: [] },
        },
      }],
      profiles: [{
        id: 'imported-custom',
        name: 'Imported Custom',
        provider: 'custom-json',
        baseUrl: 'https://custom.example.com/v1',
        apiKey: '',
        model: 'custom-model',
        timeout: 300,
        apiMode: 'images',
        codexCli: false,
        apiProxy: false,
      }],
    })
    const merged = mergeImportedSettings(current, imported)
    const match = findEquivalentApiProfile(merged, imported.profiles[0], imported.customProviders)

    expect(merged.profiles).toHaveLength(1)
    expect(match?.id).toBe('existing-custom')
  })

  it('does not replace existing custom providers when only the default profile remains', () => {
    const current = normalizeSettings({
      ...DEFAULT_SETTINGS,
      customProviders: [{
        id: 'custom-existing',
        name: 'Existing Provider',
        submit: { path: 'images/generations' },
      }],
    })
    const merged = mergeImportedSettings(current, {
      customProviders: [{
        id: 'custom-imported',
        name: 'Imported Provider',
        submit: { path: 'images/generations' },
      }],
      profiles: [{
        id: 'imported-custom',
        name: 'Imported Custom',
        provider: 'custom-imported',
        baseUrl: 'https://custom.example.com/v1',
        apiKey: '',
        model: 'custom-model',
        timeout: 300,
        apiMode: 'images',
        codexCli: false,
        apiProxy: false,
      }],
    })

    expect(merged.customProviders.map((provider) => provider.id)).toEqual(['custom-existing', 'custom-imported'])
    expect(merged.profiles).toHaveLength(2)
  })

  it('appends imported custom providers and keeps imported custom profile references', () => {
    const current = mergeImportedSettings(DEFAULT_SETTINGS, {
      baseUrl: 'https://current.example.com/v1',
      apiKey: 'current-key',
      model: 'current-model',
    })
    const merged = mergeImportedSettings(current, {
      customProviders: [{
        id: 'custom-json',
        name: 'Custom JSON',
        submit: {
          path: 'images/generations',
          method: 'POST',
          contentType: 'json',
          body: { model: '$profile.model', prompt: '$prompt' },
          result: { imageUrlPaths: ['data.*.url'], b64JsonPaths: [] },
        },
      }],
      profiles: [{
        id: 'imported-custom',
        name: 'Imported Custom',
        provider: 'custom-json',
        baseUrl: 'https://custom.example.com/v1',
        apiKey: 'custom-key',
        model: 'custom-model',
        timeout: 300,
        apiMode: 'images',
        codexCli: false,
        apiProxy: false,
      }],
    })

    expect(merged.customProviders).toHaveLength(1)
    expect(merged.customProviders[0]).toMatchObject({ id: 'custom-json', name: 'Custom JSON' })
    expect(merged.profiles).toHaveLength(2)
    expect(merged.profiles[1]).toMatchObject({
      name: 'Imported Custom',
      provider: 'custom-json',
      apiKey: 'custom-key',
      model: 'custom-model',
    })
  })
})

describe('mergePortalProfile', () => {
  it('overrides the managed profile while preserving user profiles', () => {
    const current = normalizeSettings({
      profiles: [
        createDefaultOpenAIProfile({ id: 'default-openai', apiKey: 'old-key' }),
        createDefaultOpenAIProfile({ id: 'user-profile', name: '我的渠道', apiKey: 'user-key' }),
      ],
      activeProfileId: 'user-profile',
    })

    const merged = mergePortalProfile(current, {
      baseUrl: '/gw/v1',
      key: 'sk-runtime-only',
      portalName: 'AITTO Studio',
      lockProfile: true,
    })

    expect(merged.agentTextModel).toBe('gpt-6-astra')
    expect(merged.activeProfileId).toBe('portal-managed')
    expect(merged.profiles).toHaveLength(3)
    expect(merged.profiles[0]).toMatchObject({
      id: 'portal-managed',
      name: 'AITTO Studio',
      baseUrl: '/gw/v1',
      apiKey: 'sk-runtime-only',
      model: 'gpt-image-2',
      apiMode: 'images',
      locked: true,
    })
    expect(merged.profiles[1]).toMatchObject({ id: 'default-openai', apiKey: 'old-key' })
    expect(merged.profiles[2]).toMatchObject({ id: 'user-profile', apiKey: 'user-key' })
  })

  it('replaces only the untouched placeholder and does not duplicate the managed profile', () => {
    const bootstrap = { baseUrl: '/gw/v1', key: 'runtime-placeholder' }
    const first = mergePortalProfile(DEFAULT_SETTINGS, bootstrap)
    const refreshed = mergePortalProfile(first, { ...bootstrap, key: 'rotated-placeholder' })
    expect(refreshed.profiles).toHaveLength(1)
    expect(refreshed.profiles[0].apiKey).toBe('rotated-placeholder')
  })
})

describe('redactManagedKeys', () => {
  it('removes managed credentials from backups while preserving custom and standalone settings', () => {
    const standalone = normalizeSettings({ apiKey: 'custom-placeholder' })
    expect(redactManagedKeys(standalone)).toBe(standalone)
    const settings = mergePortalProfile(standalone, { baseUrl: '/gw/v1', key: 'managed-placeholder' })
    const redacted = redactManagedKeys(settings)
    expect(redacted.apiKey).toBe('')
    expect(redacted.profiles.find(p => p.id === 'portal-managed')?.apiKey).toBe('')
    expect(redacted.profiles.find(p => p.id === 'default-openai')?.apiKey).toBe('custom-placeholder')
    expect(settings.apiKey).toBe('managed-placeholder')
  })
})

describe('custom providers', () => {
  it('normalizes custom provider definitions and keeps custom profiles', () => {
    const settings = normalizeSettings({
      customProviders: [{
        id: 'custom-async',
        name: 'Custom Async',
        template: 'openai-compatible-async',
        generationPath: '/v1/images/generations',
        editPath: '/v1/images/edits',
        taskPath: '/v1/images/tasks/{task_id}',
      }],
      profiles: [{
        id: 'profile-custom',
        name: 'Custom Profile',
        provider: 'custom-async',
        baseUrl: 'https://api.example.com/v1',
        apiKey: 'key',
        model: 'model',
        timeout: 60,
        apiMode: 'images',
        codexCli: false,
        apiProxy: false,
      }],
      activeProfileId: 'profile-custom',
    })

    expect(settings.customProviders[0]).toMatchObject({
      id: 'custom-async',
      template: 'http-image',
      submit: {
        path: 'images/generations',
        query: { async: 'true' },
        taskIdPath: 'data',
      },
      editSubmit: {
        path: 'images/edits',
        query: { async: 'true' },
        taskIdPath: 'data',
      },
      poll: {
        path: 'images/tasks/{task_id}',
      },
    })
    expect(settings.profiles[0].provider).toBe('custom-async')
  })

  it('normalizes an Apimart-style task manifest', () => {
    const provider = importCustomProviderDefinitionFromJson(JSON.stringify({
      name: 'Apimart GPT-Image-2',
      template: 'http-image',
      submit: {
        path: '/v1/images/generations',
        method: 'POST',
        contentType: 'json',
        body: {
          model: '$profile.model',
          prompt: '$prompt',
          n: '$params.n',
          size: '$params.size',
          resolution: '2k',
          image_urls: '$inputImages.dataUrls',
        },
        taskIdPath: 'data.0.task_id',
      },
      poll: {
        path: '/v1/tasks/{task_id}',
        method: 'GET',
        query: { language: 'zh' },
        statusPath: 'data.status',
        successValues: ['completed'],
        failureValues: ['failed', 'cancelled'],
        result: {
          imageUrlPaths: ['data.result.images.*.url.*'],
        },
      },
    }))

    expect(provider).toMatchObject({
      template: 'http-image',
      submit: {
        path: 'images/generations',
        taskIdPath: 'data.0.task_id',
      },
      poll: {
        path: 'tasks/{task_id}',
        query: { language: 'zh' },
        successValues: ['completed'],
        result: {
          imageUrlPaths: ['data.result.images.*.url.*'],
        },
      },
    })
  })

  it('imports wrapped custom provider settings with profiles', () => {
    const imported = importCustomProviderSettingsFromJson(JSON.stringify({
      customProviders: [{
        id: 'custom-json',
        name: 'Custom JSON',
        submit: {
          path: 'images/generations',
          method: 'POST',
          contentType: 'json',
          body: { model: '$profile.model', prompt: '$prompt' },
          result: { imageUrlPaths: ['data.*.url'], b64JsonPaths: [] },
        },
      }],
      profiles: [{
        name: 'Custom JSON',
        provider: 'custom-json',
        baseUrl: 'https://custom.example.com/v1',
        model: 'custom-model',
        apiMode: 'images',
      }],
    }))

    expect(imported.customProviders[0]).toMatchObject({ id: 'custom-json', name: 'Custom JSON' })
    expect(imported.profiles[0]).toMatchObject({
      name: 'Custom JSON',
      provider: 'custom-json',
      baseUrl: 'https://custom.example.com/v1',
      apiKey: '',
      model: 'custom-model',
      apiMode: 'images',
    })
  })

  it('imports wrapped custom provider settings from a json code block', () => {
    const imported = importCustomProviderSettingsFromJson(`\`\`\`json
{"customProviders":[{"id":"custom-json","name":"Custom JSON","submit":{"path":"images/generations","method":"POST","contentType":"json","body":{"model":"$profile.model","prompt":"$prompt"},"result":{"imageUrlPaths":["data.result.images.*.url.*"],"b64JsonPaths":[]}}}],"profiles":[{"name":"Custom JSON","provider":"custom-json","baseUrl":"https://custom.example.com/v1","model":"custom-model","apiMode":"images"}]}
\`\`\``)

    expect(imported.customProviders[0]).toMatchObject({ id: 'custom-json' })
    expect(imported.customProviders[0].submit.result).toMatchObject({
      imageUrlPaths: ['data.result.images.*.url.*'],
    })
    expect(imported.profiles[0]).toMatchObject({
      provider: 'custom-json',
      baseUrl: 'https://custom.example.com/v1',
    })
  })

  it('rejects markdown-corrupted profile fields when importing wrapped settings', () => {
    expect(() => importCustomProviderSettingsFromJson(JSON.stringify({
      customProviders: [{
        id: 'custom-apimart',
        name: 'APIMart',
        submit: { path: 'images/generations' },
      }],
      profiles: [{
        name: 'APIMart',
        provider: 'custom-apimart',
        baseUrl: '[https://api.apimart.ai/v1',
        model: 'gpt-image-2-official',
        apiMode: 'images](https://api.apimart.ai/v1%22,%22model%22:%22gpt-image-2-official%22,%22apiMode%22:%22images)',
      }],
    }))).toThrow('JSON 包含 Markdown 链接')
  })

  it('does not inherit fal URL and model when switching to a custom provider', () => {
    const provider = importCustomProviderDefinitionFromJson(JSON.stringify({
      name: 'Custom Provider',
      template: 'http-image',
      submit: { path: 'images/generations' },
    }))
    const profile = switchApiProfileProvider(createDefaultFalProfile(), provider.id, provider)

    expect(profile.provider).toBe(provider.id)
    expect(profile.baseUrl).toBe(DEFAULT_SETTINGS.baseUrl)
    expect(profile.model).toBe(DEFAULT_IMAGES_MODEL)
  })

  it('enables streaming by default and preserves partial image count', () => {
    expect(createDefaultOpenAIProfile().streamImages).toBe(true)
    expect(createDefaultOpenAIProfile().streamPartialImages).toBe(1)
    expect(DEFAULT_SETTINGS.streamImages).toBe(true)
    expect(DEFAULT_SETTINGS.streamPartialImages).toBe(1)
    expect(DEFAULT_SETTINGS.profiles[0].streamImages).toBe(true)
    expect(DEFAULT_SETTINGS.profiles[0].streamPartialImages).toBe(1)

    const normalized = normalizeSettings({
      profiles: [
        createDefaultOpenAIProfile({ streamImages: false, streamPartialImages: 3 }),
      ],
    })

    expect(normalized.streamImages).toBe(false)
    expect(normalized.streamPartialImages).toBe(3)
    expect(normalized.profiles[0].streamImages).toBe(false)
    expect(normalized.profiles[0].streamPartialImages).toBe(3)

    const clamped = normalizeSettings({
      profiles: [
        createDefaultOpenAIProfile({ streamPartialImages: 8 }),
      ],
    })

    expect(clamped.profiles[0].streamPartialImages).toBe(3)
  })

  it('enables Agent submit auto scroll by default', () => {
    expect(DEFAULT_SETTINGS.agentScrollToBottomAfterSubmit).toBe(true)
    expect(normalizeSettings({}).agentScrollToBottomAfterSubmit).toBe(true)
    expect(normalizeSettings({ agentScrollToBottomAfterSubmit: false }).agentScrollToBottomAfterSubmit).toBe(false)
  })

  it('enables Agent math formatting prompt by default', () => {
    expect(DEFAULT_SETTINGS.agentMathFormattingPrompt).toBe(true)
    expect(normalizeSettings({ agentMathFormattingPrompt: false }).agentMathFormattingPrompt).toBe(false)
    expect(normalizeSettings({}).agentMathFormattingPrompt).toBe(true)
  })

  it('defaults and normalizes agentImageModel independently from gallery model', () => {
    expect(DEFAULT_SETTINGS.agentImageModel).toBe(DEFAULT_IMAGES_MODEL)

    const normalized = normalizeSettings({
      model: 'gemini-3-pro-image-preview',
      agentImageModel: 'GPT-Image-2(VIP)',
    })

    expect(normalized.model).toBe('gemini-3-pro-image-preview')
    expect(normalized.agentImageModel).toBe(DEFAULT_IMAGES_MODEL)
  })

  it('defaults and normalizes the Agent text model', () => {
    expect(DEFAULT_SETTINGS.agentTextModel).toBe('gpt-6-astra')
    expect(normalizeSettings({ agentTextModel: 'gpt-6-astra' }).agentTextModel).toBe('gpt-6-astra')
    expect(normalizeSettings({ agentTextModel: 'gpt-6.1-sol' }).agentTextModel).toBe('gpt-6.1-sol')
    expect(normalizeSettings({}).agentTextModel).toBe('gpt-6-astra')
    expect(normalizeSettings({ agentTextModel: '' }).agentTextModel).toBe('gpt-6-astra')
    expect(normalizeSettings({ agentTextModel: 'gpt-5.6-sol' }).agentTextModel).toBe('gpt-6-astra')
    expect(normalizeSettings({ agentTextModel: 'unknown-model' }).agentTextModel).toBe('gpt-6-astra')
  })

  it('upgrades the retired Seedream model when restoring Agent image settings', () => {
    const normalized = normalizeSettings({
      agentImageModel: 'Seedream 5 Pro (1K/2K)',
    })

    expect(normalized.agentImageModel).toBe('seedream-v5.5')
  })

  it('does not let legacy responses model override agentImageModel default', () => {
    const normalized = normalizeSettings({
      model: DEFAULT_RESPONSES_MODEL,
      apiMode: 'responses',
    })

    expect(normalized.model).toBe(DEFAULT_RESPONSES_MODEL)
    expect(normalized.agentImageModel).toBe(DEFAULT_IMAGES_MODEL)
  })

  it('falls back when a hidden legacy Agent image model is restored from settings', () => {
    const normalized = normalizeSettings({
      agentImageModel: 'gpt-5.5',
    })

    expect(normalized.agentImageModel).toBe(DEFAULT_IMAGES_MODEL)
  })

  it('restores OpenAI-compatible URL after switching through fal.ai', () => {
    const openaiProfile = createDefaultOpenAIProfile({
      baseUrl: 'https://api.compat.example.com/v1',
      model: 'custom-openai-model',
      apiProxy: false,
    })

    const falProfile = switchApiProfileProvider(openaiProfile, 'fal')
    const restoredProfile = switchApiProfileProvider(falProfile, 'openai')

    expect(falProfile.baseUrl).toBe(DEFAULT_FAL_BASE_URL)
    expect(restoredProfile.baseUrl).toBe('https://api.compat.example.com/v1')
    expect(restoredProfile.model).toBe('custom-openai-model')
    expect(restoredProfile.apiProxy).toBe(false)
  })
})
