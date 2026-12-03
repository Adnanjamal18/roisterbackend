import { Lead } from '@prisma/client';
import { ICampaignRepository } from '../repositories/campaign.repository';
import { ILeadRepository } from '../repositories/lead.repository';
import {
  cleanCompanyName,
  cleanFirstName,
  isDomainMatch,
  isPersonalEmail,
} from '../utils/dataHygiene';
import {
  CompanyEvaluationInput,
  ILlmService,
  TitleEvaluationInput,
} from './llm.service';

export interface IQualificationService {
  startOrResume(campaignId: string): Promise<void>;
  pause(campaignId: string): Promise<void>;
}

const COMPANY_BATCH_SIZE = 15;
const TITLE_BATCH_SIZE = 25;

export class QualificationService implements IQualificationService {
  private readonly activeJobs = new Set<string>();
  private readonly pauseRequests = new Set<string>();

  constructor(
    private readonly campaignRepo: ICampaignRepository,
    private readonly leadRepo: ILeadRepository,
    private readonly llmService: ILlmService
  ) {}

  async startOrResume(campaignId: string): Promise<void> {
    if (this.activeJobs.has(campaignId)) {
      return;
    }

    const campaign = await this.campaignRepo.findById(campaignId);
    if (!campaign) {
      throw new Error('Campaign not found');
    }

    this.pauseRequests.delete(campaignId);
    this.activeJobs.add(campaignId);

    await this.campaignRepo.update(campaignId, {
      status: 'processing',
      errorMessage: null,
    });

    // Run asynchronously in background so HTTP request returns immediately
    void this.runPipeline(campaignId).finally(() => {
      this.activeJobs.delete(campaignId);
      this.pauseRequests.delete(campaignId);
    });
  }

  async pause(campaignId: string): Promise<void> {
    this.pauseRequests.add(campaignId);
    await this.campaignRepo.update(campaignId, { status: 'paused' });
  }

  private async runPipeline(campaignId: string): Promise<void> {
    try {
      const campaign = await this.campaignRepo.findById(campaignId);
      if (!campaign) return;

      // Stage 1: Company Fit (batched + deduplicated by company)
      await this.campaignRepo.update(campaignId, { currentStage: 'company_fit' });
      const wasPausedDuringCompany = await this.runCompanyFitStage(
        campaignId,
        campaign.companyFitPrompt
      );
      if (wasPausedDuringCompany) return;

      await this.leadRepo.markSkippedTitleFitForNoFitCompanies(campaignId);

      // Stage 2: Title Fit (batched + deduplicated by title, only for companyFit === 'fit')
      await this.campaignRepo.update(campaignId, { currentStage: 'title_fit' });
      const latestCampaign = await this.campaignRepo.findById(campaignId);
      const titlePrompt = latestCampaign?.titleFitPrompt || campaign.titleFitPrompt;
      const wasPausedDuringTitle = await this.runTitleFitStage(campaignId, titlePrompt);
      if (wasPausedDuringTitle) return;

      // Stage 3: Post-Fit Data Checks & Name Cleaning
      await this.campaignRepo.update(campaignId, { currentStage: 'finalize' });
      await this.runPostFitChecks(campaignId);

      // Stage 4: Recompute final counters & mark completed
      const counters = await this.leadRepo.recomputeCampaignCounters(campaignId);
      await this.campaignRepo.update(campaignId, {
        ...counters,
        status: 'completed',
        currentStage: 'completed',
      });
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'Unknown processing error';
      await this.campaignRepo.update(campaignId, {
        status: 'failed',
        errorMessage: message,
      });
    }
  }

  private async runCompanyFitStage(
    campaignId: string,
    companyFitPrompt: string
  ): Promise<boolean> {
    const allPassed = await this.leadRepo.findAllPassedPreprocess(campaignId);

    // Build cache from already-evaluated leads (supports crash recovery & resume!)
    const companyCache = new Map<string, { fit: 'fit' | 'no_fit'; reason: string }>();
    const pendingLeads: Lead[] = [];

    for (const lead of allPassed) {
      const key = this.buildCompanyKey(lead);
      if (lead.companyFit === 'fit' || lead.companyFit === 'no_fit') {
        companyCache.set(key, {
          fit: lead.companyFit,
          reason: lead.companyFitReason || '',
        });
      } else if (lead.companyFit === 'pending') {
        pendingLeads.push(lead);
      }
    }

    // Group pending leads by unique company key
    const groupedByCompany = new Map<string, { input: CompanyEvaluationInput; leadIds: string[] }>();
    for (const lead of pendingLeads) {
      const key = this.buildCompanyKey(lead);
      const cached = companyCache.get(key);
      if (cached) {
        await this.leadRepo.updateCompanyFitBatch([
          { id: lead.id, companyFit: cached.fit, reason: cached.reason },
        ]);
        continue;
      }

      const existing = groupedByCompany.get(key);
      if (existing) {
        existing.leadIds.push(lead.id);
      } else {
        groupedByCompany.set(key, {
          input: {
            key,
            companyName: lead.companyName || 'Unknown',
            industry: lead.companyIndustry || 'Unknown',
            employeeCount: lead.companyEmployeeCount || 'Unknown',
            location: lead.companyLocation || 'Unknown',
            description: lead.companyDescription || '',
          },
          leadIds: [lead.id],
        });
      }
    }

    const uniqueEntries = Array.from(groupedByCompany.values());

    for (let i = 0; i < uniqueEntries.length; i += COMPANY_BATCH_SIZE) {
      if (this.pauseRequests.has(campaignId)) {
        await this.campaignRepo.update(campaignId, { status: 'paused' });
        return true;
      }

      const batch = uniqueEntries.slice(i, i + COMPANY_BATCH_SIZE);
      const decisions = await this.llmService.evaluateCompanyFitBatch(
        companyFitPrompt,
        batch.map((b) => b.input)
      );

      const decisionMap = new Map(decisions.map((d) => [d.key, d]));
      const leadUpdates: Array<{ id: string; companyFit: 'fit' | 'no_fit'; reason: string }> = [];

      for (const entry of batch) {
        const decision = decisionMap.get(entry.input.key) || {
          key: entry.input.key,
          fit: 'no_fit' as const,
          reason: 'No classification returned',
        };
        for (const leadId of entry.leadIds) {
          leadUpdates.push({
            id: leadId,
            companyFit: decision.fit,
            reason: decision.reason,
          });
        }
      }

      await this.leadRepo.updateCompanyFitBatch(leadUpdates);
      const counters = await this.leadRepo.recomputeCampaignCounters(campaignId);
      await this.campaignRepo.update(campaignId, counters);
    }

    return false;
  }

