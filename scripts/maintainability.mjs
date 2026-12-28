// Dependency and test checks work without Git. Only the optional report needs history.
import ts from "typescript";
import { posix } from "node:path";

const extensions = [".ts", ".tsx", ".js", ".jsx", ".mjs", ".mts", ".cjs", ".cts"];
export const product = path => /^(src|server\/src|packages\/(?:game-core|protocol)\/src)\/.*\.[cm]?[jt]sx?$/.test(path)
  && !/(?:\/__tests__\/|\.(?:test|spec|d|generated)\.[cm]?[jt]sx?$)/.test(path);

export function historySample(log) {
  // A shallow boundary looks like a commit adding every file. Skip it, as
  // well as the initial import of a full clone and non-product commits.
  return log.split(/^@/m).flatMap(part => {
    const [header, ...paths] = part.trim().split(/\r?\n/);
    if (!/^\S+\s+\S/.test(header)) return [];
    const files = new Set(paths.filter(product));
    return files.size ? [files] : [];
  }).slice(0, 150);
}

function literal(node) {
  if (ts.isAsExpression(node) || ts.isParenthesizedExpression(node)) return literal(node.expression);
  return ts.isStringLiteralLike(node) ? node.text : "";
}

// Count calls that read UI implementation files, not fixture JSON, media,
// rendered markup, module imports or strings inside unrelated assertions.
export function inspectModule(path, text) {
  const source = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, false);
  const edges = new Set(), reads = new Map();
  const test = !product(path);
  let answers = 0;
  function edge(specifier) {
    if (specifier.startsWith(".")) edges.add(posix.join(posix.dirname(path), specifier));
    else if (specifier.startsWith("/src/")) edges.add(specifier.slice(1));
    else if (specifier === "@supabase/supabase-js") edges.add(specifier);
  }
  function visit(n) {
    if (ts.isImportDeclaration(n)) {
      const clause = n.importClause;
      const bindings = clause?.namedBindings;
      if (!clause?.isTypeOnly && !(bindings && ts.isNamedImports(bindings) && !clause.name &&
        bindings.elements.length && bindings.elements.every(e => e.isTypeOnly))) edge(literal(n.moduleSpecifier));
    }
    if (ts.isExportDeclaration(n) && n.moduleSpecifier && !n.isTypeOnly) {
      const names = n.exportClause;
      if (!(names && ts.isNamedExports(names) && names.elements.length && names.elements.every(e => e.isTypeOnly))) {
        edge(literal(n.moduleSpecifier));
      }
    }
    if (ts.isCallExpression(n) && n.arguments.length) {
      const name = ts.isPropertyAccessExpression(n.expression) ? n.expression.name.text
        : ts.isIdentifier(n.expression) ? n.expression.text : "";
      if (name === "require" || n.expression.kind === ts.SyntaxKind.ImportKeyword) edge(literal(n.arguments[0]));
      if (test && name === "route" && n.arguments.length >= 2) {
        // Serving a fixture module is fine. Reading and rewriting the dev
        // server's implementation makes a smoke test depend on build output.
        const matcher = n.arguments[0].getText(source);
        const handler = n.arguments[1].getText(source);
        if (/\.[cm]?[jt]sx?\b/.test(matcher) && /\.fetch\s*\(/.test(handler)) {
          reads.set(matcher, (reads.get(matcher) ?? 0) + 1);
        }
      }
      if (test && ["readSource", "readPage", "readFile", "readFileSync"].includes(name)) {
        const input = n.arguments[0];
        const arg = ts.isNewExpression(input) && input.arguments?.length ? input.arguments[0] : input;
        const target = ts.isCallExpression(arg) && arg.arguments.length
          ? literal(arg.arguments[arg.arguments.length - 1]) : literal(arg);
        if (/\.[cm]?[jt]sx?$/.test(target) || (name === "readPage" && !target)) {
          const key = target || "(page parameter)";
          reads.set(key, (reads.get(key) ?? 0) + 1);
        }
      }
    }
    if (ts.isPropertyAssignment(n) && (ts.isIdentifier(n.name) ? n.name.text : literal(n.name)) === "type"
       && literal(n.initializer) === "ANSWER_DECISION") answers++;
    ts.forEachChild(n, visit);
  }
  visit(source);
  return { edges, answers, reads };
}

export function checkModules(files, limits) {
  const issues = [], graph = new Map();
  let answerCount = 0;
  for (const [path, info] of files) {
    if (!product(path)) {
      for (const [target, count] of info.reads) {
        if (count > (limits.testReads[path]?.[target] ?? 0)) {
          issues.push(path + " reads " + target + " × " + count + " — test behavior instead");
        }
      }
      continue;
    }
    if (path.startsWith("src/")) {
      answerCount += info.answers;
      if (info.answers && path !== limits.answerOwner) issues.push("Duplicate decision command owner: " + path);
    }
    const imports = new Set();
    const feature = /^src\/features\/([^/]+)\//.exec(path)?.[1];
    for (const edge of info.edges) {
      const dependency = /^src\/features\/([^/]+)(?:\/|$)/.exec(edge)?.[1];
      if (feature && dependency && feature !== dependency && !limits.featureDependencies?.[feature]?.includes(dependency)) {
        issues.push("Undeclared feature dependency: " + path + " → " + edge);
      }
      if (edge === "@supabase/supabase-js" && path.startsWith("src/") && !path.startsWith("src/transport/supabase/")) {
        issues.push("Use the platform adapter instead of the Supabase SDK: " + path);
      }
      for (const [group, forbidden] of Object.entries(limits.boundaries)) {
        if (path.startsWith(group) && forbidden.some(prefix => edge.startsWith(prefix))) {
          issues.push("Forbidden runtime dependency: " + path + " → " + edge);
        }
      }
      const stem = edge.replace(/\.[cm]?jsx?$/, "");
      const target = [edge, ...extensions.map(ext => stem + ext), ...extensions.map(ext => edge + "/index" + ext)]
        .find(p => files.has(p));
      if (target && product(target)) imports.add(target);
    }
    graph.set(path, imports);
  }
  if (answerCount !== 1) issues.push("Expected one decision answer builder, got " + answerCount);
  const done = new Set(), stack = [];
  function walk(path) {
    if (done.has(path)) return;
    const start = stack.indexOf(path);
    if (start >= 0) {
      issues.push("Runtime dependency cycle: " + [...stack.slice(start), path].join(" → "));
      return;
    }
    stack.push(path);
    for (const next of graph.get(path) ?? []) walk(next);
    stack.pop();
    done.add(path);
  }
  for (const path of graph.keys()) walk(path);
  return issues;
}
