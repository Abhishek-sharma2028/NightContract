import { createHash } from 'node:crypto';

export type JsonObject = { [key: string]: unknown };
export type Finding = { id: string; kind: string; location: string; detail: string; severity: 'breaking' | 'review' };
export const object = (v: unknown): JsonObject => v !== null && typeof v === 'object' && !Array.isArray(v) ? v as JsonObject : {};
const strings = (v: unknown): string[] => Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
const methods = ['get', 'put', 'post', 'delete', 'options', 'head', 'patch', 'trace'];
export function digest(value: unknown): string { return createHash('sha256').update(JSON.stringify(value)).digest('hex'); }

/** Conservative directional comparison: requests may widen, responses must preserve promises. */
export function compareContracts(before: unknown, after: unknown): Finding[] {
  const a = object(before), b = object(after), findings: Finding[] = [];
  const add = (kind: string, location: string, detail: string, severity: Finding['severity'] = 'breaking') => {
    findings.push({ id: digest([kind, location, detail]), kind, location, detail, severity });
  };
  if (!String(a.openapi).startsWith('3.') || !String(b.openapi).startsWith('3.') || !a.paths || !b.paths) {
    throw new Error('Expected OpenAPI 3.x JSON documents with paths');
  }
  function schema(oldValue: unknown, newValue: unknown, at: string, direction: 'request' | 'response', depth = 0): void {
    const old = object(oldValue), next = object(newValue);
    if (depth > 40) { add('unsupported-schema', at, 'Schema depth exceeds limit', 'review'); return; }
    if (['$ref', 'oneOf', 'anyOf', 'allOf', 'not', 'if', 'additionalProperties', 'patternProperties', 'discriminator'].some(k => k in old || k in next)) {
      add('unsupported-schema', at, 'References/composition or dictionary constraints need manual resolution', 'review');
    }
    if (JSON.stringify(old.type) !== JSON.stringify(next.type)) add('type-changed', at, `${JSON.stringify(old.type)} → ${JSON.stringify(next.type)}`);
    if (old.nullable !== next.nullable && (direction === 'request' ? old.nullable === true : next.nullable === true)) add('nullability-changed', at, direction);
    const oldEnum = Array.isArray(old.enum) ? old.enum : null, nextEnum = Array.isArray(next.enum) ? next.enum : null;
    if (direction === 'request' && nextEnum && (!oldEnum || oldEnum.some(x => !nextEnum.includes(x)))) add('enum-restricted', at, 'Request accepts fewer enum values');
    if (direction === 'response' && oldEnum && (!nextEnum || nextEnum.some(x => !oldEnum.includes(x)))) add('enum-expanded', at, 'Response can return previously disallowed values');
    for (const key of ['minimum', 'minLength', 'minItems', 'maximum', 'maxLength', 'maxItems']) {
      const prev = old[key], current = next[key];
      const isMin = key.startsWith('min');
      const narrows = typeof current === 'number' && (typeof prev !== 'number' || (isMin ? current > prev : current < prev));
      const widens = typeof prev === 'number' && (typeof current !== 'number' || (isMin ? current < prev : current > prev));
      if (direction === 'request' ? narrows : widens) add('constraint-changed', `${at}/${key}`, `${prev} → ${current}`);
    }
    for (const key of ['pattern', 'format', 'exclusiveMinimum', 'exclusiveMaximum', 'uniqueItems', 'const']) {
      if (JSON.stringify(old[key]) !== JSON.stringify(next[key])) add('constraint-review', `${at}/${key}`, 'Constraint semantics changed', 'review');
    }
    const oldReq = strings(old.required), newReq = strings(next.required);
    for (const key of direction === 'request' ? newReq.filter(x => !oldReq.includes(x)) : oldReq.filter(x => !newReq.includes(x))) {
      add('required-changed', `${at}/${key}`, direction === 'request' ? 'New required request field' : 'Response field no longer guaranteed');
    }
    const oldProps = object(old.properties), newProps = object(next.properties);
    for (const [key, value] of Object.entries(oldProps)) {
      if (!(key in newProps)) add('property-removed', `${at}/${key}`, `${direction} property removed`);
      else schema(value, newProps[key], `${at}/${key}`, direction, depth + 1);
    }
    if (old.items || next.items) schema(old.items, next.items, `${at}/items`, direction, depth + 1);
  }
  function content(oldValue: unknown, newValue: unknown, at: string, direction: 'request' | 'response'): void {
    for (const [media, value] of Object.entries(object(oldValue))) {
      if (!(media in object(newValue))) add('media-removed', `${at}/${media}`, `${direction} media type removed`);
      else schema(object(value).schema, object(object(newValue)[media]).schema, `${at}/${media}`, direction);
    }
  }
  const paths = object(a.paths), nextPaths = object(b.paths);
  for (const [path, pathValue] of Object.entries(paths)) {
    for (const method of methods) {
      const operation = object(pathValue)[method];
      if (!operation) continue;
      const at = `${method.toUpperCase()} ${path}`, nextOperation = object(nextPaths[path])[method];
      if (!nextOperation) { add('endpoint-removed', at, 'Operation removed'); continue; }
      const old = object(operation), next = object(nextOperation);
      const parameterList = (v: unknown): unknown[] => Array.isArray(v) ? v : [];
      const params = (item: unknown, op: JsonObject) => [...parameterList(object(item).parameters), ...parameterList(op.parameters)];
      const oldParams = params(pathValue, old), newParams = params(nextPaths[path], next);
      for (const raw of [...oldParams, ...newParams]) if (object(raw).$ref) add('unsupported-parameter', at, 'Referenced parameter needs resolution', 'review');
      for (const raw of newParams) {
        const p = object(raw), prev = oldParams.map(object).find(x => x.name === p.name && x.in === p.in);
        if (p.required === true && (!prev || prev.required !== true)) add('parameter-required', `${at}/${p.in}/${p.name}`, 'New required parameter');
        if (prev) schema(prev.schema, p.schema, `${at}/${p.in}/${p.name}`, 'request');
      }
      const oldBody = object(old.requestBody), newBody = object(next.requestBody);
      if (newBody.required === true && oldBody.required !== true) add('body-required', at, 'Request body newly required');
      content(oldBody.content, newBody.content, `${at}/request`, 'request');
      for (const [status, response] of Object.entries(object(old.responses))) {
        const nextResponse = object(next.responses)[status];
        if (!nextResponse) add('status-removed', `${at}/${status}`, 'Declared response removed');
        else content(object(response).content, object(nextResponse).content, `${at}/${status}`, 'response');
      }
      for (const status of Object.keys(object(next.responses))) {
        if (!(status in object(old.responses))) add('status-added', `${at}/${status}`, 'New response status needs consumer review', 'review');
      }
      if (JSON.stringify(old.security ?? a.security) !== JSON.stringify(next.security ?? b.security)) add('security-changed', at, 'Authentication requirements changed', 'review');
    }
  }
  return [...new Map(findings.map(f => [f.id, f])).values()];
}
