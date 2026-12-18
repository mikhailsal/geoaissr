import { z } from 'zod';
import { profilesFileSchema, storedProfileSchema } from '../../shared/storage-schemas.ts';

export const canonicalLogin = z
  .string()
  .min(1)
  .max(40)
  .regex(/^[\p{L}\p{N}._-]+$/u);
const credential = z.object({
  profileId: storedProfileSchema.shape.profileId,
  login: canonicalLogin,
  // Validate cost parameters before allowing a restored hash into the verifier.
  hash: z
    .string()
    .max(160)
    .regex(/^\$argon2id\$v=19\$m=19456,t=2,p=[1-4]\$[A-Za-z0-9+/]+\$[A-Za-z0-9+/]+$/),
  canHost: z.boolean(),
  isOwner: z.boolean(),
});
const grant = z.object({
  digest: z.string().regex(/^[a-f0-9]{64}$/),
  profileId: storedProfileSchema.shape.profileId,
  expires: z.number().int().positive(),
});
const registrySchema = z.object({
  accounts: z.array(credential),
  invites: z.array(grant),
  resets: z.array(grant),
});
export type Credential = z.infer<typeof credential>;
export type Registry = z.infer<typeof registrySchema>;
export const emptyRegistry = (): Registry => ({ accounts: [], invites: [], resets: [] });

export const privateProfilesSchema = z
  .object({
    version: z.literal(2),
    profiles: z.array(storedProfileSchema),
    registry: registrySchema,
  })
  .refine(({ profiles, registry }) => {
    if (!profilesFileSchema.safeParse({ version: 1, profiles }).success) return false;
    const ids = new Set(profiles.map((p) => p.profileId));
    const claimed = new Set(registry.accounts.map((a) => a.profileId));
    return (
      claimed.size === registry.accounts.length &&
      registry.accounts.length > 0 &&
      new Set(registry.accounts.map((a) => a.login)).size === claimed.size &&
      registry.accounts.filter((a) => a.isOwner).length <= 1 &&
      registry.accounts.every(
        (a) =>
          ids.has(a.profileId) && a.login === a.login.toLowerCase() && (!a.isOwner || a.canHost),
      ) &&
      [...registry.invites, ...registry.resets].every((g) => claimed.has(g.profileId))
    );
  });
export const readableProfilesSchema = z.union([
  z.object({ registry: z.never().optional() }).passthrough().pipe(profilesFileSchema),
  privateProfilesSchema,
]);
