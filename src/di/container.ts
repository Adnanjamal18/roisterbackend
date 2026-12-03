import { Router } from 'express';
import { CampaignController } from '../controllers/campaign.controller';
import { prisma } from '../db/prisma';
import { CampaignRepository } from '../repositories/campaign.repository';
import { LeadRepository } from '../repositories/lead.repository';
import { createCampaignRoutes } from '../routes/campaign.routes';
import { CampaignService } from '../services/campaign.service';
import { LlmService } from '../services/llm.service';
import { ParsingService } from '../services/parsing.service';
import { QualificationService } from '../services/qualification.service';

export interface AppContainer {
  campaignRoutes: Router;
  campaignService: CampaignService;
  parsingService: ParsingService;
}

export function createContainer(): AppContainer {
  // 1. Repositories
  const campaignRepo = new CampaignRepository(prisma);
  const leadRepo = new LeadRepository(prisma);

  // 2. Services
  const parsingService = new ParsingService();
  const llmService = new LlmService();
  const qualificationService = new QualificationService(campaignRepo, leadRepo, llmService);
  const campaignService = new CampaignService(
    campaignRepo,
    leadRepo,
    parsingService,
    llmService,
    qualificationService
  );

  // 3. Controllers & Routes
  const campaignController = new CampaignController(campaignService);
  const campaignRoutes = createCampaignRoutes(campaignController);

  return {
    campaignRoutes,
    campaignService,
    parsingService,
  };
}

