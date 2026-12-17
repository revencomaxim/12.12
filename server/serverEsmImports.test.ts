import assert from 'node:assert/strict';
import fs from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import path from 'node:path';
import test from 'node:test';
import { parseAst } from 'vite';

interface ImportViolation {
  file: string;
  line: number;
  kind: string;
  specifier: string;
  reason: 'missing_extension' | 'missing_target' | 'directory_import' | 'unsupported_tsx' | 'tsconfig_alias';
}

const VALID_RUNTIME_RELATIVE_EXT_RE = /\.(ts|js|mjs|cjs|json)$/;
const RESOLVE_PROBE_EXTS = ['.ts', '.tsx', '.js', '.mjs', '.cjs', '.json'];

function resolveRelativeTarget(fromFile: string, specifier: string): string | null {
  const raw = path.resolve(path.dirname(fromFile), specifier);
  if (fs.existsSync(raw) && fs.statSync(raw).isFile()) {
    return raw;
  }
  for (const ext of RESOLVE_PROBE_EXTS) {
    if (fs.existsSync(raw + ext) && fs.statSync(raw + ext).isFile()) {
      return raw + ext;
    }
  }
  for (const ext of RESOLVE_PROBE_EXTS) {
    const indexPath = path.join(raw, `index${ext}`);
    if (fs.existsSync(indexPath) && fs.statSync(indexPath).isFile()) {
      return indexPath;
    }
  }
  return null;
}

function walkAst(node: unknown, visitor: (n: Record<string, unknown>) => void): void {
  if (!node || typeof node !== 'object') return;
  if (Array.isArray(node)) {
    for (const item of node) walkAst(item, visitor);
    return;
  }
  const rec = node as Record<string, unknown>;
  if (typeof rec.type === 'string') {
    visitor(rec);
  }
  for (const key of Object.keys(rec)) {
    if (key === 'start' || key === 'end' || key === 'loc') continue;
    walkAst(rec[key], visitor);
  }
}

function extractRuntimeSpecifiersFromSource(
  filePath: string,
  rawCode: string
): Array<{ specifier: string; kind: string; line: number }> {
  const jsCode = /\.tsx?$/.test(filePath)
    ? stripTypeScriptTypes(rawCode, { mode: 'strip' })
    : rawCode;

  const ast = parseAst(jsCode);
  const results: Array<{ specifier: string; kind: string; line: number }> = [];

  walkAst(ast, (node) => {
    const type = node.type;
    if (
      type === 'ImportDeclaration' ||
      type === 'ExportNamedDeclaration' ||
      type === 'ExportAllDeclaration'
    ) {
      const source = node.source as Record<string, unknown> | null | undefined;
      if (source && typeof source.value === 'string') {
        const offset = typeof source.start === 'number' ? source.start : 0;
        const line = jsCode.slice(0, offset).split('\n').length;
        results.push({ specifier: source.value, kind: String(type), line });
      }
    } else if (type === 'ImportExpression') {
      const source = node.source as Record<string, unknown> | null | undefined;
      if (source && source.type === 'Literal' && typeof source.value === 'string') {
        const offset = typeof source.start === 'number' ? source.start : 0;
        const line = jsCode.slice(0, offset).split('\n').length;
        results.push({ specifier: source.value, kind: 'ImportExpression', line });
      }
    }
  });

  return results;
}

function auditServerEsmImportGraph(entryFile: string): {
  visitedFiles: string[];
  violations: ImportViolation[];
} {
  const root = process.cwd();
  const visited = new Set<string>();
  const visitedFiles: string[] = [];
  const violations: ImportViolation[] = [];

  const visit = (filePath: string) => {
    const normalized = path.resolve(filePath);
    if (visited.has(normalized)) return;
    visited.add(normalized);

    const relFile = path.relative(root, normalized);
    visitedFiles.push(relFile);

    const rawCode = fs.readFileSync(normalized, 'utf8');
    const specs = extractRuntimeSpecifiersFromSource(normalized, rawCode);

    for (const { specifier, kind, line } of specs) {
      if (specifier.startsWith('@/')) {
        violations.push({
          file: relFile,
          line,
          kind,
          specifier,
          reason: 'tsconfig_alias',
        });
        continue;
      }

      if (!specifier.startsWith('./') && !specifier.startsWith('../')) {
        continue;
      }

      const target = resolveRelativeTarget(normalized, specifier);
      const exactResolved = path.resolve(path.dirname(normalized), specifier);
      const isDir = fs.existsSync(exactResolved) && fs.statSync(exactResolved).isDirectory();

      if (specifier.endsWith('.tsx')) {
        violations.push({
          file: relFile,
          line,
          kind,
          specifier,
          reason: 'unsupported_tsx',
        });
      } else if (isDir || !VALID_RUNTIME_RELATIVE_EXT_RE.test(specifier)) {
        violations.push({
          file: relFile,
          line,
          kind,
          specifier,
          reason: isDir ? 'directory_import' : 'missing_extension',
        });
      } else if (!target) {
        violations.push({
          file: relFile,
          line,
          kind,
          specifier,
          reason: 'missing_target',
        });
      }

      if (target && /\.(ts|tsx|js|mjs|cjs)$/.test(target)) {
        visit(target);
      }
    }
  };

  visit(entryFile);
  return { visitedFiles, violations };
}

test('Node 22 native ESM runtime import graph from server.ts has zero extensionless or broken relative imports', () => {
  const entry = path.resolve(process.cwd(), 'server.ts');
  assert.ok(fs.existsSync(entry), 'server.ts must exist at repository root');

  const { visitedFiles, violations } = auditServerEsmImportGraph(entry);
  assert.ok(
    visitedFiles.length >= 100,
    `Expected server.ts import graph to cover backend modules, scanned ${visitedFiles.length}`
  );

  assert.deepEqual(
    violations,
    [],
    `Found Node 22 ESM runtime import violations reachable from server.ts:\n${JSON.stringify(violations, null, 2)}`
  );
});

test('visualStudioStorage.ts and scriptBriefModalUtils.ts type-stripped modules satisfy Node 22 explicit extensions', () => {
  for (const relPath of [
    'src/components/visual-studio/visualStudioStorage.ts',
    'src/utils/scriptBriefModalUtils.ts',
  ]) {
    const absPath = path.resolve(process.cwd(), relPath);
    const specs = extractRuntimeSpecifiersFromSource(absPath, fs.readFileSync(absPath, 'utf8'));
    for (const item of specs) {
      if (item.specifier.startsWith('./') || item.specifier.startsWith('../')) {
        assert.match(
          item.specifier,
          VALID_RUNTIME_RELATIVE_EXT_RE,
          `${relPath}:${item.line} runtime import "${item.specifier}" must include an explicit extension`
        );
        const target = resolveRelativeTarget(absPath, item.specifier);
        assert.ok(target, `${relPath}:${item.line} target "${item.specifier}" must exist on disk`);
      }
    }
  }
});
