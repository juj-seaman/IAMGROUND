import { GencowAuthorizationError, v } from '@gencow/core';
import { procedure } from './runtime';

const adminEmails = new Set(['jujuj09@seaman.or.kr', 'hyeon@seaman.or.kr']);
const maxFileSize = 50 * 1024 * 1024;

export function isAdmin(email: string) {
  const normalized = email.trim().toLowerCase();
  const configured = process.env.FAQ_ADMIN_EMAILS;
  if (configured === undefined) return adminEmails.has(normalized);
  return configured.split(',').some(value => value.trim().toLowerCase() === normalized && normalized !== '');
}

export function assertAdmin(email: string) {
  if (!isAdmin(email)) throw new GencowAuthorizationError();
}

export const listFiles = procedure.query
  .name('adminFiles.list')
  .output(v.object({
    items: v.array(v.object({
      id: v.string(),
      name: v.string(),
      size: v.number(),
      type: v.string(),
      downloadUrl: v.string(),
    })),
  }))
  .handler(async ({ context: ctx }) => {
    const session = ctx.auth.requireAuth();
    assertAdmin(session.email);
    const page = await ctx.storage.listMeta({ limit: 100, order: 'desc' });
    const items = await Promise.all(page.items.map(async (file) => {
      const grant = await ctx.storage.createReadGrant(file.id, { ttlSeconds: 300, disposition: 'attachment' });
      return { id: file.id, name: file.name, size: file.size, type: file.type, downloadUrl: grant.url };
    }));
    return { items };
  });

export const uploadFile = procedure.mutation
  .name('adminFiles.upload')
  .input(v.object({ file: v.file() }))
  .output(v.object({ id: v.string(), name: v.string(), size: v.number(), type: v.string() }))
  .handler(async ({ context: ctx, input }) => {
    const session = ctx.auth.requireAuth();
    assertAdmin(session.email);
    const file = input.file;
    if (file.size === 0) throw new Error('빈 파일은 업로드할 수 없습니다.');
    if (file.size > maxFileSize) throw new Error('파일은 50MB 이하로 업로드해 주세요.');
    const id = await ctx.storage.store(file);
    ctx.realtime.invalidate('adminFiles.list');
    return {
      id,
      name: file instanceof File ? file.name : 'upload.bin',
      size: file.size,
      type: file.type || 'application/octet-stream',
    };
  });
