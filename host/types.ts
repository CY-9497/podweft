import type { Row } from '../engine/store'
export type Bot = {
  id: string
  name: string
  paused?: boolean
  privateSkills?: Record<string, string>
  known?: boolean
  skills?: string[]
  shared?: string[]
}
export type Mount = { botId: string; id: string; attach: boolean; confirmed: boolean }
export interface Storage {
  get(key: string): Promise<any>
  set(key: string, value: unknown): Promise<unknown>
  delete(key: string): Promise<unknown>
}
export interface Panels {
  handle(key: string, fn: (payload: unknown) => unknown): void
  post(key: string, payload: Row): unknown
}
export interface Host {
  readonly grantedCapabilities?: readonly string[]
  readonly events?: {
    on(name: 'agent.status.changed', fn: (event: { state: string }) => void): { dispose(): void }
  }
  panels: Panels
  storage: Storage
  commands: { register(key: string, fn: () => Promise<void>): void }
  log(message: string): void
}
export type Role = {
  allowShared?: boolean
  roleKey?: string
  authority?: import('../engine/authority').Authority
  id: string
  name: string
  on: boolean
  group: string
  icon: string
  bot: string
  skills: string[]
  duty: string
}
export type Template = {
  teamId?: string
  general?: boolean
  tags?: string[]
  roles: Role[]
  starter?: boolean
}
export type Settings = { teams: string[]; templates: Template[] }
export type Input = { id: string; rev: string; confirmed: boolean; missingOnly?: boolean }
