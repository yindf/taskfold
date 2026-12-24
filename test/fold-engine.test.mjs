// Offline tests for the pure helpers exported from plugins/fold-engine.mjs:
// prependFoldHeading and opensWithSectionHeading (heading construction),
// dropDuplicateLeadingSystem (the prefix-envelope / host system-message
// dedup), and spanMessagesFor (the span coordinate the artifact, the span
// index and the footer share with fold_recall).
// The guard itself runs inside the LLM seam (buildScopedEngine); these
// tests pin the construction contract that replaced heading COMPLIANCE
// (byte-exact, then similarity compares both retried whole-span fold
// calls whenever the model translated or retitled the heading — 9+ live
// failures). The engine now prepends the exact title itself; the model
// only has to open with a '## ' section heading.
// Run in-process (the sandbox blocks node --test child processes):
//   node test/fold-engine.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import { prependFoldHeading, opensWithSectionHeading, stripBoundedPreamble, resolveBlockAssembler, dropDuplicateLeadingSystem, spanMessagesFor, shimWaterfall, shimSessionProjections, isOwnFoldRequest, foldRequestOptions } from '../plugins/fold-engine.mjs'

const NAME = 'Investigate settings Models page "off" bug'
const text = (s) => ({ type: 'text', text: s })

test('prependFoldHeading: prefixes the exact heading to the first non-empty text block', () => {
  const blocks = [text('## What happened\n- did things'), text('tail')]
  const out = prependFoldHeading(blocks, NAME)
  assert.equal(out[0].text, '# ' + NAME + '\n\n## What happened\n- did things')
  assert.equal(out[1].text, 'tail', 'other blocks untouched')
})

test('prependFoldHeading: exact regardless of language pressure — a CJK task name stays CJK', () => {
  const out = prependFoldHeading([text('## What happened\n- …')], '诊断每轮折叠退化问题')
  assert.equal(out[0].text.startsWith('# 诊断每轮折叠退化问题\n\n## What happened'), true)
})

test('prependFoldHeading: skips leading blank lines, does not mutate input', () => {
  const blocks = [text('  \n\n## What happened'), text('x')]
  const snapshot = JSON.stringify(blocks)
  const out = prependFoldHeading(blocks, NAME)
  assert.equal(out[0].text.startsWith('# ' + NAME + '\n\n'), true)
  assert.equal(JSON.stringify(blocks), snapshot, 'input array untouched')
  assert.notEqual(out, blocks, 'returns a new array')
})

test('prependFoldHeading: empty name or non-array input is a no-op', () => {
  const blocks = [text('## What happened')]
  assert.equal(prependFoldHeading(blocks, ''), blocks)
  assert.equal(prependFoldHeading(blocks, undefined), blocks)
  assert.equal(prependFoldHeading(null, NAME), null)
})

test('prependFoldHeading: no usable text block is a no-op', () => {
  const blocks = [{ type: 'tool-call', name: 'x' }, text('   ')]
  assert.equal(prependFoldHeading(blocks, NAME), blocks)
})

test('opensWithSectionHeading: accepts the mandated opener and any ## heading', () => {
  assert.equal(opensWithSectionHeading([text('## What happened\n- a')]), true)
  assert.equal(opensWithSectionHeading([text('  \n## 发生了什么\n- 甲')]), true)
  assert.equal(opensWithSectionHeading([text('## Changes')]), true)
})

test('opensWithSectionHeading: rejects titles, preamble, and noise (retry path)', () => {
  assert.equal(opensWithSectionHeading([text('# ' + NAME + '\n## What happened')]), false, 'a # title line is now the engine\u0027s job')
  assert.equal(opensWithSectionHeading([text('Here is the summary of the span.')]), false)
  assert.equal(opensWithSectionHeading([text('总结如下：…')]), false)
  assert.equal(opensWithSectionHeading([text('### What happened')]), false, 'h3 is not the section opener shape')
})

test('opensWithSectionHeading: empty, non-array, or non-text input never passes', () => {
  assert.equal(opensWithSectionHeading([]), false)
  assert.equal(opensWithSectionHeading(null), false)
  assert.equal(opensWithSectionHeading([text('   ')]), false)
  assert.equal(opensWithSectionHeading([{ type: 'tool-call' }]), false)
})

