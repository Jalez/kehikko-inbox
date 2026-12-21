import { useCase } from './use-cases.ts'
import { cleanup } from '@testing-library/react'
import { describe, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { defineSteps, runFeatures } from 'kehikot-module-protocol/testing/gherkin'

type Actions = Record<string, () => void | Promise<void>>

export function journeyFeature(name: string) {
  const file = 'behaviour/' + name + '.feature'
  return {
    useCases: { known: [useCase(name)], uncovered: [] },
    features: [{ file, text: readFileSync(import.meta.dir + '/../' + file, 'utf8') }],
  }
}

export function journey(name: string, bind: () => Actions) {
  runFeatures({
    ...journeyFeature(name),
    runner: { describe, test },
    world: async () => ({ actions: bind(), end: async () => cleanup() }),
    steps: defineSteps<{ actions: Actions, end: () => Promise<void> }>(step => {
      for (const sentence of Object.keys(bind())) {
        step(sentence, async ({ actions }) => { await actions[sentence]!() })
      }
    }),
  })
}
