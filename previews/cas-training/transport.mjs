import { write, child, value } from './blk.mjs';

export function withoutTriggerComments(nodes) {
  const copy = structuredClone(nodes);
  for (const trigger of child({ children: copy }, 'triggers').children.filter(node => node.children))
    trigger.children = trigger.children.filter(node => !(node.name === 'comments' && node.type === 't'));
  return copy;
}

const variableFields = new Set(['var', 'var_value', 'input_var']);
const triggerActions = new Set(['triggerActivate', 'triggerEnable', 'triggerDisable']);
function remap(nodes, variables, triggers) {
  const copy = structuredClone(nodes), root = { children: copy };
  for (const node of child(root, 'variables').children) node.name = variables.get(node.name) ?? node.name;
  for (const node of child(root, 'triggers').children.filter(item => item.children)) node.name = triggers.get(node.name) ?? node.name;
  const walk = (items, parent) => {
    for (const node of items) {
      if (node.children) walk(node.children, node.name);
      else if (node.type === 't') {
        if (node.value.startsWith('@') && variables.has(node.value.slice(1))) node.value = `@${variables.get(node.value.slice(1))}`;
        else if (variableFields.has(node.name)) node.value = variables.get(node.value) ?? node.value;
        else if (node.name === 'target' && triggerActions.has(parent)) node.value = triggers.get(node.value) ?? node.value;
      }
    }
  };
  walk(copy, '');
  return copy;
}

// Shorten only declared global variables and trigger IDs. Unit, squad, player,
// spawn and area names stay intact for native registration and map markers.
// The returned mapping permits a full inverse AST comparison before release.
export function encodeMissionTransport(nodes) {
  const stripped = withoutTriggerComments(nodes), root = { children: stripped };
  const variableNames = child(root, 'variables').children.map(node => node.name);
  const triggerNames = child(root, 'triggers').children.filter(node => node.children).map(node => node.name);
  const reserved = new Set([...variableNames, ...triggerNames,
    ...child(root, 'areas').children.map(node => node.name),
    ...child(root, 'units').children.map(node => value(node, 'name'))]);
  const first = 'abcdefghijklmnopqrstuvwxyz', rest = 'abcdefghijklmnopqrstuvwxyz0123456789';
  let index = 0;
  const nextName = () => {
    let number = index++, name = first[number % first.length];
    number = Math.floor(number / first.length);
    while (number > 0) { number--; name += rest[number % rest.length]; number = Math.floor(number / rest.length); }
    return name;
  };
  const names = ids => {
    return new Map(ids.map(name => {
      let alias;
      do { alias = nextName(); } while (reserved.has(alias));
      reserved.add(alias);
      return [name, alias];
    }));
  };
  const variables = names(variableNames), triggers = names(triggerNames.filter(name => name !== 'initialize'));
  const encoded = remap(stripped, variables, triggers);
  return { content: write(encoded).split('\n').map(line => line.trimStart()).join('\n').replace(/\{\n/g, '{').replace(/\n\}/g, '}'), nodes: encoded,
    aliases: { variables: [...variables], triggers: [...triggers] } };
}

export function restoreTransportNames(nodes, aliases) {
  return remap(nodes, new Map(aliases.variables.map(([original, alias]) => [alias, original])),
    new Map(aliases.triggers.map(([original, alias]) => [alias, original])));
}