// --- dropDuplicateLeadingSystem (prefix-cache envelope integrity) ---------
// dsh >= 0.1.5-alpha.1 moved the surface-node-0 system prompt from the
// separate `system` field into messages[0]; the prefix envelope already
// replays that node, so keeping both inserted a second system message right
// before the span — the exact byte where the provider's prefix cache broke
// (every fold re-billed its whole span; measured cacheRead == pre-span
// prefix). These tests pin the structural detection, not a version string.
const sys = (s) => ({ role: 'system', content: [text(s)] })
const user = (s) => ({ role: 'user', content: [text(s)] })

test('dropDuplicateLeadingSystem: removes the host head the prefix already replays', () => {
  const prompt = sys('You are an AI agent…')
  const prefix = [prompt, user('earlier 1'), user('earlier 2')]
  const region = [sys('You are an AI agent…'), user('span 1'), user('span 2')]
  const out = dropDuplicateLeadingSystem(prefix, region)
  assert.deepEqual(out, [user('span 1'), user('span 2')])
  assert.equal(region.length, 3, 'input array untouched')
})

test('dropDuplicateLeadingSystem: the deduped request is a strict prefix of the main conversation', () => {
  const prompt = sys('You are an AI agent…')
  const main = [prompt, user('earlier 1'), user('span 1'), user('span 2'), user('later')]
  const prefix = [prompt, user('earlier 1')]
  const hostRegion = [sys('You are an AI agent…'), user('span 1'), user('span 2')]
  const request = [...prefix, ...dropDuplicateLeadingSystem(prefix, hostRegion)]
  assert.deepEqual(request, main.slice(0, 4), 'request replays the conversation prefix byte-for-byte')
})

test('dropDuplicateLeadingSystem: keeps a system message the prefix does not replay', () => {
  const region = [sys('a prompt we never saw'), user('span 1')]
  const out = dropDuplicateLeadingSystem([user('earlier 1')], region)
  assert.deepEqual(out, region, 'no proven duplicate → keep the head (fail-open, never lose the prompt)')
})

test('dropDuplicateLeadingSystem: keeps a DIFFERENT system message (in-history prompt update)', () => {
  const region = [sys('updated prompt'), user('span 1')]
  const out = dropDuplicateLeadingSystem([sys('older prompt'), user('earlier 1')], region)
  assert.deepEqual(out, region, 'byte-identical match required')
})

test('dropDuplicateLeadingSystem: old-host shape (no system head in messages) is a no-op', () => {
  const region = [user('span 1'), user('span 2')]
  assert.deepEqual(dropDuplicateLeadingSystem([sys('p'), user('earlier')], region), region)
  assert.equal(dropDuplicateLeadingSystem([sys('p')], region), region, 'same array identity when nothing is dropped')
})

test('dropDuplicateLeadingSystem: empty or malformed inputs are total', () => {
  const region = [sys('p'), user('s')]
  assert.equal(dropDuplicateLeadingSystem([], region), region)
  assert.equal(dropDuplicateLeadingSystem(null, region), region)
  const empty = []
  assert.equal(dropDuplicateLeadingSystem([sys('p')], empty), empty)
  assert.equal(dropDuplicateLeadingSystem([sys('p')], null), null)
  const odd = [null, user('s')]
  assert.equal(dropDuplicateLeadingSystem([sys('p')], odd), odd, 'non-object head is left alone')
})

// --- spanMessagesFor (the span coordinate) --------------------------------
// Live divergence this pins: the host prepends the surface-head system prompt
// into input.messages (dsh >= 0.1.5-alpha.1) while fold_recall rebuilds a fold
// from data.shadowedSeqs alone. Writing the artifact / span index / footer
// from input.messages therefore put them all exactly one line off recall
// (measured: 36/5/14 artifact lines against 35/4/13 shadowed seqs). The fold
// side must recompute the commit's own positional slice.
const msg = (s) => ({ role: 'user', content: [text(s)] })

/** Session stand-in: surface positions + per-seq event lookup. */
function sessionStub(nodes, bySeq) {
  return {
    surface: { nodes },
    eventAt: (seq) => (Object.prototype.hasOwnProperty.call(bySeq, seq) ? bySeq[seq] : null),
    deriveEventMessage: (ev) => (ev === null || ev === undefined ? null : ev.message)
  }
}
const node = (label) => ({ message: msg(label) })

