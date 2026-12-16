const { Glob } = require("bun");
const { readFileSync } = require("node:fs");
const { join, resolve } = require("node:path");

const acorn = require("next/dist/compiled/acorn");
const tsTranspiler = new Bun.Transpiler({ loader: "ts" });
const tsxTranspiler = new Bun.Transpiler({ loader: "tsx" });

const TEST_ROOTS = new Set(["test", "it", "windowsTest", "macosTest"]);
const EQ_MATCHERS = new Set(["toBe", "toEqual", "toStrictEqual"]);
const WEAK_MATCHERS = new Set(["toBeDefined", "toBeTruthy", "toBeFalsy"]);
const WEAK_INSTANCE_CTORS = new Set(["Object", "Function"]);
const TEST_DIRECTORIES = ["src", "electron", "scripts/electron"];

function parseSource(source, filename = "fixture.js") {
  const normalized = filename.replaceAll("\\", "/");
  const isTsx = normalized.endsWith(".tsx");
  const isTs = normalized.endsWith(".ts");
  const transpiled = isTsx ? tsxTranspiler.transformSync(source)
    : isTs ? tsTranspiler.transformSync(source) : source;
  try {
    return acorn.parse(transpiled, { ecmaVersion: "latest", sourceType: "module", locations: true });
  } catch {
    return acorn.parse(transpiled, { ecmaVersion: "latest", sourceType: "script", locations: true });
  }
}

const identName = node => (node?.type === "Identifier" ? node.name : null);
const memberProp = node => (node?.type === "MemberExpression" && !node.computed ? identName(node.property) : null);

function isExecFileSpecifier(spec) {
  return spec === "./exec-file.cjs" || spec.endsWith("/exec-file.cjs");
}

function isRepoRelativeImport(spec) {
  return typeof spec === "string" && (spec.startsWith(".") || spec.startsWith("@/"));
}

function walkAst(node, visit, parents = []) {
  if (!node || typeof node !== "object") return;
  if (Array.isArray(node)) {
    for (const item of node) walkAst(item, visit, parents);
    return;
  }
  if (typeof node.type === "string") visit(node, parents);
  parents.push(node);
  for (const key of Object.keys(node)) {
    if (key === "loc" || key === "start" || key === "end") continue;
    const value = node[key];
    if (value && typeof value === "object") walkAst(value, visit, parents);
  }
  parents.pop();
}

function isTestCall(node) {
  if (node?.type !== "CallExpression") return false;
  let expr = node.callee;
  if (expr?.type === "CallExpression" && memberProp(expr.callee) === "each") {
    expr = expr.callee.object;
  }
  while (expr) {
    if (expr.type === "MemberExpression") expr = expr.object;
    else if (expr.type === "CallExpression" && memberProp(expr.callee) === "skipIf") expr = expr.callee.object;
    else break;
  }
  return TEST_ROOTS.has(identName(expr));
}

function patternSignature(pattern) {
  if (!pattern) return "";
  switch (pattern.type) {
    case "Identifier": return `PId(${pattern.name})`;
    case "ArrayPattern": return `PArr(${(pattern.elements || []).map(e => e ? patternSignature(e) : "_").join(",")})`;
    case "ObjectPattern": return `PObj(${(pattern.properties || []).map(p => p.type === "RestElement" ? `...${patternSignature(p.argument)}` : `${expressionSignature(p.key)}:${patternSignature(p.value)}`).join(",")})`;
    case "RestElement": return `PRest(${patternSignature(pattern.argument)})`;
    case "AssignmentPattern": return `PDef(${patternSignature(pattern.left)}=${expressionSignature(pattern.right)})`;
    default: return pattern.type;
  }
}

