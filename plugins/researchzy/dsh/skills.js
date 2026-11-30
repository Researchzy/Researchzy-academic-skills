/**
 * Researchzy skills for DeepSeek Harness: registers the skills of this plugin with the Host's skill registry.
 * `dsh/skills.json` (written by deepseek-harness/build.py from each SKILL.md's frontmatter) is the catalog; every
 * load re-reads the SKILL.md body, and the skill's directory is its resource base, so `scripts/` and `references/`
 * resolve.
 *
 * The same file ships as `dsh/skills.js` in every plugin directory, which is also the dsh-<plugin> npm package.
 */

import { readFileSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { join, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

const PACKAGE_ROOT = fileURLToPath(new URL('..', import.meta.url))
const PACKAGE_NAME = JSON.parse(readFileSync(join(PACKAGE_ROOT, 'package.json'), 'utf8')).name

export const name = `${PACKAGE_NAME}-skills`
export const inject = ['skills']

// BUNDLED_SKILL_RANK in @deepseek-ai/dsh-skill: lower ranks win, so a project or user skill of the same name wins.
const BUNDLED_RANK = 600

/** Strip the YAML frontmatter; the catalog already carries name and description. */
export function body(raw) {
  const frontmatter = /^---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/u.exec(raw)
  return (frontmatter === null ? raw : raw.slice(frontmatter[0].length)).trim()
}

/**
 * Register this plugin's skills; they are withdrawn when the plugin unloads.
 * @param {import('@deepseek-ai/cordis').Context} ctx - Context carrying the skill registry.
 */
export function apply(ctx) {
  const catalog = JSON.parse(readFileSync(new URL('./skills.json', import.meta.url), 'utf8'))
  const candidates = catalog.map((skill) => {
    const directory = join(PACKAGE_ROOT, 'skills', skill.name)
    return {
      name: skill.name,
      description: skill.description,
      invocation: { modelInvocable: true, userInvocable: true },
      provider: PACKAGE_NAME,
      source: 'bundled',
      rank: BUNDLED_RANK,
      path: join(directory, 'SKILL.md'),
      resourceBase: { kind: 'directory', path: directory.split(sep).join('/') },
      locator: join(directory, 'SKILL.md'),
    }
  })
  ctx.skills.registerProvider(() => ({
    name: PACKAGE_NAME,
    async list() {
      return candidates
    },
    async get(candidate, options) {
      const { rank: _rank, locator, ...summary } = candidate
      const raw = await readFile(locator, { encoding: 'utf8', signal: options?.signal })
      return { ...summary, content: body(raw) }
    },
  }))
}