test('spanMessagesFor: rebuilds the shadowed positional slice, dropping the routed request head', () => {
  const session = sessionStub([1, 5, 9, 12, 20], { 9: node('span 1'), 12: node('span 2'), 20: node('span 3') })
  // The routed request carries the host-prepended surface head — exactly the
  // shape that made artifact/recall disagree.
  const hostRegion = [sys('You are an AI agent…'), msg('span 1'), msg('span 2'), msg('span 3')]
  const out = spanMessagesFor(session, { startSeq: 9, endSeq: 20 }, hostRegion)
  assert.equal(out.length, 3, 'the request head is not span content')
  assert.deepEqual(out, [msg('span 1'), msg('span 2'), msg('span 3')], 'coordinate is the commit\'s own shadowed slice')
})

test('spanMessagesFor: slices by SURFACE POSITION, never by seq magnitude', () => {
  // Post-fold surface: a summary node (183) and a later-committed node (220)
  // sit at earlier positions than the span while carrying higher seqs, and
  // 150 — numerically BELOW the start — is genuine span content.
  const session = sessionStub([183, 177, 179, 187, 150, 216, 220], { 187: node('a'), 150: node('b'), 216: node('c') })
  const out = spanMessagesFor(session, { startSeq: 187, endSeq: 216 }, [])
  assert.deepEqual(out, [msg('a'), msg('b'), msg('c')], 'positional slice includes 150 and stops at 216')
})

test('spanMessagesFor: null projections inside the slice are skipped, like the host', () => {
  const session = sessionStub([1, 2, 3], { 2: node('only') })
  assert.deepEqual(spanMessagesFor(session, { startSeq: 1, endSeq: 3 }, []), [msg('only')])
})

test('spanMessagesFor: falls back whenever the declaration cannot be honored', () => {
  const fallback = [sys('head'), msg('x')]
  const session = sessionStub([1, 2, 3], { 2: node('m') })
  assert.equal(spanMessagesFor(session, null, fallback), fallback, 'no closing declaration (stock AUTO path)')
  assert.equal(spanMessagesFor(session, {}, fallback), fallback, 'declaration without seqs')
  assert.equal(spanMessagesFor(session, { startSeq: '1', endSeq: 3 }, fallback), fallback, 'non-integer seqs')
  assert.equal(spanMessagesFor(session, { startSeq: 99, endSeq: 3 }, fallback), fallback, 'start not on the surface')
  assert.equal(spanMessagesFor(session, { startSeq: 3, endSeq: 1 }, fallback), fallback, 'end before start')
  assert.equal(spanMessagesFor({ surface: { nodes: [1, 2] } }, { startSeq: 1, endSeq: 2 }, fallback), fallback, 'no per-node projection API')
  const empty = { surface: { nodes: [1, 2] }, eventAt: () => null, deriveEventMessage: (ev) => (ev === null ? null : ev.message) }
  assert.equal(spanMessagesFor(empty, { startSeq: 1, endSeq: 2 }, fallback), fallback, 'nothing derivable → fallback')
  const throwing = { surface: { nodes: [1] }, eventAt: () => { throw new Error('boom') }, deriveEventMessage: (x) => x }
  assert.equal(spanMessagesFor(throwing, { startSeq: 1, endSeq: 1 }, fallback), fallback, 'a throwing host API never breaks the fold')
})

// Bounded preamble tolerance (review-found P0): dense CJK spans sometimes
// open with 1–3 lead-in lines before the first '## ' section. The old
// zero-tolerance receipt rejected them, re-billing a full summarization
// call per retry and — at give-up — leaving the span on the surface
// forever (observed live as repeated 'summarization produced no text
// summary content' retries in this very session).
test('stripBoundedPreamble: strips a short lead-in before the first ## heading', () => {
  const out = stripBoundedPreamble([text('总结如下：\n这是该 span 的压缩摘要引言。\n## What happened\n- 甲')])
  assert.deepEqual(out, [text('## What happened\n- 甲')], 'the lead-in lines are gone, the heading survives')
})

test('stripBoundedPreamble: blank lines ride along and never count toward the line bound', () => {
  const out = stripBoundedPreamble([text('引言行。\n\n\n## What happened\n- 甲')])
  assert.deepEqual(out, [text('## What happened\n- 甲')], 'two blank lines + one lead-in line stay within the ≤3-line bound')
})

test('stripBoundedPreamble: a summary already opening with the heading is returned unchanged', () => {
  const blocks = [text('## What happened\n- 甲'), text('tail')]
  assert.equal(stripBoundedPreamble(blocks), blocks, 'same reference, nothing to strip')
})

