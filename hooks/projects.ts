import type { SceneName } from '../types'

/**
 * Which scene fits which project: its folders, and the names it goes by in a prompt.
 * These are examples. Put your own folders and project names in; without a match, Clawd types on its laptop.
 */
const PROJECTS: { scene: SceneName; folder: RegExp; name: RegExp }[] = [
  { scene: 'carpentry', folder: /\/(woodwork|furniture)\b/i, name: /\b(woodwork|furniture app)\b/i },
  { scene: 'press', folder: /\/print-shop\b/i, name: /\bprint shop\b/i },
  { scene: 'sword', folder: /\/games?\b/i, name: /\bsword game\b/i },
  { scene: 'website', folder: /\/websites?\b/i, name: /\bwebsites?\b/i },
  { scene: 'checklist', folder: /\/(planner|todo)\b/i, name: /\b(planner|todo app)\b/i },
  { scene: 'hologram', folder: /\/dashboard\b/i, name: /\bdashboard\b/i },
  { scene: 'mail', folder: /\/mail\b/i, name: /\bmail app\b/i },
  { scene: 'book', folder: /\/notes\b/i, name: /\b(my notes|obsidian)\b/i },
]
const SECURITY = /\b(security|sicherheit\w*|vulnerabilit\w+|pentest\w*|npm audit|gitleaks|semgrep|secrets? scan\w*|scan_secrets)\b/i
/** Tools borrowed from another project's folder say nothing about the work. */
const BORROWED = /\S*node_modules\S*/g

/** The project a path or command is in. The last one named counts: a command often starts somewhere else. */
export function sceneOfPath(text: string): SceneName | null {
  const path = text.replace(/\\ /g, ' ').replace(BORROWED, '')
  const found = PROJECTS.map(({ scene, folder }) => ({ scene, at: lastMatch(path, folder) })).filter(({ at }) => at >= 0)

  return found.sort((a, b) => b.at - a.at)[0]?.scene ?? null
}

/** The project a prompt names. Two or more at once settle nothing. */
export function sceneOfPrompt(text: string): SceneName | null {
  const named = PROJECTS.filter(({ name }) => name.test(text))

  return named.length === 1 ? named[0]!.scene : null
}

/** The name of the app's Project a chat belongs to, from the line that tells Claude about it. */
export function projectNamed(instructions: string): string | null {
  return /^Project: "([^"\n]+)" \(id: `chan_/m.exec(instructions)?.[1] ?? null
}

export const isSecurityWork = (text: string) => SECURITY.test(text)

function lastMatch(text: string, pattern: RegExp): number {
  return [...text.matchAll(new RegExp(pattern.source, 'gi'))].at(-1)?.index ?? -1
}

/** What a tool call names: its file, folder, skill or command. Of a command the first line, never a script's text. */
export function namedBy(call: object): string {
  const { file_path, notebook_path, path, skill, command } = call as Record<string, unknown>
  const firstLine = typeof command === 'string' ? command.split(/<<|\n/)[0] : undefined

  return [file_path, notebook_path, path, skill, firstLine].filter(value => typeof value === 'string').join(' ')
}
