// Adds one model tool, stop_agent_tree: stop an agent together with every agent working under it.
//
// Two host behaviours shape the loop below:
// - A child that ends sends its creator a notice, and that notice can wake a creator that was just stopped.
// - An idle agent with undelivered messages stays loaded and keeps its slot.
// So each pass stops the branch from the top down and drops undelivered messages, until nothing in it is loaded.

export const name = 'stop-tree'
export const inject = ['agents', 'subagents', 'tools']

const WAIT_MS = 10_000
const POLL_MS = 50

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const labelOf = (row) => row.path ?? row.id

/** The target and everything below it, parents before children. Undefined when it is not below the caller. */
export function branchOf(rows, targetId) {
  const target = rows.find((row) => row.id === targetId)
  if (target === undefined) return undefined
  const ids = new Set([targetId])
  const branch = [target]
  // Rows are listed parents first, so one pass finds every level.
  for (const row of rows) {
    if (ids.has(row.id) || !ids.has(row.parentId)) continue
    ids.add(row.id)
    branch.push(row)
  }
  return branch
}

export async function stopTree(ctx, caller, reference, signal, { waitMs = WAIT_MS, pollMs = POLL_MS } = {}) {
  const targetId = await ctx.subagents.resolveName(caller, reference, signal)
  const authority = { kind: 'ancestor', agent: caller }
  const deadline = Date.now() + waitMs
  const seen = new Map()
  let loaded = []
  let quiet = 0
  while (true) {
    signal.throwIfAborted()
    const branch = branchOf(await ctx.subagents.listDescendants(caller.id, signal), targetId)
    if (branch === undefined) {
      throw new Error(`"${reference}" is not an agent below you; use list_agents to see the names`)
    }
    loaded = branch.filter((row) => ctx.agents.get(row.id) !== undefined)
    for (const row of branch) {
      // The host checks here that the caller is above this agent. Agents that are not loaded are a no-op.
      ctx.subagents.interrupt(row.id, authority)
      const agent = ctx.agents.get(row.id)
      if (agent === undefined) continue
      seen.set(row.id, labelOf(row))
      // Unlike interrupt, this also drops undelivered messages, as the host does when it closes an agent.
      agent.cancel({ kind: 'parent' })
    }
    // Two empty passes in a row, so an agent that was still starting is not missed.
    quiet = loaded.length === 0 ? quiet + 1 : 0
    if (quiet === 2 || Date.now() >= deadline) break
    await sleep(pollMs)
  }
  const stopping = new Set(loaded.map((row) => row.id))
  const { running, limit } = ctx.subagents.capacityOf(caller)
  return {
    stopped: [...seen].filter(([id]) => !stopping.has(id)).map(([, label]) => label),
    still_stopping: [...stopping].map((id) => seen.get(id)),
    slots: { running, limit },
  }
}

export function render(value) {
  const lines = []
  if (value.stopped.length > 0) lines.push(`Stopped: ${value.stopped.join(', ')}`)
  if (value.still_stopping.length > 0) lines.push(`Asked to stop but not finished yet: ${value.still_stopping.join(', ')}`)
  if (lines.length === 0) lines.push('Nothing was running there.')
  lines.push(`Agent slots in use: ${value.slots.running} of ${value.slots.limit}`)
  return lines.join('\n')
}

const list = { type: 'array', items: { type: 'string' } }

export function createTool(ctx, options) {
  return {
    name: 'stop_agent_tree',
    description:
      'Stop an agent and every agent working under it, and free their slots. Waits up to 10 seconds for them to stop. ' +
      'Messages they have not read yet are dropped. Their conversations are kept: use send_message to continue one later. ' +
      'File changes they already made stay.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      required: ['agent'],
      properties: { agent: { type: 'string', description: 'Name of an agent below you, as shown by list_agents.' } },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        required: ['stopped', 'still_stopping', 'slots'],
        properties: {
          stopped: list,
          still_stopping: list,
          slots: {
            type: 'object',
            additionalProperties: false,
            required: ['running', 'limit'],
            properties: { running: { type: 'number' }, limit: { type: 'number' } },
          },
        },
      },
      render: (_args, value) => [{ type: 'text', text: render(value) }],
    },
    async execute(args, exec) {
      if (!exec.agent) throw new Error('stop_agent_tree requires a calling agent')
      if (typeof args?.agent !== 'string' || args.agent.trim() === '') throw new Error('agent must be a non-empty string')
      return stopTree(ctx, exec.agent, args.agent.trim(), exec.signal, options)
    },
  }
}

export function apply(ctx) {
  ctx.tools.register(createTool(ctx))
}
