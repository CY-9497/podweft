import type { PanelEvents, PanelRequests } from './ui/contracts'
declare global {
  interface Window {
    orca: OrcaPanel
  }
  interface OrcaPanel {
    on(event: 'theme', fn: (theme: { colorScheme: string }) => void): void
    plugin: {
      on<K extends keyof PanelEvents>(key: K, fn: (value: PanelEvents[K]) => unknown): void
      request<K extends keyof PanelRequests>(
        key: `pw.${K}`,
        values: object,
      ): Promise<ReturnType<PanelRequests[K]>>
    }
  }
  const orca: OrcaPanel
}