function expressionSignature(node) {
  if (!node) return "";
  switch (node.type) {
    case "Identifier": return `Id(${node.name})`;
    case "Literal": return node.regex ? `Regex(/${node.regex.pattern}/${node.regex.flags})` : `Lit(${JSON.stringify(node.value)})`;
    case "TemplateLiteral": return `Tpl(${node.quasis.map(q => q.value.raw).join("|")};${node.expressions.map(expressionSignature).join(",")})`;
    case "TaggedTemplateExpression": return `Tag(${expressionSignature(node.tag)},${expressionSignature(node.quasi)})`;
    case "MemberExpression": return `Mem(${expressionSignature(node.object)},${node.computed ? `[${expressionSignature(node.property)}]` : expressionSignature(node.property)})`;
    case "CallExpression": return `Call(${expressionSignature(node.callee)},${(node.arguments || []).map(expressionSignature).join(",")})`;
    case "NewExpression": return `New(${expressionSignature(node.callee)},${(node.arguments || []).map(expressionSignature).join(",")})`;
    case "UnaryExpression": return `Un(${node.operator},${expressionSignature(node.argument)})`;
    case "UpdateExpression": return `Upd(${node.prefix ? "pre" : "post"},${node.operator},${expressionSignature(node.argument)})`;
    case "BinaryExpression":
    case "LogicalExpression": return `Bin(${node.operator},${expressionSignature(node.left)},${expressionSignature(node.right)})`;
    case "ConditionalExpression": return `Cond(${expressionSignature(node.test)},${expressionSignature(node.consequent)},${expressionSignature(node.alternate)})`;
    case "ArrayExpression": return `Arr(${(node.elements || []).map(e => e ? expressionSignature(e) : "_").join(",")})`;
    case "ObjectExpression": return `Obj(${(node.properties || []).map(p => p.type === "SpreadElement" ? `...${expressionSignature(p.argument)}` : `${expressionSignature(p.key)}:${expressionSignature(p.value)}`).join(",")})`;
    case "SpreadElement": return `Spread(${expressionSignature(node.argument)})`;
    case "ArrowFunctionExpression": return `Fn(${(node.params || []).map(patternSignature).join(",")}=>${expressionSignature(node.body)})`;
    case "FunctionExpression": return `FnExpr(${(node.params || []).map(patternSignature).join(",")}=>${expressionSignature(node.body)})`;
    case "BlockStatement": return `Block(${(node.body || []).map(expressionSignature).join(";")})`;
    case "ReturnStatement": return `Ret(${expressionSignature(node.argument)})`;
    case "ExpressionStatement": return expressionSignature(node.expression);
    case "ChainExpression": return expressionSignature(node.expression);
    case "AwaitExpression": return `Await(${expressionSignature(node.argument)})`;
    default: return node.type;
  }
}

function isPureLiteralExpression(node) {
  if (!node) return false;
  if (node.type === "ChainExpression") return isPureLiteralExpression(node.expression);
  if (node.type === "Literal") return true;
  if (node.type === "Identifier" && node.name === "undefined") return true;
  if (node.type === "TemplateLiteral") return node.expressions.every(isPureLiteralExpression);
  if (node.type === "UnaryExpression" && ["+", "-", "!", "~", "void"].includes(node.operator)) {
    return isPureLiteralExpression(node.argument);
  }
  if (node.type === "BinaryExpression" || node.type === "LogicalExpression") {
    return isPureLiteralExpression(node.left) && isPureLiteralExpression(node.right);
  }
  if (node.type === "ArrayExpression") {
    return (node.elements || []).every(element => element && element.type !== "SpreadElement" && isPureLiteralExpression(element));
  }
  if (node.type === "ObjectExpression") {
    return (node.properties || []).every(prop =>
      prop.type === "Property" && !prop.computed && isPureLiteralExpression(prop.value));
  }
  return false;
}

function isExpectAnything(node) {
  return node?.type === "CallExpression" &&
    node.callee?.type === "MemberExpression" &&
    identName(node.callee.object) === "expect" &&
    memberProp(node.callee) === "anything";
}

