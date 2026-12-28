export {}
declare global {
  interface Window {
    orca: OrcaPanel
  }
  interface OrcaPanel {
    on(event: 'theme', fn: (theme: { colorScheme: string }) => void): void
    plugin: {
      on(key: string, fn: (value: any) => unknown): void
      request(key: string, values: object): Promise<any>
    }
  }
  const orca: OrcaPanel
}
