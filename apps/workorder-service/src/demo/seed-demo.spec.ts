import { UpstreamError, UpstreamUnavailableError } from '@pbl6/service-kit';
import { readDemoReference } from './seed-demo';

describe('demo reference lookup', () => {
  const unavailable = new UpstreamUnavailableError('identity-service', new Error('timeout'));
  beforeEach(() => {
    jest.spyOn(console, 'warn').mockImplementation(() => undefined);
  });
  afterEach(() => jest.restoreAllMocks());

  it('recovers after a transient connection failure', async () => {
    const read = jest.fn().mockRejectedValueOnce(unavailable).mockResolvedValue('ready');
    await expect(readDemoReference(read)).resolves.toBe('ready');
    expect(read).toHaveBeenCalledTimes(2);
  });

  it('stops after three unavailable responses', async () => {
    const read = jest.fn().mockRejectedValue(unavailable);
    await expect(readDemoReference(read)).rejects.toBe(unavailable);
    expect(read).toHaveBeenCalledTimes(3);
  });

  it('does not retry a denied lookup', async () => {
    const denied = new UpstreamError('identity-service', 403, 'FORBIDDEN', {});
    const read = jest.fn().mockRejectedValue(denied);
    await expect(readDemoReference(read)).rejects.toBe(denied);
    expect(read).toHaveBeenCalledTimes(1);
  });
});