  private async runTitleFitStage(
    campaignId: string,
    titleFitPrompt: string
  ): Promise<boolean> {
    const pendingLeads = await this.leadRepo.findPendingTitleFit(campaignId, 10000);
    if (pendingLeads.length === 0) return false;

    const groupedByTitle = new Map<string, { input: TitleEvaluationInput; leadIds: string[] }>();
    for (const lead of pendingLeads) {
      const normalizedTitle = (lead.title || 'Unknown').trim();
      const key = normalizedTitle.toLowerCase();
      const existing = groupedByTitle.get(key);
      if (existing) {
        existing.leadIds.push(lead.id);
      } else {
        groupedByTitle.set(key, {
          input: { key, title: normalizedTitle },
          leadIds: [lead.id],
        });
      }
    }

    const uniqueEntries = Array.from(groupedByTitle.values());

    for (let i = 0; i < uniqueEntries.length; i += TITLE_BATCH_SIZE) {
      if (this.pauseRequests.has(campaignId)) {
        await this.campaignRepo.update(campaignId, { status: 'paused' });
        return true;
      }

      const batch = uniqueEntries.slice(i, i + TITLE_BATCH_SIZE);
      const decisions = await this.llmService.evaluateTitleFitBatch(
        titleFitPrompt,
        batch.map((b) => b.input)
      );

      const decisionMap = new Map(decisions.map((d) => [d.key, d]));
      const leadUpdates: Array<{ id: string; titleFit: 'fit' | 'no_fit'; reason: string }> = [];

      for (const entry of batch) {
        const decision = decisionMap.get(entry.input.key) || {
          key: entry.input.key,
          fit: 'no_fit' as const,
          reason: 'No classification returned',
        };
        for (const leadId of entry.leadIds) {
          leadUpdates.push({
            id: leadId,
            titleFit: decision.fit,
            reason: decision.reason,
          });
        }
      }

      await this.leadRepo.updateTitleFitBatch(leadUpdates);
      const counters = await this.leadRepo.recomputeCampaignCounters(campaignId);
      await this.campaignRepo.update(campaignId, counters);
    }

    return false;
  }

  private async runPostFitChecks(campaignId: string): Promise<void> {
    const leads = await this.leadRepo.findTitleFitPassedForPostChecks(campaignId);
    const updates = leads.map((lead) => {
      const personal = isPersonalEmail(lead.email, lead.companyDomain);
      if (personal) {
        return {
          id: lead.id,
          postFitStatus: 'dropped_personal_email',
          cleanedFirstName: cleanFirstName(lead.firstName),
          cleanedCompanyName: cleanCompanyName(lead.companyName),
          finalQualified: false,
        };
      }

      const domainOk = isDomainMatch(lead.email, lead.companyDomain);
      if (!domainOk) {
        return {
          id: lead.id,
          postFitStatus: 'dropped_domain_mismatch',
          cleanedFirstName: cleanFirstName(lead.firstName),
          cleanedCompanyName: cleanCompanyName(lead.companyName),
          finalQualified: false,
        };
      }

      return {
        id: lead.id,
        postFitStatus: 'passed',
        cleanedFirstName: cleanFirstName(lead.firstName),
        cleanedCompanyName: cleanCompanyName(lead.companyName),
        finalQualified: true,
      };
    });

    await this.leadRepo.updatePostFitBatch(updates);
  }

  private buildCompanyKey(lead: Lead): string {
    const domain = (lead.companyDomain || '').trim().toLowerCase();
    const name = (lead.companyName || '').trim().toLowerCase();
    return domain || name || `row-${lead.rowIndex}`;
  }
}

