// The plugin directories as DeepSeek Harness bundles, checked with a fake Cordis context:
// node --test deepseek-harness/*.test.mjs
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

const PLUGINS = fileURLToPath(new URL('../plugins/', import.meta.url))
const marketplace = JSON.parse(readFileSync(new URL('../.claude-plugin/marketplace.json', import.meta.url), 'utf8'))
const plugins = marketplace.plugins.map((entry) => entry.name)

function fakeContext() {
  const calls = { servers: [], sections: [], providers: [], accounts: [] }
  const ctx = {
    mcpManager: { register: (name, entry) => calls.servers.push({ name, entry }) },
    systemPrompt: {
      getSectionOrder: (key) => (key === 'MCP_SERVERS' ? 700 : assert.fail(key)),
      section: (section) => calls.sections.push(section),
    },
    skills: { registerProvider: (factory) => calls.providers.push(factory({ invalidate() {} })) },
    inject: (services, callback) => {
      assert.deepEqual(services, ['mcpAccounts'])
      callback({
        mcpAccounts: { register: (account) => calls.accounts.push(account) },
        effect: (fn) => fn(),
      })
    },
  }
  return { ctx, calls }
}

for (const plugin of plugins) {
  const dir = join(PLUGINS, plugin)
  const pkg = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'))

  test(`${pkg.name}: manifest declares a bundle and only existing files`, () => {
    assert.equal(pkg.name, `dsh-${plugin}`)
    assert.equal(pkg.version, JSON.parse(readFileSync(join(dir, '.claude-plugin', 'plugin.json'), 'utf8')).version)
    assert.deepEqual(pkg.dsh, { bundle: { patch: './dsh/cordis.patch.yml' } })
    assert.ok(pkg.engines.dsh)
    for (const file of pkg.files.filter((entry) => !entry.startsWith('!'))) {
      assert.ok(existsSync(join(dir, file)), `${pkg.name} lists missing ${file}`)
    }
    for (const target of Object.values(pkg.exports)) {
      const path = target.includes('*') ? target.slice(0, target.indexOf('*')) : target
      assert.ok(existsSync(join(dir, path)), target)
    }
    const meta = JSON.parse(readFileSync(join(dir, 'locale', 'en.json'), 'utf8')).meta
    assert.match(meta.title, /^Researchzy/)
    assert.ok(meta.description.length > 10)
    const patch = readFileSync(join(dir, 'dsh', 'cordis.patch.yml'), 'utf8')
    assert.match(patch, new RegExp(`id: ${plugin}-skills\\n\\s+name: dsh-${plugin}/skills`))
  })

  test(`${pkg.name}: the npm package holds the skills and no host manifests`, () => {
    const [packed] = JSON.parse(execFileSync('npm', ['pack', '--dry-run', '--json', '--ignore-scripts', dir], { encoding: 'utf8' }))
    const paths = packed.files.map((file) => file.path)
    for (const required of ['package.json', 'README.md', 'LICENSE', 'locale/en.json', 'dsh/skills.js', 'dsh/skills.json', 'dsh/cordis.patch.yml']) {
      assert.ok(paths.includes(required), `${pkg.name} packs no ${required}`)
    }
    assert.ok(paths.some((path) => /^skills\/[^/]+\/SKILL\.md$/.test(path)))
    assert.deepEqual(paths.filter((path) => /^(\.claude-plugin|\.codex-plugin|\.mcp\.json|docs)\b|__pycache__/.test(path)), [])
  })

  test(`${pkg.name}: skills provider lists and loads every skill`, async () => {
    const { apply, inject } = await import(join(dir, 'dsh', 'skills.js'))
    assert.deepEqual(inject, ['skills'])
    const { ctx, calls } = fakeContext()
    apply(ctx)
    assert.equal(calls.providers.length, 1)
    const provider = calls.providers[0]
    assert.equal(provider.name, pkg.name)
    const candidates = await provider.list({ cwd: process.cwd() })
    const onDisk = readdirSync(join(dir, 'skills'), { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name)
    assert.deepEqual(candidates.map((c) => c.name).sort(), onDisk.sort())
    for (const candidate of candidates) {
      assert.match(candidate.name, /^[a-z0-9]+(-[a-z0-9]+)*$/)
      assert.ok(candidate.description.length > 20)
      assert.equal(candidate.resourceBase.kind, 'directory')
      assert.ok(existsSync(join(candidate.resourceBase.path, 'SKILL.md')))
      const loaded = await provider.get(candidate, {})
      assert.ok(!loaded.content.startsWith('---'), `${candidate.name} body keeps its frontmatter`)
      assert.ok(loaded.content.length > 200)
      assert.equal(loaded.rank, undefined)
      assert.equal(loaded.locator, undefined)
    }
  })
}

test('dsh-researchzy registers the MCP server, guidance and account', async () => {
  const { apply, inject, COPY } = await import(join(PLUGINS, 'researchzy', 'dsh', 'connector.js'))
  assert.deepEqual(inject, ['mcpManager', 'systemPrompt'])
  const { ctx, calls } = fakeContext()
  apply(ctx, undefined)
  assert.deepEqual(calls.servers, [{
    name: 'researchzy',
    entry: {
      transport: 'streamable-http',
      url: 'https://app.researchzy.com/mcp',
      oauth: { credentialKey: 'mcp-client/researchzy', clientId: 'researchzy-dsh' },
      toolLoading: 'eager',
    },
  }])
  assert.equal(calls.sections[0].name, 'researchzy')
  assert.equal(calls.sections[0].order, 700)
  assert.match(calls.sections[0].text, /mcp__researchzy__/)
  assert.deepEqual(calls.accounts, [{ server: 'researchzy', packageName: 'dsh-researchzy', copy: COPY }])
  // Researchzy is English only.
  assert.doesNotMatch(JSON.stringify(COPY) + calls.sections[0].text, /[　-鿿]/u)
})

test('dsh-researchzy config overrides the endpoint', async () => {
  const { apply } = await import(join(PLUGINS, 'researchzy', 'dsh', 'connector.js'))
  const { ctx, calls } = fakeContext()
  apply(ctx, { url: 'http://localhost:7070/mcp', toolLoading: 'on-demand' })
  assert.equal(calls.servers[0].entry.url, 'http://localhost:7070/mcp')
  assert.equal(calls.servers[0].entry.toolLoading, 'on-demand')
  assert.equal(calls.servers[0].entry.oauth.clientId, 'researchzy-dsh')
})

test('the OAuth callback path Researchzy registers matches the credential key', () => {
  // DSH: <web origin>/mcp/oauth/callback/<sha256(credentialKey)>; the server's researchzy-dsh client lists this path.
  const hash = createHash('sha256').update('mcp-client/researchzy').digest('hex')
  assert.equal(hash, 'd52ee51705cae0568a45f0135955db9cb1c36d7d829be5d5a8652855bd2a820d')
})
