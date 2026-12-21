// shared/ must stay importable by the backend (Node + TypeScript, no React
// Native). See "Shared code" in AGENTS.md.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

const sharedDir = path.join(__dirname, '../shared');
// Third-party packages shared code may import. The backend must install
// each one; add to this list only with that in mind.
const allowedPackages = new Set(['dayjs']);

const files = fs
  .readdirSync(sharedDir, { recursive: true })
  .filter(name => /\.[cm]?[jt]sx?$/.test(name))
  .map(name => path.join(sharedDir, name));

test('shared/ contains only TypeScript modules', () => {
  assert.ok(files.length > 0);
  for (const file of files) {
    assert.match(file, /\.ts$/, `${path.relative(sharedDir, file)} is not .ts`);
    assert.doesNotMatch(file, /\.d\.ts$/);
  }
});

test('shared/ imports only allowed packages and other shared/ files', () => {
  const problems = [];
  for (const file of files) {
    const { importedFiles } = ts.preProcessFile(
      fs.readFileSync(file, 'utf8'),
      true,
      true
    );
    for (const { fileName: specifier } of importedFiles) {
      const where = `${path.relative(sharedDir, file)} imports '${specifier}'`;
      if (specifier.startsWith('.')) {
        const target = path.resolve(path.dirname(file), specifier);
        if (path.relative(sharedDir, target).startsWith('..'))
          problems.push(`${where} (outside shared/)`);
      } else if (!allowedPackages.has(specifier)) {
        problems.push(`${where} (package not allowed)`);
      }
    }
  }
  assert.deepEqual(problems, []);
});

test('shared/ type-checks without DOM, React Native or Node globals', () => {
  const program = ts.createProgram(files, {
    strict: true,
    noEmit: true,
    target: ts.ScriptTarget.ES2020,
    module: ts.ModuleKind.CommonJS,
    moduleResolution: ts.ModuleResolutionKind.Node10,
    esModuleInterop: true,
    skipLibCheck: true,
    lib: ['lib.es2020.d.ts'],
    types: [],
  });
  const diagnostics = ts
    .getPreEmitDiagnostics(program)
    .map(diagnostic =>
      ts.flattenDiagnosticMessageText(diagnostic.messageText, '\n')
    );
  assert.deepEqual(diagnostics, []);
});
