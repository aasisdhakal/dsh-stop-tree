# dsh-stop-tree

Gives the model in [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) (DSH) one tool, `stop_agent_tree`, that stops an agent **together with every agent working under it**.

DSH 0.4 has a tool called `interrupt_agent`, but it is switched off by default, and it stops only the agent you name: agents that one started keep running and keep their slots.

Measured on DSH 0.4.0-rc.2, with an agent `mid` that had started two others:

| | Agents still running | Slots in use |
|---|---|---|
| Before | 3 | 3 of 8 |
| After `interrupt_agent` on `mid` | 2 | 2 of 8 |
| After `stop_agent_tree` on `mid` | 0 | 0 of 8 |

## Install

```sh
dsh plugin --profile web add github:aasisdhakal/dsh-stop-tree
```

Restart DSH. Then ask in plain words, for example "stop the research agent and everything under it". The model sees a result like this:

```
Stopped: mid, mid/leaf1, mid/leaf2
Agent slots in use: 0 of 8
```

Remove it with `dsh plugin --profile web remove dsh-stop-tree`.

## What it does

- Stops the named agent and everything below it. Other agents are not touched.
- Works when the named agent has already finished but agents it started are still running.
- Waits up to 10 seconds and says which agents, if any, have not stopped yet.
- Keeps the conversations. The model can continue a stopped agent with `send_message`.
- An agent can stop only agents below itself, never itself, its creator or its siblings. DSH enforces this too.

## Good to know

- **Messages a stopped agent has not read yet are dropped.** Otherwise they could start it again, and it would keep its slot.
- File changes the agents already made stay.
- By default DSH does not let subagents start their own subagents, so there is only one level to stop. The tool matters most when you raise `maxDepth` on the `subagent` entry.
- Agents that run in an external program are asked to stop, but the tool cannot confirm that they did. This case is untested.

## Compatibility

DSH 0.4.0-rc.2 or later in the 0.4 series. Tested on 0.4.0-rc.2 in the web and headless profiles. It does not work on 0.2.

## Privacy

It makes no network requests, stores nothing, and does not read conversations.

## Development

There is no build step and there are no dependencies. Run the tests with `npm test`.

## License

[MIT](LICENSE). This is an unofficial community plugin, not affiliated with DeepSeek.
