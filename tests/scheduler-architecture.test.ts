import { it, expect } from 'vitest'
import { build } from 'esbuild'
import { readFileSync } from 'node:fs'
import ts from 'typescript'

it('keeps the production dependency graph acyclic including re-exports, excluding type imports', async () => {
  const { metafile } = await build({
    entryPoints: ['scheduler/cli.ts'],
    bundle: true,
    metafile: true,
    write: false,
    platform: 'node',
    packages: 'external',
    format: 'cjs',
    target: 'node22',
  })
  const done = new Set<string>()
  function walk(key: string, path: string[]) {
    if (done.has(key)) return
    if (path.includes(key)) throw new Error([...path.slice(path.indexOf(key)), key].join(' -> '))
    for (const dep of metafile.inputs[key].imports) if (!dep.external) walk(dep.path, [...path, key])
    done.add(key)
  }
  walk('scheduler/cli.ts', [])
  expect(done.has('scheduler/mutation.ts')).toBe(true)
})
it('keeps explicit any out of command handling and business rules', () => {
  const violations: string[] = []
  const files = ts.sys.readDirectory('scheduler', ['.ts'])
  for (const path of files) {
    const tree = ts.createSourceFile(path, readFileSync(path, 'utf8'), ts.ScriptTarget.Latest)
    const before = violations.length
    function visit(node: ts.Node) {
      if (node.kind === ts.SyntaxKind.AnyKeyword)
        violations.push(path + ':' + (tree.getLineAndCharacterOfPosition(node.getStart(tree)).line + 1))
      ts.forEachChild(node, visit)
    }
    visit(tree)
    // Legacy dynamic field access and SQLite tuples. Do not expand either boundary.
    if (/[/\\](?:collections|runtime)\.ts$/.test(path) && violations.length - before <= 2)
      violations.length = before
  }
  expect(violations).toEqual([])
})
