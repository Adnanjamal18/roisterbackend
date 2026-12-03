import { Campaign, PrismaClient } from '@prisma/client';

export interface CreateCampaignInput {
  name: string;
  icpFileName: string;
  csvFileName: string;
  icpText: string;
  companyFitPrompt: string;
  titleFitPrompt: string;
}

export interface UpdateCampaignStatsInput {
  status?: string;
  currentStage?: string;
  companyFitPrompt?: string;
  titleFitPrompt?: string;
  totalImported?: number;
  parseErrors?: number;
  droppedBlankEmail?: number;
  droppedMalformedEmail?: number;
  droppedDuplicateEmail?: number;
  remainingAfterPreprocess?: number;
  companyFitCount?: number;
  companyNoFitCount?: number;
  titleFitCount?: number;
  titleNoFitCount?: number;
  droppedPersonalEmail?: number;
  droppedDomainMismatch?: number;
  finalQualifiedCount?: number;
  errorMessage?: string | null;
}

export interface ICampaignRepository {
  create(data: CreateCampaignInput): Promise<Campaign>;
  findAll(): Promise<Campaign[]>;
  findById(id: string): Promise<Campaign | null>;
  update(id: string, data: UpdateCampaignStatsInput): Promise<Campaign>;
  delete(id: string): Promise<void>;
}

export class CampaignRepository implements ICampaignRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async create(data: CreateCampaignInput): Promise<Campaign> {
    return this.prisma.campaign.create({ data });
  }

  async findAll(): Promise<Campaign[]> {
    return this.prisma.campaign.findMany({
      orderBy: { createdAt: 'desc' },
    });
  }

  async findById(id: string): Promise<Campaign | null> {
    return this.prisma.campaign.findUnique({ where: { id } });
  }

  async update(id: string, data: UpdateCampaignStatsInput): Promise<Campaign> {
    return this.prisma.campaign.update({
      where: { id },
      data,
    });
  }

  async delete(id: string): Promise<void> {
    await this.prisma.campaign.delete({ where: { id } });
  }
}

