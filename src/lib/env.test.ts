import { beforeEach, describe, expect, it, vi } from 'vitest'

describe('getPublicEnv', () => {
  beforeEach(() => {
    vi.resetModules()
  })

  it('returns the parsed public configuration', async () => {
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://demo.supabase.co')
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY', 'sb_publishable_xyz')

    const { getPublicEnv } = await import('./env')
    expect(getPublicEnv()).toEqual({
      supabaseUrl: 'https://demo.supabase.co',
      supabasePublishableKey: 'sb_publishable_xyz',
    })
  })

  it('names the missing variable in the error message', async () => {
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', '')
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY', 'sb_publishable_xyz')

    const { getPublicEnv } = await import('./env')
    expect(() => getPublicEnv()).toThrowError(/NEXT_PUBLIC_SUPABASE_URL/)
  })

  it('rejects a url that is not a url', async () => {
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'not-a-url')
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY', 'sb_publishable_xyz')

    const { getPublicEnv } = await import('./env')
    expect(() => getPublicEnv()).toThrowError(/NEXT_PUBLIC_SUPABASE_URL/)
  })
})

describe('getServerEnv', () => {
  beforeEach(() => {
    vi.resetModules()
  })

  it('returns the service role key', async () => {
    vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'service-key')
    const { getServerEnv } = await import('./env')
    expect(getServerEnv().serviceRoleKey).toBe('service-key')
  })

  it('fails loudly when the service role key is absent', async () => {
    vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', '')
    const { getServerEnv } = await import('./env')
    expect(() => getServerEnv()).toThrowError(/SUPABASE_SERVICE_ROLE_KEY/)
  })
})

describe('getSiteUrl', () => {
  beforeEach(() => {
    vi.resetModules()
  })

  it('returns the site origin', async () => {
    vi.stubEnv('SITE_URL', 'https://piscinas-reus.vercel.app')
    const { getSiteUrl } = await import('./env')
    expect(getSiteUrl()).toBe('https://piscinas-reus.vercel.app')
  })

  it('rejects a site url that is not a url', async () => {
    vi.stubEnv('SITE_URL', 'piscinas-reus.vercel.app')
    const { getSiteUrl } = await import('./env')
    expect(() => getSiteUrl()).toThrowError(/SITE_URL/)
  })
})

describe('getProductName', () => {
  beforeEach(() => {
    vi.resetModules()
  })

  it('falls back to the default product name when nothing is configured', async () => {
    vi.stubEnv('NEXT_PUBLIC_PRODUCT_NAME', '')

    const { getProductName } = await import('./env')
    const { DEFAULT_PRODUCT_NAME } = await import('./product')
    expect(getProductName()).toBe(DEFAULT_PRODUCT_NAME)
  })

  it('returns the configured product name, trimmed', async () => {
    vi.stubEnv('NEXT_PUBLIC_PRODUCT_NAME', '  Folio  ')

    const { getProductName } = await import('./env')
    expect(getProductName()).toBe('Folio')
  })

  it('rejects a product name too long for a browser tab', async () => {
    vi.stubEnv('NEXT_PUBLIC_PRODUCT_NAME', 'x'.repeat(41))

    const { getProductName } = await import('./env')
    expect(() => getProductName()).toThrowError(/NEXT_PUBLIC_PRODUCT_NAME/)
  })
})
