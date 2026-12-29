import { readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { DEFAULT_SETTINGS, settingsSchema, type IssueLocal, type Pending, type Settings } from '../shared/types'

type Space = { issues: Record<string, IssueLocal>; pending?: Pending }
type Data = { settings: Settings; spaces: Record<string, Space> }
export class Local {
  private data: Data
  private file: string
  constructor(root: string) {
    this.file = join(root, 'state.json')
    try {
      this.data = JSON.parse(readFileSync(this.file, 'utf8'))
      this.data.settings = settingsSchema.parse(this.data.settings)
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
      this.data = { settings: DEFAULT_SETTINGS, spaces: {} }
    }
  }
  get settings() { return this.data.settings }
  set settings(settings: Settings) { this.data.settings = settings; this.save() }
  space(repo: string, viewer: string): Space {
    const key = (viewer + ':' + repo).toLowerCase()
    return this.data.spaces[key] ??= { issues: {} }
  }
  save() {
    writeFileSync(this.file + '.tmp', JSON.stringify(this.data), { mode: 0o600 })
    renameSync(this.file + '.tmp', this.file)
  }
}