test('stripBoundedPreamble: four lead-in lines, an oversized lead-in, or no heading at all reject', () => {
  assert.equal(stripBoundedPreamble([text('一\n二\n三\n四\n## What happened')]), undefined, 'more than MAX_PREAMBLE_LINES non-empty lines')
  assert.equal(stripBoundedPreamble([text('引'.repeat(401) + '\n## What happened')]), undefined, 'a single line beyond MAX_PREAMBLE_CHARS')
  assert.equal(stripBoundedPreamble([text('全部正文，没有任何标题。')]), undefined, 'no ## heading in reach')
  assert.equal(stripBoundedPreamble([]), undefined, 'no non-empty text block')
  assert.equal(stripBoundedPreamble(null), undefined, 'non-array input')
})

test('stripBoundedPreamble: never mutates the input blocks', () => {
  const original = text('引言。\n## What happened\n- 甲')
  const snapshot = original.text
  stripBoundedPreamble([original])
  assert.equal(original.text, snapshot, 'the input block is untouched')
})

test('resolveBlockAssembler: returns the class when dsh-llm resolves', async () => {
  class FakeAssembler {}
  const cls = await resolveBlockAssembler(async () => ({ BlockAssembler: FakeAssembler }))
  assert.equal(cls, FakeAssembler)
})

test('resolveBlockAssembler: throws at BUILD time when dsh-llm is unresolvable or malformed', async () => {
  // The old stand-in degraded to a no-op assembler that failed only AFTER
  // a full, billed summarization call; failing here keeps the drain on the
  // zero-LLM path ('engine unavailable' HOLD).
  await assert.rejects(resolveBlockAssembler(async () => { throw new Error('boom') }), /BlockAssembler unavailable: boom/)
  await assert.rejects(resolveBlockAssembler(async () => ({})), /export missing/)
  await assert.rejects(resolveBlockAssembler(async () => null), /export missing/)
})

// --- shimWaterfall (the 0.1.6-alpha recover-loop seam) ----------------------
// dsh 0.1.6-alpha's summarizeCompaction wraps summarize in a recover loop:
// on error it calls ctx.waterfall('compaction/summary-error', payload,
// () => false) — a listener returning true retries a re-prepared span. The
// ScopedEngine's shim ctx is not a cordis Context; without the method every
// scoped-fold error surfaced as a masking TypeError instead of its cause.
test('shimWaterfall: delegates verbatim when the real Context has the method', () => {
  const seen = []
  const ctx = { waterfall: (name, payload, next) => { seen.push([name, payload]); return next !== undefined ? true : 'nodefault' } }
  const wf = shimWaterfall(ctx)
  assert.equal(wf('compaction/summary-error', { a: 1 }, () => false), true, 'real listeners run, their verdict wins')
  assert.deepEqual(seen, [['compaction/summary-error', { a: 1 }]], 'name and payload forwarded verbatim')
})

test('shimWaterfall: without a real waterfall the caller-supplied default runs', () => {
  const wf = shimWaterfall({})
  let called = false
  assert.equal(wf('compaction/summary-error', {}, () => { called = true; return false }), false)
  assert.equal(called, true, 'next() is the host\'s own () => false default — original error rethrows, drain retries at the boundary')
  assert.equal(wf('ev', {}, undefined), false, 'no default at all → false, never undefined')
  assert.equal(shimWaterfall(null)('ev', {}, () => 42), 42, 'a null ctx still runs the default')
})

test('shimWaterfall: a real waterfall throwing propagates (never masks, never swallows)', () => {
  const wf = shimWaterfall({ waterfall: () => { throw new Error('dispatch down') } })
  assert.throws(() => wf('ev', {}, () => false), /dispatch down/)
})

// --- foldRequestOptions (the 0.1.6-alpha.2 prefix-cache seam) ----------------
// The zai/glm adapter on dsh 0.1.6-alpha.2 threads reasoningEffort into the
// request's token stream; a fold options object without the routed config
// diverged from every main request right after the system+tools block and
// re-billed the whole prefix (live: 48.0% → 90.6% hit with the spread).
test('foldRequestOptions: spreads the routed config (reasoningEffort rides along), maxTokens stripped', () => {
  const options = foldRequestOptions({
    latest: { provider: 'p1', model: 'm1', reasoningEffort: 'max', maxTokens: 131072, temperature: 0.7 },
    target: { provider: 'p2', model: 'm2' },
    input: {},
    messages: [],
    sessionId: 's1',
    signal: undefined
  })
  assert.equal(options.reasoningEffort, 'max', 'adapter knobs from the latest routed request ride along')
  assert.equal(options.temperature, 0.7, 'unknown future config fields spread too — mirror, do not cherry-pick')
  assert.equal(options.maxTokens, undefined, 'product ruling: no summary-length cap; generation params never affect the input-prefix cache')
  assert.equal(options.provider, 'p2', 'resolved fold target overrides the header provider')
  assert.equal(options.model, 'm2')
  assert.equal(options.sessionId, 's1')
  assert.equal(options.purpose, 'compaction')
  assert.equal('signal' in options, false)
})

