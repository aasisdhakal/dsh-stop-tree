import assert from 'node:assert/strict'
import { test } from 'node:test'
import { apply, branchOf, createTool, render } from '../index.js'

// lead -> mid -> leaf ; lead -> other
const rows = [
  { id: 'm', path: 'mid', parentId: 'lead' },
  { id: 'l', path: 'mid/leaf', parentId: 'm' },
  { id: 'o', path: 'other', parentId: 'lead' },
]

function world({ stubborn = [], wakes = 0 } = {}) {
  const lead = { id: 'lead' }
  const live = new Map()
  const interrupted = []
  let wakesLeft = wakes
  for (const { id } of rows) {
    live.set(id, {
      cancel(cause, options) {
        assert.deepEqual([cause, options], [{ kind: 'parent' }, undefined])
        if (stubborn.includes(id)) return
        // A child's closing notice can start its creator again.
        if (id === 'm' && wakesLeft-- > 0) return
        live.delete(id)
      },
    })
  }
  const ctx = {
    agents: { get: (id) => live.get(id) },
    subagents: {
      resolveName: async (_caller, name) => rows.find((row) => row.path === name)?.id ?? name,
      listDescendants: async () => rows,
      interrupt: (id, authority) => {
        assert.deepEqual(authority, { kind: 'ancestor', agent: lead })
        interrupted.push(id)
      },
      capacityOf: () => ({ running: live.size, limit: 8 }),
    },
  }
  const tool = createTool(ctx, { waitMs: 60, pollMs: 1 })
  const run = (agent, signal = new AbortController().signal) => tool.execute({ agent }, { agent: lead, signal })
  return { run, live, interrupted, tool }
}

test('stops the agent and everything under it, and nothing else', async () => {
  const { run, live, interrupted } = world()
  assert.deepEqual(await run('mid'), { stopped: ['mid', 'mid/leaf'], still_stopping: [], slots: { running: 1, limit: 8 } })
  assert.deepEqual([...live.keys()], ['o'])
  assert.deepEqual(interrupted.slice(0, 2), ['m', 'l'])
  assert.ok(!interrupted.includes('o'))
})

test('stops an agent again when it was woken during the stop', async () => {
  const { run } = world({ wakes: 3 })
  assert.deepEqual((await run('mid')).still_stopping, [])
})

test('still reaches children when their creator has already finished', async () => {
  const { run, live } = world()
  live.delete('m')
  assert.deepEqual((await run('mid')).stopped, ['mid/leaf'])
})

test('reports agents that did not stop in time', async () => {
  const { run } = world({ stubborn: ['l'] })
  const value = await run('mid')
  assert.deepEqual([value.stopped, value.still_stopping], [['mid'], ['mid/leaf']])
  assert.match(render(value), /Asked to stop but not finished yet: mid\/leaf/)
})

test('refuses agents that are not below the caller, without stopping anything', async () => {
  const { run, interrupted } = world()
  for (const name of ['lead', 'nobody']) await assert.rejects(run(name), /not an agent below you/)
  await assert.rejects(run('  '), /non-empty/)
  assert.deepEqual(interrupted, [])
})

test('stops waiting when the call is cancelled', async () => {
  const { run } = world({ stubborn: ['l'] })
  await assert.rejects(run('mid', AbortSignal.timeout(10)))
})

test('branchOf keeps parents before children; apply registers one tool', () => {
  assert.deepEqual(branchOf(rows, 'm').map((row) => row.id), ['m', 'l'])
  assert.equal(branchOf(rows, 'x'), undefined)
  const names = []
  apply({ tools: { register: (tool) => names.push(tool.name) } })
  assert.deepEqual(names, ['stop_agent_tree'])
})
