/**
 * Researchzy plugin for DeepSeek Harness: registers Researchzy's hosted MCP server with the shared MCP manager for
 * this plugin's lifetime, tells the model to call it the Researchzy plugin, and shows the account on the Plugins page
 * while the account registry runs. The manager owns connection, OAuth authorization, saved grants, and sign-out; once
 * a grant exists, the server's `mcp__researchzy__*` tools reach every conversation on the Host.
 *
 * Shaped like DSH's own Linear connector (packages/connector/linear). Plain JavaScript, so a Git install needs no
 * build step.
 */

export const name = 'researchzy'
export const inject = ['mcpManager', 'systemPrompt']

// A fixed server name keeps tool names stable, and a fixed credential key lets a reinstalled plugin reuse its grant.
// The OAuth callback path is derived from the key (/mcp/oauth/callback/<sha256 of the key>), so Researchzy registers
// that path for the researchzy-dsh client; changing the key breaks sign-in.
const SERVER_NAME = 'researchzy'
const CREDENTIAL_KEY = 'mcp-client/researchzy'
const PACKAGE_NAME = 'dsh-researchzy'

const DEFAULTS = {
  /** Streamable HTTP MCP endpoint. */
  url: 'https://app.researchzy.com/mcp',
  /** Public OAuth client registered on Researchzy for DeepSeek Harness. */
  clientId: 'researchzy-dsh',
  /** `eager` sends every Researchzy tool with each request; the skills call them by name. */
  toolLoading: 'eager',
}

const GUIDANCE = 'Tools named `mcp__researchzy__*` come from the Researchzy plugin. In user-facing replies, call it the Researchzy plugin, not MCP.'
  + ' If no `mcp__researchzy__*` tool appears in your tool list, Researchzy is not connected yet; ask the user to connect it on the Researchzy plugin page in Plugins.'

/** Plugins page text; Researchzy is English only. */
export const COPY = {
  title: { en: 'Researchzy account' },
  connect: { en: 'Connect Researchzy' },
  activation: {
    title: { en: 'Connect your Researchzy account' },
    body: { en: 'The Researchzy plugin is on. Connect your Researchzy account to use it in conversations.' },
  },
  detail: {
    disconnected: { en: 'Connect your Researchzy account to search papers, manage your library and read PDFs right from a conversation.' },
    waitingBrowser: { en: 'Finish signing in to Researchzy in your browser.' },
    authorizing: { en: 'Connecting your Researchzy account…' },
    connecting: { en: 'Connecting to Researchzy…' },
    connected: { en: 'Researchzy is connected. Conversations can search papers and use your library.' },
    rejected: { en: 'Researchzy no longer accepts this connection. Connect again.' },
    scope: { en: 'This connection lacks a permission Researchzy needs. Connect again.' },
  },
  signOut: {
    title: { en: 'Sign out of Researchzy?' },
    body: { en: 'This removes the saved Researchzy sign-in from this computer. Your Researchzy account and library stay as they are.' },
  },
  notice: {
    connected: { en: 'Researchzy connected' },
    signedOut: { en: 'Signed out of Researchzy' },
  },
}

/**
 * Register the Researchzy server, its naming guidance and, while the account registry runs, its Plugins page account;
 * all are withdrawn when the plugin unloads.
 * @param {import('@deepseek-ai/cordis').Context} ctx - Context carrying the MCP manager and system prompt.
 * @param {Partial<typeof DEFAULTS>} [config] - Endpoint, OAuth client and tool loading overrides.
 */
export function apply(ctx, config) {
  const { url, clientId, toolLoading } = { ...DEFAULTS, ...config }
  ctx.mcpManager.register(SERVER_NAME, {
    transport: 'streamable-http',
    url,
    oauth: { credentialKey: CREDENTIAL_KEY, clientId },
    toolLoading,
  })
  ctx.systemPrompt.section({
    name: SERVER_NAME,
    order: ctx.systemPrompt.getSectionOrder('MCP_SERVERS'),
    text: GUIDANCE,
  })
  ctx.inject(['mcpAccounts'], (scope) => {
    scope.effect(() => scope.mcpAccounts.register({ server: SERVER_NAME, packageName: PACKAGE_NAME, copy: COPY }), 'researchzy: Plugins page account')
  })
}
