export function contract(version: 'compatible' | 'renamed' | 'removed' | 'typed' | 'required' | 'additive' = 'compatible') {
  const properties: Record<string, unknown> = { id: { type: 'string' }, name: { type: 'string' } };
  if (version === 'renamed') { delete properties.name; properties.displayName = { type: 'string' }; }
  if (version === 'typed') properties.name = { type: 'integer' };
  if (version === 'additive') properties.description = { type: 'string' };
  return { openapi: '3.0.3', info: { title: 'NightContract reference directory (controlled test application)', version }, paths: version === 'removed' ? {} : {
    '/api/profile': { get: { parameters: version === 'required' ? [{ name: 'tenant', in: 'query', required: true, schema: { type: 'string' } }] : [], responses: {
      '200': { description: 'Profile', content: { 'application/json': { schema: { type: 'object', required: ['id', version === 'renamed' ? 'displayName' : 'name'], properties } } } }
    } } }
  } };
}
