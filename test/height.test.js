import test from 'node:test'
import assert from 'node:assert/strict'
import { summarizeHeight } from '../server/satelliteHeight.js'
import { mappedHeight, shadowHeight } from '../src/heightSources.js'

test('footprint median excludes weak pixels, missing data and nearby roofs', () => {
  assert.deepEqual(summarizeHeight([9, 12, -99, 55, 60], [1, .6, 1, .3, 1], i => i < 4),
    { height: 10.5, coverage: .5 })
  assert.equal(summarizeHeight([5, 7, 8], [1, .2, .3], () => true).height, null)
  assert.equal(summarizeHeight([], [], () => false).height, null)
})

test('map lookup requires one containing building and parses metric tags only', () => {
  const pin = { lat: 1, lng: 1 }
  const way = { id: 4, geometry: [[0,0],[2,0],[2,2],[0,2],[0,0]].map(([lat,lon]) => ({lat,lon})),
    tags: { height: '12.5 m', 'building:levels': '4' } }
  assert.deepEqual(mappedHeight([way], pin), { height: 12.5, levels: 4, id: 4 })
  assert.equal(mappedHeight([way, way], pin), null)
  assert.equal(mappedHeight([way], {lat: 4, lng: 1}), null)
  way.tags.height = '40 ft'
  assert.equal(mappedHeight([way], pin).height, null)
})

test('shadow needs positive length and sun above horizon and below zenith', () => {
  assert.ok(Math.abs(shadowHeight(30,45) - 30) < 1e-8)
  for (const angle of ['', -1, 0, 90, 110]) assert.equal(shadowHeight(30,angle), null)
  assert.equal(shadowHeight(-1,45), null)
})
