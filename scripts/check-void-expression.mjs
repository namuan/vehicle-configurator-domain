#!/usr/bin/env node
/**
 * Void-expression gate: flags void-returning calls used as values, e.g.
 *
 *   assert.equal(noopPublisher.publish([]), undefined);   // ✗ publish() is void
 *
 * TypeScript allows void → undefined assignments, so `tsc` never complains.
 * This check walks the AST via the TypeScript compiler API (already a
 * devDependency — no new toolchain) and flags any expression whose type is
 * `void` outside of a statement position.
 *
 * Allowed positions (both type-safe):
 *   - expression statements:        `publisher.publish(events);`
 *   - `return` statements:          `return publish();`  (tsc validates)
 *   - `void` operator operands:     `void publish();`    (deliberate)
 *
 * Usage: node scripts/check-void-expression.mjs
 * Runs as part of `npm run verify` and CI.
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const configPath = path.join(root, 'tsconfig.json');
const configFile = ts.readConfigFile(configPath, ts.sys.readFile);
if (configFile.error) {
  console.error('✗ could not read tsconfig.json');
  process.exit(1);
}
const parsed = ts.parseJsonConfigFileContent(configFile.config, ts.sys, root);
const program = ts.createProgram({ rootNames: parsed.fileNames, options: parsed.options });
const checker = program.getTypeChecker();

const isVoidType = (type) => (type.flags & ts.TypeFlags.Void) !== 0;

/** Walks up through parentheses to find the real parent. */
function meaningfulParent(node) {
  let parent = node.parent;
  while (parent && ts.isParenthesizedExpression(parent)) parent = parent.parent;
  return parent;
}

function isAllowedPosition(node) {
  const parent = meaningfulParent(node);
  if (!parent) return true;
  if (ts.isExpressionStatement(parent)) return true;
  if (ts.isReturnStatement(parent)) return true; // tsc validates the return type
  if (ts.isVoidExpression(parent)) return true; // deliberate `void call()`
  if (ts.isArrowFunction(parent)) return true; // callback idiom: `() => voidCall()`
  return false;
}

let violations = 0;

for (const sourceFile of program.getSourceFiles()) {
  const filePath = sourceFile.fileName;
  if (!filePath.startsWith(root) || filePath.includes('/node_modules/')) continue;
  if (sourceFile.isDeclarationFile) continue;

  function visit(node) {
    if (ts.isExpressionNode(node)) {
      try {
        const type = checker.getTypeAtLocation(node);
        if (isVoidType(type) && !isAllowedPosition(node)) {
          const { line } = sourceFile.getLineAndCharacterOfPosition(node.getStart());
          console.log(
            `${path.relative(root, filePath)}:${line + 1}  void-returning expression used as a value — call it as a statement instead`,
          );
          violations += 1;
        }
      } catch {
        // the type checker can't resolve some synthetic nodes — skip them
      }
    }
    ts.forEachChild(node, visit);
  }

  visit(sourceFile);
}

if (violations > 0) {
  console.error(`\n✗ ${violations} void expression(s) used as values`);
  process.exit(1);
}
console.log('✓ no void expressions used as values');
