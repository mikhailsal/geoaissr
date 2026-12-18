import path from 'node:path';
import sharp from 'sharp';
import type { RoundTarget } from '../../server/engine/types.ts';
import { createThumbStore, type ThumbStore } from '../../server/http/thumbs.ts';
import {
  createBotImageService,
  type BotImageService,
} from '../../server/images/bot-image-service.ts';
import { normalizeHeadingDeg } from '../../server/images/label.ts';
import { createQuotaManager } from '../../server/storage/quota.ts';
import { chooseNmpzFrameSize } from '../../shared/nmpz.ts';
import type { EvalArgs } from './args.ts';
import { shortHash } from './fingerprint.ts';
import { createDatasetImageService } from './image-service.ts';
import type { EvalSampleItem } from './manifest.ts';

type Settings = Pick<EvalArgs, 'imageSize' | 'nmpz'>;

async function datasetStill(
  sample: EvalSampleItem,
  repeat: number,
  size: { width: number; height: number },
  store: ThumbStore,
): Promise<NonNullable<RoundTarget['nmpzFrame']>> {
  // Spread starting directions across spots, then cycle them. The run label and scheduling do not affect the image.
  const offset = Number.parseInt(shortHash(sample.id).slice(0, 2), 16);
  const index = (offset + repeat - 1) % 4;
  const file = sample.imagePaths?.[index];
  if (!file || sample.headingDeg == null)
    throw new Error(`Missing frame or heading for ${sample.id}`);
  const jpeg = await sharp(file)
    .resize({ ...size, fit: 'cover' })
    .jpeg()
    .toBuffer();
  const heading = normalizeHeadingDeg(Math.round(sample.headingDeg + index * 90));
  return { ...size, heading, jpeg, url: `/thumb/${store.put(jpeg)}` };
}

export function createEvalRoundImages(
  root: string,
  settings: Settings,
  sample: EvalSampleItem,
  repeat: number,
): { service: BotImageService; prepare: (target: RoundTarget) => Promise<RoundTarget> } {
  const thumbStore = createThumbStore();
  if (!settings.nmpz && sample.imagePaths) {
    const service = createDatasetImageService(
      sample.imagePaths,
      sample.headingDeg ?? null,
      thumbStore,
    );
    return {
      service,
      prepare: async (target) => {
        await service.prepareStartViews(target);
        return target;
      },
    };
  }
  // NMPZ uses the production observe payload without any network or Google imagery. The real
  // harness (when selected) receives a prepared JPEG just as it would in a room.
  const service = createBotImageService({
    serverKey: '',
    fakeMode: true,
    quotaManager: createQuotaManager(path.join(root, 'quota.json')),
    thumbStore,
  });
  return {
    service,
    async prepare(target) {
      if (!settings.nmpz) {
        await service.prepareStartViews(target);
        return target;
      }
      const size = chooseNmpzFrameSize([{ width: settings.imageSize, height: settings.imageSize }]);
      const nmpzFrame = sample.imagePaths
        ? await datasetStill(sample, repeat, size, thumbStore)
        : await service.prepareNmpzFrame(target, size, () => true);
      if (!nmpzFrame) throw new Error('No NMPZ frame was prepared');
      return { ...target, nmpzFrame };
    },
  };
}
