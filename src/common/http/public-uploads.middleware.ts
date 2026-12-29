import express, { type Request, type Response } from 'express';
import { join } from 'path';
import { MEDIA_FOLDERS } from '../../modules/cms/entities/media-upload.security';

const PRIVATE_UPLOAD_MESSAGES: Record<string, string> = {
  support: 'Authentication required for support attachments',
  kyc: 'Authentication required for KYC documents',
  investigations: 'Authentication required for investigation reports',
};

/**
 * Serves only the public CMS media folders. Each folder is its own static root, so private
 * folders under the same uploads directory (support, kyc, investigations) are never reachable.
 */
export function createPublicUploadsRouter(uploadRoot: string): express.Router {
  const router = express.Router();

  for (const [folder, message] of Object.entries(PRIVATE_UPLOAD_MESSAGES)) {
    router.use(`/${folder}`, (_req: Request, res: Response) => {
      res.status(401).json({ success: false, error: { message } });
    });
  }

  for (const folder of MEDIA_FOLDERS) {
    router.use(`/${folder}`, express.static(join(uploadRoot, folder), { index: false }));
  }

  router.use((_req: Request, res: Response) => {
    res.status(404).json({ success: false, error: { message: 'Not found' } });
  });

  return router;
}
