import { createHash } from 'node:crypto';
import type { Principal } from '@pbl6/auth';
import type { AttachmentStorage } from './attachment-storage';
import type { AttachmentsRepository } from './attachments.repository';
import { AttachmentsService } from './attachments.service';

const actor = {} as Principal;
const png = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const file = {
  mimeType: 'image/png', storageKey: 'test-key', sizeBytes: png.length,
  checksumSha256: createHash('sha256').update(png).digest('hex'),
};
function fixture() {
  const read = jest.fn().mockResolvedValue(file);
  const fetch = jest.fn().mockResolvedValue(png);
  const service = new AttachmentsService(
    { read } as unknown as AttachmentsRepository,
    { read: fetch } as unknown as AttachmentStorage,
  );
  return { service, read, fetch };
}

it('reads the authorized object and checks the image before returning bytes', async () => {
  const { service, read, fetch } = fixture();
  await expect(service.preview(actor, 'AB')).resolves.toEqual({ bytes: png, mimeType: 'image/png' });
  expect(read).toHaveBeenCalledWith(actor, 'ab');
  expect(fetch).toHaveBeenCalledWith(file.storageKey);
});

it('never fetches denied, deleted or non-image attachments', async () => {
  const { service, read, fetch } = fixture();
  read.mockRejectedValueOnce(new Error('forbidden')).mockResolvedValueOnce({ ...file, mimeType: 'application/pdf' });
  await expect(service.preview(actor, 'a')).rejects.toThrow('forbidden');
  await expect(service.preview(actor, 'b')).rejects.toMatchObject({ status: 415 });
  expect(fetch).not.toHaveBeenCalled();
});

it('rejects changed bytes even when metadata still claims PNG', async () => {
  const { service, read } = fixture();
  read.mockResolvedValueOnce({ ...file, checksumSha256: '0'.repeat(64) });
  await expect(service.preview(actor, 'c')).rejects.toMatchObject({ status: 422 });
});
