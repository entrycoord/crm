import { describe, expect, it } from 'vitest'
import fs, { readFileSync } from 'node:fs'
import path from 'node:path'

const dir = path.resolve(
  import.meta.dirname,
  '../../src/components/Settings/WorkflowAutomations',
)
const read = (file) => fs.readFileSync(path.join(dir, file), 'utf8')

// Authors name steps with identifiers (`jelzes_torlese`); users read the human title, the
// identifier is for a tooltip at most. DocType names go through the dictionary like everywhere else.
describe('automation editor shows human labels', () => {
  it('prints no step key on a canvas card or in the outline, only in a tooltip', () => {
    for (const file of ['WorkflowFlow.vue', 'WorkflowOutline.vue']) {
      const source = read(file)
      expect(source, file).not.toMatch(/\{\{\s*(data|item)\.stepKey\s*\}\}/)
      expect(source, file).toContain("__('Step name: {0}'")
    }
  })

  it('names a failed step in the trial run by its title, not its key', () => {
    expect(read('WorkflowTrialRun.vue')).toContain('node?.data.label')
  })

  it('translates the document type of the list and the trial-run placeholder', () => {
    expect(read('WorkflowAutomationPage.vue')).toContain(
      'doctypeLabel(row.document_type)',
    )
    expect(read('WorkflowTrialRun.vue')).toContain(
      'doctypeLabel(doc.document_type)',
    )
  })

  it('keeps room for the "Enabled" header and the status badge', () => {
    const columns = readFileSync(
      path.resolve(
        import.meta.dirname,
        '../../src/utils/automationListColumns.js',
      ),
      'utf8',
    )
    expect(columns).toMatch(
      /minmax\(104px, 1\.3fr\)[\s\S]*minmax\(104px, 1fr\)/,
    )
  })
})
