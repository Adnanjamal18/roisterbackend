import { NextFunction, Request, Response } from 'express';
import { z } from 'zod';
import { ICampaignService } from '../services/campaign.service';

const updatePromptsSchema = z.object({
  companyFitPrompt: z.string().min(1, 'Company-fit prompt is required'),
  titleFitPrompt: z.string().min(1, 'Title-fit prompt is required'),
});

export class CampaignController {
  constructor(private readonly campaignService: ICampaignService) {}

  list = async (_req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const campaigns = await this.campaignService.listCampaigns();
      res.json({ campaigns });
    } catch (err) {
      next(err);
    }
  };

  getById = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const campaign = await this.campaignService.getCampaign(String(req.params.id));
      res.json({ campaign });
    } catch (err) {
      next(err);
    }
  };

  create = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const name = String(req.body?.name || '').trim();
      if (!name) {
        res.status(400).json({ error: 'Campaign name is required' });
        return;
      }

      const files = req.files as Record<string, Express.Multer.File[]> | undefined;
      const csvFile = files?.csv?.[0];
      const icpFile = files?.icp?.[0];

      if (!csvFile || !icpFile) {
        res.status(400).json({ error: 'Both Leads CSV and ICP PDF files are required' });
        return;
      }

      const campaign = await this.campaignService.createAndPreprocess({
        name,
        csvBuffer: csvFile.buffer,
        csvFileName: csvFile.originalname,
        icpBuffer: icpFile.buffer,
        icpFileName: icpFile.originalname,
      });

      res.status(201).json({ campaign });
    } catch (err) {
      next(err);
    }
  };

  updatePrompts = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const parsed = updatePromptsSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid prompts' });
        return;
      }

      const campaign = await this.campaignService.updatePrompts(
        String(req.params.id),
        parsed.data
      );
      res.json({ campaign });
    } catch (err) {
      next(err);
    }
  };

  start = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const campaign = await this.campaignService.startProcessing(String(req.params.id));
      res.json({ campaign });
    } catch (err) {
      next(err);
    }
  };

  rerun = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const campaign = await this.campaignService.rerunProcessing(String(req.params.id));
      res.json({ campaign });
    } catch (err) {
      next(err);
    }
  };

  pause = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const campaign = await this.campaignService.pauseProcessing(String(req.params.id));
      res.json({ campaign });
    } catch (err) {
      next(err);
    }
  };

  getLeads = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const page = Math.max(1, Number(req.query.page || 1));
      const limit = Math.min(100, Math.max(1, Number(req.query.limit || 50)));
      const companyFit = req.query.companyFit ? String(req.query.companyFit) : undefined;
      const titleFit = req.query.titleFit ? String(req.query.titleFit) : undefined;
      const status = req.query.status ? String(req.query.status) : undefined;
      const search = req.query.search ? String(req.query.search) : undefined;

      const result = await this.campaignService.getLeads(String(req.params.id), {
        page,
        limit,
        companyFit,
        titleFit,
        status,
        search,
      });

      res.json(result);
    } catch (err) {
      next(err);
    }
  };

  exportCsv = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { filename, csv } = await this.campaignService.exportQualifiedCsv(
        String(req.params.id)
      );
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      res.send(csv);
    } catch (err) {
      next(err);
    }
  };

  remove = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      await this.campaignService.deleteCampaign(String(req.params.id));
      res.status(204).send();
    } catch (err) {
      next(err);
    }
  };
}

