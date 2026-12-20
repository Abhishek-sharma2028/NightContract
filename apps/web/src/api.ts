/** Certificate identities are validated and sent only in the lookup body. */
declare const certificateIdBrand: unique symbol;
export type CertificateId = string & { readonly [certificateIdBrand]: true };
export function certificateId(value: unknown): CertificateId {
  if (typeof value !== 'string' || value.length !== 64 || !/^[a-f0-9]{64}$/.test(value)) throw new Error('Invalid certificate ID');
  return value as CertificateId;
}
function options(token: string): RequestInit {
  return { method: 'GET', headers: { Authorization: `Bearer ${token}` }, cache: 'no-store', redirect: 'error', credentials: 'same-origin' };
}
async function checked(response: Response): Promise<Response> {
  if (!response.ok) throw new Error(`Request failed (${response.status})`);
  return response;
}
export async function readState(token: string): Promise<Response> {
  return checked(await fetch('/api/state', options(token)));
}
export async function readSettings(token: string): Promise<Response> {
  return checked(await fetch('/api/settings', options(token)));
}
export async function readMarkdownReport(token: string): Promise<Response> {
  return checked(await fetch('/api/report.md', options(token)));
}
export async function readJsonReport(token: string): Promise<Response> {
  return checked(await fetch('/api/report.json', options(token)));
}
export async function readCertificate(token: string, id: CertificateId): Promise<Response> {
  // Revalidate JavaScript callers and persisted state before any network access.
  const validated = certificateId(id);
  return checked(await fetch('/api/certificates/lookup', {
    ...options(token), method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ id: validated })
  }));
}