function collectPatternIdentifiers(pattern, target) {
  if (!pattern) return;
  if (pattern.type === "Identifier") { target.add(pattern.name); return; }
  if (pattern.type === "ObjectPattern") {
    for (const prop of pattern.properties || []) {
      if (prop.type === "Property") collectPatternIdentifiers(prop.value, target);
      else if (prop.type === "RestElement") collectPatternIdentifiers(prop.argument, target);
    }
    return;
  }
  if (pattern.type === "ArrayPattern") {
    for (const el of pattern.elements || []) collectPatternIdentifiers(el, target);
    return;
  }
  if (pattern.type === "AssignmentPattern") collectPatternIdentifiers(pattern.left, target);
  else if (pattern.type === "RestElement") collectPatternIdentifiers(pattern.argument, target);
}

function isOriginalLineReliable(filename) {
  const normalized = filename.replaceAll("\\", "/");
  return !normalized.endsWith(".ts") && !normalized.endsWith(".tsx");
}

function findLineInOriginal(sourceLines, marker, fallbackLine) {
  if (marker) {
    const idx = sourceLines.findIndex(line => line.includes(marker));
    if (idx >= 0) return idx + 1;
  }
  return fallbackLine ?? 1;
}

function collectModuleContext(ast, normalizedFilename) {
  const testingExecFile = normalizedFilename.endsWith("/exec-file.test.cjs") || normalizedFilename === "exec-file.test.cjs";
  const prodIdents = new Set();
  const execHelpers = new Set(["execFile", "execute", "spawn", "spawnSync"]);
  const topDeclNames = new Set();
  const topBindings = [];

  for (const stmt of ast.body || []) {
    if (stmt.type === "ImportDeclaration") {
      const spec = stmt.source?.value || "";
      if (isRepoRelativeImport(spec) && (testingExecFile || !isExecFileSpecifier(spec))) {
        for (const s of stmt.specifiers || []) {
          if (s.local?.name) prodIdents.add(s.local.name);
        }
      }
    } else if (stmt.type === "VariableDeclaration") {
      for (const decl of stmt.declarations || []) {
        const init = decl.init;
        let isProdRequire = false;
        if (init?.type === "CallExpression" && identName(init.callee) === "require") {
          const spec = init.arguments?.[0]?.value || "";
          if (isRepoRelativeImport(spec)) {
            if (testingExecFile || !isExecFileSpecifier(spec)) {
              collectPatternIdentifiers(decl.id, prodIdents);
            }
            isProdRequire = true;
          }
        }
        if (!isProdRequire) {
          const boundNames = new Set();
          collectPatternIdentifiers(decl.id, boundNames);
          for (const name of boundNames) topDeclNames.add(name);
          if (boundNames.size > 0 && decl.init) {
            topBindings.push({ names: [...boundNames], expr: decl.init });
          }
        }
      }
    } else if (stmt.type === "FunctionDeclaration" && stmt.id?.name) {
      topDeclNames.add(stmt.id.name);
      topBindings.push({ names: [stmt.id.name], expr: stmt });
    }
  }

  // Walk each binding AST once, then resolve fixpoints over precomputed sets/flags.
  const bindingFacts = topBindings.map(binding => {
    const idents = new Set();
    const callIdents = new Set();
    let hasDirectProd = false;
    let hasDirectSubprocess = false;
    let hasDirectAssert = false;
    walkAst(binding.expr, inner => {
      const name = identName(inner);
      if (name) idents.add(name);
      if (inner.type === "ImportExpression") hasDirectProd = true;
      if (inner.type === "ThrowStatement") hasDirectAssert = true;
      if (inner.type === "CallExpression") {
        const calleeName = identName(inner.callee);
        if (calleeName) {
          callIdents.add(calleeName);
          if (ctxExecHelpersHas(calleeName)) hasDirectSubprocess = true;
          if (calleeName === "expect") hasDirectAssert = true;
          if (calleeName === "require") {
            const spec = inner.arguments?.[0]?.value || "";
            if (isRepoRelativeImport(spec) && (testingExecFile || !isExecFileSpecifier(spec))) hasDirectProd = true;
          }
        }
        if (inner.callee?.type === "MemberExpression" &&
            identName(inner.callee.object) === "Bun" && ["spawn", "spawnSync", "build"].includes(memberProp(inner.callee))) {
          hasDirectSubprocess = true;
        }
      }
    });
    return { names: binding.names, idents, callIdents, hasDirectProd, hasDirectSubprocess, hasDirectAssert };
  });
  function ctxExecHelpersHas(name) {
    return execHelpers.has(name);
  }

  const reachesRealProd = new Set(prodIdents);
  let changed = true;
  while (changed) {
    changed = false;
    for (const fact of bindingFacts) {
      if (!fact.names.some(name => !reachesRealProd.has(name))) continue;
      let reaches = fact.hasDirectProd;
      if (!reaches) {
        for (const id of fact.idents) {
          if (reachesRealProd.has(id)) { reaches = true; break; }
        }
      }
      if (reaches) {
        for (const name of fact.names) {
          if (!reachesRealProd.has(name)) { reachesRealProd.add(name); changed = true; }
        }
      }
    }
  }

  const runsSubprocess = new Set();
  changed = true;
  while (changed) {
    changed = false;
    for (const fact of bindingFacts) {
      if (!fact.names.some(name => !runsSubprocess.has(name))) continue;
      let runs = fact.hasDirectSubprocess;
      if (!runs) {
        for (const id of fact.callIdents) {
          if (runsSubprocess.has(id)) { runs = true; break; }
        }
      }
      if (runs) {
        for (const name of fact.names) {
          if (!runsSubprocess.has(name)) { runsSubprocess.add(name); changed = true; }
        }
      }
    }
  }

  const helperAsserts = new Set();
  changed = true;
  while (changed) {
    changed = false;
    for (const fact of bindingFacts) {
      if (!fact.names.some(name => !helperAsserts.has(name))) continue;
      let asserts = fact.hasDirectAssert;
      if (!asserts) {
        for (const id of fact.callIdents) {
          if (helperAsserts.has(id)) { asserts = true; break; }
        }
      }
      if (asserts) {
        for (const name of fact.names) {
          if (!helperAsserts.has(name)) { helperAsserts.add(name); changed = true; }
        }
      }
    }
  }

  return { prodIdents, reachesRealProd, topDeclNames, execHelpers, runsSubprocess, helperAsserts };
}

