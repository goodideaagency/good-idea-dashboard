import { describe, expect, it } from 'vitest'
import { buildPhotoMap } from './photo-map'

describe('buildPhotoMap', () => {
  it('looks photos up by shown name and drops shared names', () => {
    const map = buildPhotoMap([
      { userId: 'a', name: ' Dana Reyes ', version: 1 },
      { userId: 'b', name: 'Sam Lee', version: 2 },
      { userId: 'c', name: 'sam lee', version: 3 },
      { userId: 'd', name: '', version: 4 },
    ])
    expect(map).toEqual({ 'dana reyes': '/api/avatar/a?v=1' })
  })
})
