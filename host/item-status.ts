// Native storage and CLI releases use different spellings. Preserve unknown
// values so a new host state can never be mistaken for a known completion.
export function itemStatus(status: string) {
  switch (status) {
    case 'working':
    case 'in_progress':
      return 'in-progress'
    case 'needs_you':
      return 'needs-you'
    case 'cancelled':
      return 'canceled'
    default:
      return status
  }
}
