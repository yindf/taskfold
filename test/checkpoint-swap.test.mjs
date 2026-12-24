// The detailed-checkpoint swap: which compaction streams get rewritten.
//
// The swap is installed as the FIRST thing taskfold's apply() does, at the one
// seam every compaction call crosses (ctx.llm.stream). Its discriminator changed
// in 0.3.0-rc.2: dsh-compaction-basic's summarizeWithLlm now appends a bare
// deep-frozen RequestUserInput (summarizer.ts:122-128) and dsh-llm declares
// `source?: never` on that type, so the old `source.plugin ===
// 'dsh-compaction-basic'` test could never match again. The new test is
// "purpose 'compaction', a source-less final user instruction, and NOT one of
// our own fold requests (identity, isOwnFoldRequest)".
//
// This file drives apply() with a stub ctx whose llm.stream records the options
// object it receives, so the discriminator is exercised as a decision about real
// request shapes rather than by re-implementing it in the test.
//
//   node test/checkpoint-swap.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import plugin from '../plugins/taskfold.mjs'
import { foldRequestOptions } from '../plugins/fold-engine.mjs'
import { DETAILED_CHECKPOINT_INSTRUCTION } from '../plugins/fold-instruction.mjs'

/**
 * The host's summarization request as 0.3.0-rc.2 builds it: purpose
 * 'compaction', and a final source-less user message carrying the stock
 * instruction as a single text block.
 */
function hostCompactionRequest(instruction) {
  return {
    provider: 'p',
    model: 'm',
    messages: [
      { role: 'system', content: [{ type: 'text', text: 'system head' }] },
      { role: 'user', content: [{ type: 'text', text: 'span body' }] },
      { role: 'user', content: [{ type: 'text', text: instruction }] }
    ],
    purpose: 'compaction'
  }
}
/** Our own fold envelope, built by the plugin's own builder. */
function ownFoldRequest() {
  return foldRequestOptions({
    latest: {},
    target: { provider: 'p', model: 'm' },
    input: {},
    messages: [{ role: 'user', content: [{ type: 'text', text: 'span body' }] }],
    sessionId: 's'
  })
}
/**
 * A stub cordis-ish ctx that only has to survive apply() far enough for the
 * swap to install (it is the first statement) and to let every later
 * registration succeed as a no-op.
 */
function stubCtx(recorded) {
  return {
    llm: {
      stream: (options) => {
        recorded.push(options)
        return (async function* () {})()
      }
    },
    tokenMeter: {},
    tools: { register: () => ({ dispose: async () => {} }) },
    systemPrompt: { section: () => ({ dispose: async () => {} }) },
    sessionProjections: {
      register: () => Promise.resolve({ stateOf: () => undefined, readerFor: () => () => undefined, dispose: async () => {} }),
      stateOf: () => undefined
    },
    get: () => undefined,
    on: () => {},
    effect: () => () => {},
    reflect: { provide: () => {} },
    waterfall: () => false,
    logger: { warn: () => {}, error: () => {} }
  }
}

test('the swap rewrites the host compaction instruction and never our own fold request', () => {
  const recorded = []
  const ctx = stubCtx(recorded)
  plugin.apply(ctx, {})
  assert.equal(typeof ctx.llm.stream, 'function')
  assert.equal(ctx.llm.__taskfoldDetailedCheckpoints, true, 'apply must install the swap before anything else')

  ctx.llm.stream(hostCompactionRequest('Summarize the conversation so far.'))
  const ours = ownFoldRequest()
  ctx.llm.stream(ours)

  assert.equal(recorded.length, 2)
  const rewritten = recorded[0]
  assert.equal(rewritten.messages.length, 3, 'the number of messages must not change')
  const last = rewritten.messages[rewritten.messages.length - 1]
  assert.equal(last.role, 'user')
  assert.equal(last.content.length, 1)
  assert.equal(last.content[0].text, DETAILED_CHECKPOINT_INSTRUCTION)
  // the head of the request survives untouched: the prefix-cache anchor
  assert.equal(rewritten.messages[0].content[0].text, 'system head')
  assert.equal(rewritten.provider, 'p')
  assert.equal(rewritten.purpose, 'compaction')
  // our own fold envelope is passed through BY IDENTITY
  assert.equal(recorded[1], ours)
  assert.notEqual(recorded[1].messages.at(-1).content[0].text, DETAILED_CHECKPOINT_INSTRUCTION)
})

test('the swap leaves non-compaction calls, foreign shapes, and self-rewrites alone', () => {
  const recorded = []
  const ctx = stubCtx(recorded)
  plugin.apply(ctx, {})
  const cases = [
    // not a compaction call
    { provider: 'p', model: 'm', messages: [{ role: 'user', content: [{ type: 'text', text: 'chat' }] }] },
    // a compaction call whose instruction already carries a source (pre-0.3 shape, or another plugin's)
    { provider: 'p', model: 'm', messages: [{ role: 'user', content: [{ type: 'text', text: 'x' }], source: { kind: 'plugin', plugin: 'other' } }], purpose: 'compaction' },
    // a compaction call with no text block at the tail
    { provider: 'p', model: 'm', messages: [{ role: 'user', content: [] }], purpose: 'compaction' },
    // already rewritten: idempotent, no second rewrite
    hostCompactionRequest(DETAILED_CHECKPOINT_INSTRUCTION),
    // no messages at all
    { provider: 'p', model: 'm', messages: [], purpose: 'compaction' }
  ]
  for (const options of cases) ctx.llm.stream(options)
  for (let i = 0; i < cases.length; i += 1) {
    assert.equal(recorded[i], cases[i], 'call ' + i + ' must be streamed untouched')
  }
})

test('the swap is installed once per llm object and never stacked', () => {
  const recorded = []
  const ctx = stubCtx(recorded)
  plugin.apply(ctx, {})
  const installed = ctx.llm.stream
  plugin.apply(ctx, {})
  assert.equal(ctx.llm.stream, installed, 'a second apply must not wrap the patched stream again')
  ctx.llm.stream(hostCompactionRequest('Summarize the conversation so far.'))
  assert.equal(recorded.length, 1, 'exactly one stream call, so the swap cannot have stacked')
  assert.equal(recorded[0].messages.at(-1).content[0].text, DETAILED_CHECKPOINT_INSTRUCTION)
})
