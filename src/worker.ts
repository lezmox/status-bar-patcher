import type { OrcaWorkerApi } from 'orca/worker'
import { apply, remove, status } from './patch'

export default function activate(orca: OrcaWorkerApi) {
  orca.panels.handle('patch.status', async () => status())
  orca.panels.handle('patch.apply', async () => (apply(), status()))
  orca.panels.handle('patch.remove', async () => (remove(), status()))
}
