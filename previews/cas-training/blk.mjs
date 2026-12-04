// Small BLK writer/parser for this independent mission candidate.
// A parser success establishes text structure, not acceptance by the game engine.
export const field = (name, type, value) => ({ name, type, value });
export const block = (name, children = []) => ({ name, children });
export const text = (name, value) => field(name, 't', value);
export const int = (name, value) => field(name, 'i', value);
export const real = (name, value) => field(name, 'r', value);
export const bool = (name, value) => field(name, 'b', value);
export const vector = (name, values) => field(name, `p${values.length}`, values);
export const matrix = (position, yaw = 0, scale = [1, 1, 1]) => {
  const r = yaw * Math.PI / 180, c = Math.cos(r), s = Math.sin(r);
  return field('tm', 'm', [[c * scale[0], 0, s * scale[0]], [0, scale[1], 0], [-s * scale[2], 0, c * scale[2]], position]);
};
const number = value => {
  if (!Number.isFinite(value)) throw new Error('Nonfinite BLK number');
  return String(Math.round(value * 1000000) / 1000000);
};
export function write(nodes, depth = 0) {
  return nodes.map(node => {
    const pad = '  '.repeat(depth);
    if (node.children) return `${pad}${node.name}{\n${write(node.children, depth + 1)}${pad}}\n`;
    let value;
    if (node.type === 't') value = JSON.stringify(node.value);
    else if (node.type === 'b') value = node.value ? 'yes' : 'no';
    else if (node.type === 'm') value = `[${node.value.map(row => `[${row.map(number).join(', ')}]`).join(' ')}]`;
    else if (/^p[234]$/.test(node.type)) value = node.value.map(number).join(', ');
    else value = number(node.value);
    return `${pad}${node.name}:${node.type}=${value}\n`;
  }).join('');
}

// BLK braces delimit blocks even without surrounding line breaks. Expand only
// structural braces for the line reader; quoted values and comments stay intact.
function expandInlineBlocks(source) {
  const output = [];
  let quoted = false, escaped = false, comment = false, lineHasContent = false;
  for (let index = 0; index < source.length; index++) {
    const char = source[index], next = source[index + 1];
    if (comment) {
      output.push(char);
      if (char === '\n') { comment = false; lineHasContent = false; }
      continue;
    }
    if (quoted) {
      output.push(char);
      if (escaped) escaped = false;
      else if (char === '\\') escaped = true;
      else if (char === '"') quoted = false;
      continue;
    }
    if (char === '/' && next === '/') { output.push('//'); index++; comment = true; continue; }
    if (char === '"') quoted = true;
    if (char === '}' && lineHasContent) { output.push('\n'); lineHasContent = false; }
    output.push(char);
    if (char === '\n') lineHasContent = false;
    else if (!/\s/.test(char)) lineHasContent = true;
    if ((char === '{' || char === '}') && next !== undefined && next !== '\n' && next !== '\r') {
      output.push('\n'); lineHasContent = false;
    }
  }
  return output.join('');
}

export function parse(source) {
  const lines = expandInlineBlocks(source).split(/\r?\n/), root = [], stack = [root];
  for (let index = 0; index < lines.length; index++) {
    const line = lines[index].trim();
    if (!line || line.startsWith('//')) continue;
    if (line === '}') {
      if (stack.length === 1) throw new Error(`Unmatched close at ${index + 1}`);
      stack.pop(); continue;
    }
    const opening = /^([A-Za-z_][A-Za-z0-9_]*)\{$/.exec(line);
    if (opening) {
      const node = block(opening[1]); stack.at(-1).push(node); stack.push(node.children); continue;
    }
    const match = /^([A-Za-z_][A-Za-z0-9_]*):(t|b|i|r|p[234]|m)=(.*)$/.exec(line);
    if (!match) throw new Error(`Unsupported BLK line ${index + 1}: ${line}`);
    const [, name, type, value] = match;
    let decoded;
    if (type === 't') decoded = JSON.parse(value);
    else if (type === 'b') {
      if (!['yes', 'no'].includes(value)) throw new Error(`Bad bool at ${index + 1}`);
      decoded = value === 'yes';
    } else if (type === 'm') {
      if (!/^\[(?:\[[^[\]]+\]\s*){4}\]$/.test(value)) throw new Error(`Bad matrix at ${index + 1}`);
      decoded = [...value.matchAll(/\[([^[\]]+)\]/g)].map(x => x[1].split(',').map(Number));
      if (decoded.some(row => row.length !== 3 || row.some(x => !Number.isFinite(x)))) throw new Error('Bad matrix values');
    } else if (type.startsWith('p')) {
      decoded = value.split(',').map(Number);
      if (decoded.length !== Number(type[1]) || decoded.some(x => !Number.isFinite(x))) throw new Error('Bad vector');
    } else {
      decoded = Number(value);
      if (!Number.isFinite(decoded) || (type === 'i' && !Number.isInteger(decoded))) throw new Error('Bad number');
    }
    stack.at(-1).push(field(name, type, decoded));
  }
  if (stack.length !== 1) throw new Error('Unclosed blocks');
  return root;
}

export const child = (node, name) => node.children?.find(item => item.name === name);
export const values = (node, name) => node.children?.filter(item => item.name === name).map(item => item.value) ?? [];
export const value = (node, name) => values(node, name)[0];