function findTautologicalTests(source, filename = "test.js") {
  const normalizedFilename = filename.replaceAll("\\", "/");
  const exactLines = isOriginalLineReliable(normalizedFilename);
  const sourceLines = exactLines ? null : source.split(/\r?\n/);
  const ast = parseSource(source, normalizedFilename);
  const ctx = collectModuleContext(ast, normalizedFilename);
  const violations = [];

  walkAst(ast, node => {
    if (!isTestCall(node)) return;
    const args = node.arguments || [];
    const callback = args.find(arg => arg && (arg.type === "ArrowFunctionExpression" || arg.type === "FunctionExpression"));
    if (!callback) return;

    const titleNode = args[0];
    const titleLiteral = titleNode?.type === "Literal" && typeof titleNode.value === "string" ? titleNode.value : null;
    const titlePreview = titleLiteral || titleNode?.quasis?.[0]?.value?.raw || "(dynamic test)";
    const testLine = exactLines
      ? (node.loc?.start?.line ?? 1)
      : findLineInOriginal(sourceLines, titleLiteral || titlePreview.slice(0, 40), node.loc?.start?.line);

    const resolveNodeLine = astNode => exactLines
      ? (astNode?.loc?.start?.line ?? testLine)
      : testLine;

    let expectCount = 0;
    let strongExpectCount = 0;
    let helperAssertCount = 0;
    let hasThrow = false;
    let hasExpectAssertions = false;
    let reachRealProd = false;
    let runsExternalWork = false;
    let auditsFiles = false;
    let trapExpectCount = 0;
    let openExpectCount = 0;

    // Track whether a node sits inside a callback passed to a prod/external fn OR inside CatchClause / un-elsed IfStatement
    const visitTestBody = (current, state) => {
      if (!current || typeof current !== "object") return;
      if (Array.isArray(current)) {
        for (const item of current) visitTestBody(item, state);
        return;
      }
      if (typeof current.type !== "string") return;

      // Check production/subprocess/repo-audit reachability
      const name = identName(current);
      if (name && ctx.reachesRealProd.has(name)) reachRealProd = true;
      if (current.type === "ImportExpression") runsExternalWork = true;
      if (current.type === "CallExpression") {
        const calleeName = identName(current.callee);
        if (calleeName === "require" && isRepoRelativeImport(current.arguments?.[0]?.value || "")) {
          reachRealProd = true;
        }
        if (calleeName === "readdir" || calleeName === "readdirSync") auditsFiles = true;
        if (calleeName && (ctx.execHelpers.has(calleeName) || ctx.runsSubprocess.has(calleeName))) {
          const hasMockOverride = (current.arguments || []).some(arg =>
            arg?.type === "ObjectExpression" &&
            (arg.properties || []).some(prop => prop.type === "Property" && identName(prop.key) === "execute"));
          if (!hasMockOverride) runsExternalWork = true;
        }
        if (current.callee?.type === "MemberExpression" && identName(current.callee.object) === "Bun" &&
            ["spawn", "spawnSync", "build"].includes(memberProp(current.callee))) {
          runsExternalWork = true;
        }
        if (calleeName && ctx.helperAsserts.has(calleeName)) helperAssertCount++;
        if (current.callee?.type === "MemberExpression" && identName(current.callee.object) === "expect" &&
            memberProp(current.callee) === "assertions") {
          hasExpectAssertions = true;
        }
      }
      if (current.type === "ThrowStatement") hasThrow = true;

      // Rule: vacuous-try-catch
      if (current.type === "TryStatement" && current.handler) {
        let catchHasExpect = false;
        let tryHasGuard = false;
        walkAst(current.handler, cn => {
          if (cn.type === "CallExpression" && identName(cn.callee) === "expect") catchHasExpect = true;
        });
        walkAst(current.block, tn => {
          if (tn.type === "ThrowStatement") tryHasGuard = true;
          if (tn.type === "CallExpression" && ["unreachable", "push"].includes(memberProp(tn.callee))) tryHasGuard = true;
          const tname = identName(tn);
          if (tname && ["fail", "threw", "failed", "caught"].includes(tname)) tryHasGuard = true;
        });
        if (catchHasExpect && !tryHasGuard && !hasExpectAssertions) {
          violations.push(
            `${normalizedFilename}:${resolveNodeLine(current)} [vacuous-try-catch]: try/catch assertion in "${titlePreview}" silently passes if try does not throw`,
          );
        }
      }

      // Inspect expect(...).matcher(...)
      if (current.type === "CallExpression" && current.callee?.type === "MemberExpression") {
        const matcher = memberProp(current.callee);
        let root = current.callee.object;
        let negated = false;
        while (root?.type === "MemberExpression") {
          if (memberProp(root) === "not") negated = true;
          root = root.object;
        }
        if (root?.type === "CallExpression" && identName(root.callee) === "expect") {
          expectCount++;
          if (state.inTrappedContext) trapExpectCount++;
          else openExpectCount++;

          const subject = root.arguments?.[0];
          const expected = current.arguments?.[0];
          const eline = resolveNodeLine(current);

          const isWeakInstance = matcher === "toBeInstanceOf" && !negated && WEAK_INSTANCE_CTORS.has(identName(expected));
          const isNegatedToThrow = negated && matcher === "toThrow";
          const isWeakMatcher = WEAK_MATCHERS.has(matcher) && !negated;
          if (!isWeakMatcher && !isNegatedToThrow && !isWeakInstance) {
            strongExpectCount++;
          }

          if (subject && expected && EQ_MATCHERS.has(matcher) && !negated) {
            if (expressionSignature(subject) === expressionSignature(expected)) {
              violations.push(
                `${normalizedFilename}:${eline} [identical-operands]: identical actual and expected expression in "${titlePreview}"`,
              );
            }
            if (isExpectAnything(expected)) {
              violations.push(
                `${normalizedFilename}:${eline} [expect-anything]: matcher uses bare expect.anything() in "${titlePreview}"`,
              );
            }
          }
          if (subject && isPureLiteralExpression(subject)) {
            violations.push(
              `${normalizedFilename}:${eline} [literal-subject]: expect() asserts a pure literal expression in "${titlePreview}"`,
            );
          }
        }
      }

      // Recurse with updated trapped-callback context
      if (current.type === "CallExpression") {
        const calleeName = identName(current.callee);
        const isProdCall = (calleeName && ctx.reachesRealProd.has(calleeName) && !ctx.topDeclNames.has(calleeName)) ||
          (current.callee?.type === "MemberExpression" && !["Promise", "Array"].includes(identName(current.callee.object)) &&
           !state.inHarnessArrayMap);
        const isLocalHarness = calleeName && ctx.topDeclNames.has(calleeName) && !ctx.prodIdents.has(calleeName);
        const isPromiseAll = current.callee?.type === "MemberExpression" &&
          identName(current.callee.object) === "Promise" && memberProp(current.callee) === "all";
        visitTestBody(current.callee, state);
        for (const arg of current.arguments || []) {
          const isFnArg = arg?.type === "ArrowFunctionExpression" || arg?.type === "FunctionExpression";
          const argInObjectWithFn = arg?.type === "ObjectExpression";
          if (!isLocalHarness && !isPromiseAll && (isFnArg || argInObjectWithFn) && isProdCall) {
            visitTestBody(arg, { ...state, inTrappedContext: true });
          } else if (isPromiseAll) {
            visitTestBody(arg, { ...state, inHarnessArrayMap: true });
          } else {
            visitTestBody(arg, state);
          }
        }
        return;
      }

      if (current.type === "CatchClause") {
        visitTestBody(current.param, state);
        visitTestBody(current.body, { ...state, inTrappedContext: true });
        return;
      }

      for (const key of Object.keys(current)) {
        if (key === "loc" || key === "start" || key === "end") continue;
        const child = current[key];
        if (child && typeof child === "object") visitTestBody(child, state);
      }
    };

    visitTestBody(callback.body, { inTrappedContext: false, inHarnessArrayMap: false });

    if (expectCount === 0 && helperAssertCount === 0 && !hasThrow) {
      violations.push(
        `${normalizedFilename}:${testLine} [assertion-free-test]: test "${titlePreview}" contains no assertions`,
      );
    } else if (expectCount > 0 && strongExpectCount === 0 && helperAssertCount === 0) {
      violations.push(
        `${normalizedFilename}:${testLine} [weak-only-test]: test "${titlePreview}" uses only weak matchers (.not.toThrow/.toBeDefined/.toBeTruthy/.toBeFalsy)`,
      );
    } else if (trapExpectCount > 0 && openExpectCount === 0 && helperAssertCount === 0 && !hasThrow && !hasExpectAssertions) {
      violations.push(
        `${normalizedFilename}:${testLine} [callback-only-assert]: test "${titlePreview}" places all assertions inside production/catch callbacks with no unconditional check`,
      );
    }

    if (!reachRealProd && !runsExternalWork && !auditsFiles) {
      violations.push(
        `${normalizedFilename}:${testLine} [no-production-code]: test "${titlePreview}" does not exercise any imported production code or subprocess`,
      );
    }
  });

  return violations;
}

async function auditTestSuite(rootDir = resolve(__dirname, "../..")) {
  const files = [];
  for (const dir of TEST_DIRECTORIES) {
    const absDir = join(rootDir, dir);
    for await (const entry of new Glob("**/*.test.{ts,tsx,js,cjs,mjs}").scan(absDir)) {
      files.push(`${dir}/${entry.replaceAll("\\", "/")}`);
    }
  }
  files.sort();
  const violations = [];
  for (const relPath of files) {
    const source = readFileSync(join(rootDir, relPath), "utf8");
    violations.push(...findTautologicalTests(source, relPath));
  }
  return violations;
}

module.exports = { findTautologicalTests, auditTestSuite };
