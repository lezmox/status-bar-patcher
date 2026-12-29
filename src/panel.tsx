import { atom, Badge, Box, Button, Callout, Heading, Image, plugin, read, Row, set, Stack, Text } from 'orca'
import type { Status } from './patch'

const status = atom<Status | null>(null)
const busy = atom(false)
const changed = atom(false)
const problem = atom('')

async function run(name: 'patch.status' | 'patch.apply' | 'patch.remove') {
  set(busy, true)
  set(problem, '')
  try {
    set(status, (await plugin.request(name)) as Status)
    if (name !== 'patch.status') set(changed, true)
  } catch (error) {
    set(problem, (error as Error).message)
    // The panel can be out of date, for example after Undo patch.cmd.
    if (name !== 'patch.status') set(status, (await plugin.request('patch.status').catch(() => null)) as Status | null)
  }
  set(busy, false)
}

export function setup() {
  void run('patch.status')
}

export default function Panel() {
  const now = read(status)
  const working = read(busy)
  const label = { patched: 'Patched', original: 'Not patched', unsupported: 'Not supported' }
  return (
    <Stack gap="md">
      <Row gap="sm" justify="between">
        <Heading level={2}>Usage bars</Heading>
        {now && <Badge tone={now.state === 'patched' ? 'success' : now.state === 'original' ? 'neutral' : 'warning'}>{label[now.state]}</Badge>}
      </Row>
      <Image src="images/preview.png" alt="Three usage bars: green under pace with yellow after the white line, yellow with stripes when too fast, red when almost out. A white line on each shows the time left." size="full" fit="contain" rounded />
      {now && now.state !== 'patched' && <Text muted>{now.detail}</Text>}
      <Row gap="sm">
        <Button variant="solid" icon="check" disabled={working || now?.state !== 'original'} onPress={() => run('patch.apply')}>Patch</Button>
        <Button variant="outline" icon="delete" disabled={working || now?.state !== 'patched'} onPress={() => run('patch.remove')}>Remove patch</Button>
      </Row>
      {read(problem) !== '' && <Callout tone="danger" title="That did not work">{read(problem)}</Callout>}
      {read(changed) && <Callout tone="accent" title="Press Ctrl+Shift+R to see the change">If the bars stay the same, restart Orca.</Callout>}
      <Box gap="sm" padding="md" border radius="md" background="card">
        <Text><Text weight="semibold">White line:</Text> Shows how much time is left before the reset.</Text>
        <Text><Text weight="semibold">Stripes:</Text> Shows how much you’re ahead of pace.</Text>
        <Text><Text weight="semibold">Yellow after the line:</Text> Shows how much you’re under pace.</Text>
        <Text><Text weight="semibold">Colour:</Text> Green on pace, yellow too fast, red when you have less than half of what you need.</Text>
      </Box>
      <Text muted size="xs">Orca updates undo the patch. Open this panel and press Patch again.</Text>
    </Stack>
  )
}
