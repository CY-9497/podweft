// Shared by the desktop worker and the scheduler in the lead's chat.
export const firstTaskKey = 'podweft:first-task'
export const firstKey = (team: string) => firstTaskKey + ':' + team
export const firstJob = 'first-handoff'
export interface FirstRequest {
  intakeId: string
  role: string
  team: string
  revision: number
  delivery: 'uncertain' | 'sent'
  spec: { title: string; project: string; criteria: string[]; [field: string]: unknown }
}
