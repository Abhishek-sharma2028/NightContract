export async function profileLabel(baseUrl: string): Promise<string> {
  const response = await fetch(`${baseUrl}/api/profile`, { signal: AbortSignal.timeout(5000) });
  if (!response.ok) throw new Error(`Profile API returned ${response.status}`);
  const data: unknown = await response.json();
  if (!data || typeof data !== 'object' || !('name' in data) || typeof data.name !== 'string') throw new Error('Consumer requires response.name:string');
  return `Welcome, ${data.name.toUpperCase()}`;
}