test('foldRequestOptions: no routed header at all still yields a minimal, valid options object', () => {
  const options = foldRequestOptions({
    latest: undefined,
    target: { provider: 'p', model: 'm' },
    input: { system: 'SYS', tools: [{ name: 't' }] },
    messages: [{ role: 'user' }],
    sessionId: 's',
    signal: 'SIG'
  })
  assert.equal(options.provider, 'p')
  assert.equal(options.system, 'SYS', 'a host that still sends a separate system field keeps it')
  assert.deepEqual(options.tools, [{ name: 't' }])
  assert.equal(options.signal, 'SIG')
  assert.equal(options.maxTokens, undefined)
})

test('foldRequestOptions: input.system/tools absent → fields absent, never undefined-valued', () => {
  const options = foldRequestOptions({ latest: {}, target: { provider: 'p', model: 'm' }, input: {}, messages: [], sessionId: 's', signal: undefined })
  assert.equal('system' in options, false)
  assert.equal('tools' in options, false)
})

// --- the 0.3.0-rc.2 seams ------------------------------------------------
// dsh-compaction-basic's summarizer passes toolHistory: agent.session
// .toolHistory() (src/summarizer.ts:133). The fold envelope must mirror that
// head or it stops being a strict prefix of the main request on routes that
// project tool additions/removals, and the span is re-billed.
test('foldRequestOptions: mirrors the host toolHistory head, absent when the host has none', () => {
  const toolHistory = { tools: [{ name: 't' }], updates: [] }
  const withHistory = foldRequestOptions({ latest: {}, target: { provider: 'p', model: 'm' }, input: {}, messages: [], sessionId: 's', toolHistory })
  assert.equal(withHistory.toolHistory, toolHistory, 'the host head rides the fold request')
  const without = foldRequestOptions({ latest: {}, target: { provider: 'p', model: 'm' }, input: {}, messages: [], sessionId: 's' })
  assert.equal('toolHistory' in without, false, 'an older host without the method keeps the previous head')
})

test('isOwnFoldRequest: true only for our own fold envelope', () => {
  const ours = foldRequestOptions({ latest: {}, target: { provider: 'p', model: 'm' }, input: {}, messages: [], sessionId: 's' })
  assert.equal(isOwnFoldRequest(ours), true)
  // The host's compaction call is a LOOK-ALIKE: same purpose, same source-less
  // final user instruction. It must read as NOT ours, or the
  // detailed-checkpoint swap would skip exactly the stream it exists for.
  const hostCall = {
    provider: 'p',
    model: 'm',
    messages: [...ours.messages, { role: 'user', content: [{ type: 'text', text: 'Summarize the conversation so far.' }] }],
    purpose: 'compaction'
  }
  assert.equal(isOwnFoldRequest(hostCall), false)
  assert.equal(isOwnFoldRequest(undefined), false)
  assert.equal(isOwnFoldRequest(null), false)
  assert.equal(isOwnFoldRequest('compaction'), false)
})

test('shimSessionProjections: delegates the base constructor registration to the host registry', async () => {
  const definition = { key: 'compactionAnsweredRoute' }
  let seen
  const handle = { stateOf: () => 'route', readerFor: () => () => 'route', dispose: async () => {} }
  const shim = shimSessionProjections({ sessionProjections: { register: (d) => { seen = d; return Promise.resolve(handle) } } })
  assert.equal(await shim.register(definition), handle, 'the host registry is the one that registers')
  assert.equal(seen, definition)
})

test('shimSessionProjections: an absent or failing registry degrades to an inert, awaitable handle', async () => {
  for (const ctx of [
    {},
    { sessionProjections: undefined },
    { sessionProjections: { register: () => { throw new Error('SESSION_STATE_VERSION_CONFLICT') } } }
  ]) {
    const shim = shimSessionProjections(ctx)
    const handle = await shim.register({ key: 'compactionAnsweredRoute' })
    assert.equal(handle.stateOf('session'), undefined)
    await handle.dispose()
  }
  // An unregisterable construction must never be the reason a fold cannot run.
  assert.doesNotThrow(() => shimSessionProjections(undefined).register({ key: 'k' }))
})
