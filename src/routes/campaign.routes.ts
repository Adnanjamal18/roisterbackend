import { Router } from 'express';
import multer from 'multer';
import { CampaignController } from '../controllers/campaign.controller';

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 50 * 1024 * 1024, // 50 MB for large CSVs
  },
});

export function createCampaignRoutes(controller: CampaignController): Router {
  const router = Router();

  router.get('/', controller.list);
  router.post(
    '/',
    upload.fields([
      { name: 'csv', maxCount: 1 },
      { name: 'icp', maxCount: 1 },
    ]),
    controller.create
  );
  router.get('/:id', controller.getById);
  router.put('/:id/prompts', controller.updatePrompts);
  router.post('/:id/start', controller.start);
  router.post('/:id/rerun', controller.rerun);
  router.post('/:id/pause', controller.pause);
  router.get('/:id/leads', controller.getLeads);
  router.get('/:id/export', controller.exportCsv);
  router.delete('/:id', controller.remove);

  return router;
}

