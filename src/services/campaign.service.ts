import { Campaign, Lead } from '@prisma/client';
import { ICampaignRepository } from '../repositories/campaign.repository';
import { ILeadRepository } from '../repositories/lead.repository';
import { LeadQueryParams } from '../types/qualification';
import { ILlmService } from './llm.service';
import { IParsingService } from './parsing.service';
import { IQualificationService } from './qualification.service';

export interface CreateCampaignPayload {
  name: string;
  csvBuffer: Buffer;
  csvFileName: string;
  icpBuffer: Buffer;
  icpFileName: string;
}

export interface ICampaignService {
  listCampaigns(): Promise<Campaign[]>;
  getCampaign(id: string): Promise<Campaign>;
  createAndPreprocess(payload: CreateCampaignPayload): Promise<Campaign>;
  updatePrompts(
    id: string,
    prompts: { companyFitPrompt: string; titleFitPrompt: string }
  ): Promise<Campaign>;
  startProcessing(id: string): Promise<Campaign>;
  rerunProcessing(id: string): Promise<Campaign>;
  pauseProcessing(id: string): Promise<Campaign>;
  getLeads(
    campaignId: string,
    params: LeadQueryParams
  ): Promise<{ leads: Lead[]; total: number; page: number; limit: number }>;
  exportQualifiedCsv(campaignId: string): Promise<{ filename: string; csv: string }>;
  deleteCampaign(id: string): Promise<void>;
}

export class CampaignService implements ICampaignService {
  constructor(
    private readonly campaignRepo: ICampaignRepository,
    private readonly leadRepo: ILeadRepository,
    private readonly parsingService: IParsingService,
    private readonly llmService: ILlmService,
    private readonly qualificationService: IQualificationService
  ) {}

  async listCampaigns(): Promise<Campaign[]> {
    return this.campaignRepo.findAll();
  }

  async getCampaign(id: string): Promise<Campaign> {
    const campaign = await this.campaignRepo.findById(id);
    if (!campaign) {
      throw new Error('Campaign not found');
    }
    return campaign;
  }

  async createAndPreprocess(payload: CreateCampaignPayload): Promise<Campaign> {
    const icpText = await this.parsingService.extractIcpText(payload.icpBuffer);
    const prompts = await this.llmService.generatePromptsFromIcp(icpText);
    const csvResult = this.parsingService.parseAndPreprocessCsv(payload.csvBuffer);

    const campaign = await this.campaignRepo.create({
      name: payload.name,
      icpFileName: payload.icpFileName,
      csvFileName: payload.csvFileName,
      icpText,
      companyFitPrompt: prompts.companyFitPrompt,
      titleFitPrompt: prompts.titleFitPrompt,
    });

    await this.leadRepo.bulkInsert(campaign.id, csvResult.rows);

    return this.campaignRepo.update(campaign.id, {
      status: 'created',
      currentStage: 'clean',
      totalImported: csvResult.totalImported,
      parseErrors: csvResult.parseErrors,
      droppedBlankEmail: csvResult.droppedBlankEmail,
      droppedMalformedEmail: csvResult.droppedMalformedEmail,
      droppedDuplicateEmail: csvResult.droppedDuplicateEmail,
      remainingAfterPreprocess: csvResult.remainingAfterPreprocess,
    });
  }

  async updatePrompts(
    id: string,
    prompts: { companyFitPrompt: string; titleFitPrompt: string }
  ): Promise<Campaign> {
    await this.getCampaign(id);
    return this.campaignRepo.update(id, {
      companyFitPrompt: prompts.companyFitPrompt,
      titleFitPrompt: prompts.titleFitPrompt,
    });
  }

  async startProcessing(id: string): Promise<Campaign> {
    await this.qualificationService.startOrResume(id);
    return this.getCampaign(id);
  }

  async rerunProcessing(id: string): Promise<Campaign> {
    await this.getCampaign(id);
    await this.leadRepo.resetQualificationForCampaign(id);
    await this.campaignRepo.update(id, {
      status: 'created',
      currentStage: 'clean',
      companyFitCount: 0,
      companyNoFitCount: 0,
      titleFitCount: 0,
      titleNoFitCount: 0,
      droppedPersonalEmail: 0,
      droppedDomainMismatch: 0,
      finalQualifiedCount: 0,
      errorMessage: null,
    });
    await this.qualificationService.startOrResume(id);
    return this.getCampaign(id);
  }

  async pauseProcessing(id: string): Promise<Campaign> {
    await this.qualificationService.pause(id);
    return this.getCampaign(id);
  }

  async getLeads(
    campaignId: string,
    params: LeadQueryParams
  ): Promise<{ leads: Lead[]; total: number; page: number; limit: number }> {
    await this.getCampaign(campaignId);
    const { leads, total } = await this.leadRepo.findPaginated(campaignId, params);
    return { leads, total, page: params.page, limit: params.limit };
  }

  async exportQualifiedCsv(campaignId: string): Promise<{ filename: string; csv: string }> {
    const campaign = await this.getCampaign(campaignId);
    const qualified = await this.leadRepo.findQualifiedForExport(campaignId);

    const headers = [
      'Email',
      'First Name',
      'Last Name',
      'Title',
      'Company Name',
      'Company Domain',
      'Company Industry',
      'Company Employee Count',
      'Company Location',
      'Company Fit',
      'Title Fit',
    ];

    const escapeCsv = (val: string) => {
      const s = String(val ?? '');
      if (s.includes(',') || s.includes('"') || s.includes('\n')) {
        return `"${s.replace(/"/g, '""')}"`;
      }
      return s;
    };

    const lines = [
      headers.join(','),
      ...qualified.map((lead) =>
        [
          lead.email,
          lead.cleanedFirstName || lead.firstName,
          lead.lastName,
          lead.title,
          lead.cleanedCompanyName || lead.companyName,
          lead.companyDomain,
          lead.companyIndustry,
          lead.companyEmployeeCount,
          lead.companyLocation,
          lead.companyFit,
          lead.titleFit,
        ]
          .map(escapeCsv)
          .join(',')
      ),
    ];

    const safeName = campaign.name.replace(/[^a-z0-9-_]+/gi, '_').toLowerCase();
    return {
      filename: `${safeName}_qualified_leads.csv`,
      csv: lines.join('\n'),
    };
  }

  async deleteCampaign(id: string): Promise<void> {
    await this.getCampaign(id);
    await this.campaignRepo.delete(id);
  }
}

