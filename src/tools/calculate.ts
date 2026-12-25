import {
  absDependencies,
  addDependencies,
  ceilDependencies,
  create,
  divideDependencies,
  floorDependencies,
  formatDependencies,
  isBigNumber,
  isConstantNode,
  isFunctionNode,
  isOperatorNode,
  isParenthesisNode,
  isSymbolNode,
  maxDependencies,
  minDependencies,
  modDependencies,
  multiplyDependencies,
  parseDependencies,
  powDependencies,
  roundDependencies,
  sqrtDependencies,
  subtractDependencies,
  unaryMinusDependencies,
  unaryPlusDependencies,
  type MathNode,
} from 'mathjs';
import { z } from 'zod';
import { defineTool, ToolError } from './types.js';

/**
 * The model's expression is never run as code: no eval, no Function, no shell. A maths
 * library parses it into a tree of nodes and computes the tree itself. This copy of mathjs
 * contains only arithmetic, and every node is checked against an allow-list before it is
 * computed, so names such as process, import or evaluate are refused. BigNumber computes in
 * decimal, so money sums are exact: 0.1 + 0.2 gives 0.3, not 0.30000000000000004.
 */
const math = create(
  // Spread into one map: the types mark each *Dependencies export as possibly undefined.
  {
    ...parseDependencies,
    ...addDependencies,
    ...subtractDependencies,
    ...multiplyDependencies,
    ...divideDependencies,
    ...powDependencies,
    ...modDependencies,
    ...unaryMinusDependencies,
    ...unaryPlusDependencies,
    ...absDependencies,
    ...ceilDependencies,
    ...floorDependencies,
    ...roundDependencies,
    ...sqrtDependencies,
    ...minDependencies,
    ...maxDependencies,
    ...formatDependencies,
  },
  { number: 'BigNumber', precision: 64 },
);

const FUNCTIONS = new Set(['abs', 'ceil', 'floor', 'round', 'sqrt', 'min', 'max']);
// "20%" is parsed as 20 / 100, so percentages need no operator of their own.
const OPERATORS = new Set([
  'add',
  'subtract',
  'multiply',
  'divide',
  'pow',
  'mod',
  'unaryMinus',
  'unaryPlus',
]);

const ALLOWED = `Only numbers, the operators + - * / ^ % and the functions ${[...FUNCTIONS].join(', ')} are allowed.`;

/** Throws a ToolError for the first node that is not plain arithmetic. */
function checkNode(node: MathNode, path: string, parent: MathNode | null): void {
  if (isParenthesisNode(node)) return;
  if (isConstantNode(node)) {
    if (isBigNumber(node.value) || typeof node.value === 'number') return;
    throw new ToolError(`Only numbers are allowed, not text or true/false. ${ALLOWED}`);
  }
  if (isOperatorNode(node)) {
    if (OPERATORS.has(node.fn)) return;
    throw new ToolError(`The operator "${node.op}" is not allowed. ${ALLOWED}`);
  }
  if (isFunctionNode(node)) {
    if (isSymbolNode(node.fn) && FUNCTIONS.has(node.fn.name)) return;
    throw new ToolError(ALLOWED);
  }
  // A name is only allowed as the name of an allowed function, as in round(...).
  if (isSymbolNode(node) && parent && isFunctionNode(parent) && path === 'fn') return;
  if (isSymbolNode(node)) throw new ToolError(`Unknown name "${node.name}". ${ALLOWED}`);
  throw new ToolError(ALLOWED);
}

/**
 * To a person "4,500" is one number; to mathjs the comma separates two arguments, so
 * max(4,500, 3,000) would quietly compute max(4, 500, 3, 0) = 500. A comma followed by
 * exactly three digits is therefore refused before parsing. Function arguments can still
 * be separated with a comma and a space, as in max(1, 200).
 */
const THOUSANDS_SEPARATOR = /\d,\d{3}(?!\d)/;

function parse(expression: string): MathNode {
  if (THOUSANDS_SEPARATOR.test(expression)) {
    throw new ToolError(
      'Remove thousands separators: write 4500, not 4,500. Separate function arguments with a comma and a space, as in max(1, 200).',
    );
  }
  try {
    return math.parse(expression);
  } catch (err) {
    throw new ToolError(`Could not read the expression: ${(err as Error).message}`);
  }
}

/** Computes an arithmetic expression; throws a ToolError with a readable reason otherwise. */
export function evaluateExpression(expression: string): string {
  const tree = parse(expression);
  // traverse() passes no parent for the root node, despite its type.
  tree.traverse((node, path, parent) => checkNode(node, path, (parent as MathNode | null) ?? null));

  let result: unknown;
  try {
    result = tree.evaluate();
  } catch (err) {
    throw new ToolError(`Could not calculate: ${(err as Error).message}`);
  }
  const finite = isBigNumber(result) ? result.isFinite() : Number.isFinite(result);
  if (!finite || (typeof result !== 'number' && !isBigNumber(result))) {
    throw new ToolError('The result is not a finite number. Check for a division by zero.');
  }
  return math.format(result, { notation: 'auto', precision: 15, lowerExp: -9, upperExp: 15 });
}

export const calculate = defineTool({
  name: 'calculate',
  description:
    'Evaluates an arithmetic expression exactly and returns the result. Use it for every sum, difference, product, division or percentage. Example: 4500 * 4 + 900 * 4. Write plain numbers without commas or currency signs.',
  inputSchema: z.object({
    expression: z
      .string()
      .trim()
      .min(1)
      .max(200)
      .describe('The arithmetic expression to evaluate.'),
  }),
  async handler({ expression }) {
    return { text: `${expression} = ${evaluateExpression(expression)}` };
  },
});
