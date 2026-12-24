/**
 * Ids of Identity's demo accounts. Identity generates them, and Organization
 * may not read identity_db, so they are read from Identity's login response
 * (`user.id`) with the demo password — through the API only.
 */
export async function lookUpDemoUsers(
  identityUrl: string | undefined,
  password: string | undefined,
  tenantCode: string,
  emails: string[],
  platformEmail: string,
  managers: { email: string; owner: string; siteId: string }[] = [],
): Promise<Map<string, string>> {
  const ids = new Map<string, string>();
  if (!identityUrl || !password) {
    console.warn('IDENTITY_SERVICE_URL or SEED_DEMO_PASSWORD is not set: demo accounts are not linked.');
    return ids;
  }
  // A manager cannot sign in before Organization publishes the first assignment.
  // Resolve those accounts through the owning Customer Admin's scoped directory.
  const owners = new Map<string, string>();
  for (const email of emails) {
    if (managers.some(manager => manager.email === email)) continue;
    try {
      const response = await fetch(new URL('/auth/login', identityUrl), {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ ...(email === platformEmail ? {} : { tenantCode }), email, password }),
        signal: AbortSignal.timeout(5000),
      });
      if (!response.ok) {
        console.warn(`Login of ${email} failed (${response.status}); run identity-service db:seed:dev first.`);
        continue;
      }
      const body = (await response.json()) as { user: { id: string }; accessToken: string };
      if (managers.some(manager => manager.owner === email)) owners.set(email, body.accessToken);
      ids.set(email, body.user.id);
    } catch {
      console.warn(`Identity Service is not reachable at ${identityUrl}: demo accounts are not linked.`);
      if (managers.length) throw new Error('Cannot resolve demo site managers. Check Identity Service.');
      return ids;
    }
  }
  for (const owner of new Set(managers.map(manager => manager.owner))) {
    const token = owners.get(owner);
    if (!token) throw new Error('Cannot load manager directory for ' + owner);
    const response = await fetch(new URL('/site-managers', identityUrl), {
      headers: { authorization: 'Bearer ' + token },
      signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) throw new Error('Demo manager lookup failed: ' + response.status);
    const users = await response.json() as Array<{
      id: string; email: string; provisionSiteId: string; status: string;
    }>;
    for (const fixture of managers.filter(manager => manager.owner === owner)) {
      const user = users.find(u => u.email === fixture.email && u.provisionSiteId === fixture.siteId);
      if (!user?.id) throw new Error('Missing demo manager for site: ' + fixture.email);
      if (user.status === 'ACTIVE') ids.set(fixture.email, user.id);
      else console.warn('Skipping non-active demo manager: ' + fixture.email);
    }
  }
  return ids;
}
