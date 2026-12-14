export type BlkNode = { name: string; type?: string; value?: unknown; children?: BlkNode[] };
export function write(nodes: BlkNode[], depth?: number): string;
export function parse(source: string): BlkNode[];
export function child(node: { children?: BlkNode[] }, name: string): BlkNode | undefined;
export function value(node: BlkNode | undefined, name: string): unknown;
