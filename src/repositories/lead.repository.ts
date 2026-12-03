import { Lead, Prisma, PrismaClient } from '@prisma/client';
import { LeadQueryParams, ParsedLeadRow } from '../types/qualification';

export interface ILeadRepository {
  bulkInsert(campaignId: string, rows: ParsedLeadRow[]): Promise<void>;
  findPendingCompanyFit(campaignId: string, limit: number): Promise<Lead[]>;
  findAllPassedPreprocess(campaignId: string): Promise<Lead[]>;
  findPendingTitleFit(campaignId: string, limit: number): Promise<Lead[]>;
  findTitleFitPassedForPostChecks(campaignId: string): Promise<Lead[]>;
  updateCompanyFitBatch(
    updates: Array<{ id: string; companyFit: 'fit' | 'no_fit'; reason: string }>
  ): Promise<void>;
  updateTitleFitBatch(
    updates: Array<{ id: string; titleFit: 'fit' | 'no_fit'; reason: string }>
  ): Promise<void>;
  updatePostFitBatch(
    updates: Array<{
      id: string;
      postFitStatus: string;
      cleanedFirstName: string;
      cleanedCompanyName: string;
      finalQualified: boolean;
    }>
  ): Promise<void>;
  markSkippedTitleFitForNoFitCompanies(campaignId: string): Promise<void>;
  recomputeCampaignCounters(campaignId: string): Promise<{
    companyFitCount: number;
    companyNoFitCount: number;
    titleFitCount: number;
    titleNoFitCount: number;
    droppedPersonalEmail: number;
    droppedDomainMismatch: number;
    finalQualifiedCount: number;
  }>;
  findPaginated(
    campaignId: string,
    params: LeadQueryParams
  ): Promise<{ leads: Lead[]; total: number }>;
  findQualifiedForExport(campaignId: string): Promise<Lead[]>;
  resetQualificationForCampaign(campaignId: string): Promise<void>;
}

export class LeadRepository implements ILeadRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async bulkInsert(campaignId: string, rows: ParsedLeadRow[]): Promise<void> {
    const CHUNK_SIZE = 500;
    for (let i = 0; i < rows.length; i += CHUNK_SIZE) {
      const chunk = rows.slice(i, i + CHUNK_SIZE);
      await this.prisma.lead.createMany({
        data: chunk.map((row) => ({
          campaignId,
          rowIndex: row.rowIndex,
          email: row.email,
          firstName: row.firstName,
          lastName: row.lastName,
          fullName: row.fullName,
          cleanedFirstName: row.firstName,
          title: row.title,
          companyName: row.companyName,
          cleanedCompanyName: row.companyName,
          companyDomain: row.companyDomain,
          companyWebsite: row.companyWebsite,
          companyIndustry: row.companyIndustry,
          companyEmployeeCount: row.companyEmployeeCount,
          companyLocation: row.companyLocation,
          companyDescription: row.companyDescription,
          preprocessStatus: row.preprocessStatus,
          companyFit: row.preprocessStatus === 'passed' ? 'pending' : 'skipped',
          titleFit: row.preprocessStatus === 'passed' ? 'pending' : 'skipped',
          postFitStatus: row.preprocessStatus === 'passed' ? 'pending' : 'skipped',
        })),
      });
    }
  }

  async findPendingCompanyFit(campaignId: string, limit: number): Promise<Lead[]> {
    return this.prisma.lead.findMany({
      where: {
        campaignId,
        preprocessStatus: 'passed',
        companyFit: 'pending',
      },
      orderBy: { rowIndex: 'asc' },
      take: limit,
    });
  }

  async findAllPassedPreprocess(campaignId: string): Promise<Lead[]> {
    return this.prisma.lead.findMany({
      where: {
        campaignId,
        preprocessStatus: 'passed',
      },
      orderBy: { rowIndex: 'asc' },
    });
  }

  async findPendingTitleFit(campaignId: string, limit: number): Promise<Lead[]> {
    return this.prisma.lead.findMany({
      where: {
        campaignId,
        preprocessStatus: 'passed',
        companyFit: 'fit',
        titleFit: 'pending',
      },
      orderBy: { rowIndex: 'asc' },
      take: limit,
    });
  }

  async findTitleFitPassedForPostChecks(campaignId: string): Promise<Lead[]> {
    return this.prisma.lead.findMany({
      where: {
        campaignId,
        preprocessStatus: 'passed',
        companyFit: 'fit',
        titleFit: 'fit',
      },
      orderBy: { rowIndex: 'asc' },
    });
  }

  async updateCompanyFitBatch(
    updates: Array<{ id: string; companyFit: 'fit' | 'no_fit'; reason: string }>
  ): Promise<void> {
    if (updates.length === 0) return;
    await this.prisma.$transaction(
      updates.map((u) =>
        this.prisma.lead.update({
          where: { id: u.id },
          data: {
            companyFit: u.companyFit,
            companyFitReason: u.reason,
            ...(u.companyFit === 'no_fit'
              ? { titleFit: 'skipped', postFitStatus: 'skipped', finalQualified: false }
              : {}),
          },
        })
      )
    );
  }

  async updateTitleFitBatch(
    updates: Array<{ id: string; titleFit: 'fit' | 'no_fit'; reason: string }>
  ): Promise<void> {
    if (updates.length === 0) return;
    await this.prisma.$transaction(
      updates.map((u) =>
        this.prisma.lead.update({
          where: { id: u.id },
          data: {
            titleFit: u.titleFit,
            titleFitReason: u.reason,
            ...(u.titleFit === 'no_fit'
              ? { postFitStatus: 'skipped', finalQualified: false }
              : {}),
          },
        })
      )
    );
  }

  async updatePostFitBatch(
    updates: Array<{
      id: string;
      postFitStatus: string;
      cleanedFirstName: string;
      cleanedCompanyName: string;
      finalQualified: boolean;
    }>
  ): Promise<void> {
    if (updates.length === 0) return;
    const CHUNK = 100;
    for (let i = 0; i < updates.length; i += CHUNK) {
      const slice = updates.slice(i, i + CHUNK);
      await this.prisma.$transaction(
        slice.map((u) =>
          this.prisma.lead.update({
            where: { id: u.id },
            data: {
              postFitStatus: u.postFitStatus,
              cleanedFirstName: u.cleanedFirstName,
              cleanedCompanyName: u.cleanedCompanyName,
              finalQualified: u.finalQualified,
            },
          })
        )
      );
    }
  }

  async markSkippedTitleFitForNoFitCompanies(campaignId: string): Promise<void> {
    await this.prisma.lead.updateMany({
      where: {
        campaignId,
        companyFit: 'no_fit',
        titleFit: 'pending',
      },
      data: {
        titleFit: 'skipped',
        postFitStatus: 'skipped',
      },
    });
  }

  async recomputeCampaignCounters(campaignId: string) {
    const [
      companyFitCount,
      companyNoFitCount,
      titleFitCount,
      titleNoFitCount,
      droppedPersonalEmail,
      droppedDomainMismatch,
      finalQualifiedCount,
    ] = await Promise.all([
      this.prisma.lead.count({ where: { campaignId, companyFit: 'fit' } }),
      this.prisma.lead.count({ where: { campaignId, companyFit: 'no_fit' } }),
      this.prisma.lead.count({ where: { campaignId, titleFit: 'fit' } }),
      this.prisma.lead.count({ where: { campaignId, titleFit: 'no_fit' } }),
      this.prisma.lead.count({ where: { campaignId, postFitStatus: 'dropped_personal_email' } }),
      this.prisma.lead.count({ where: { campaignId, postFitStatus: 'dropped_domain_mismatch' } }),
      this.prisma.lead.count({ where: { campaignId, finalQualified: true } }),
    ]);

    return {
      companyFitCount,
      companyNoFitCount,
      titleFitCount,
      titleNoFitCount,
      droppedPersonalEmail,
      droppedDomainMismatch,
      finalQualifiedCount,
    };
  }

  async findPaginated(
    campaignId: string,
    params: LeadQueryParams
  ): Promise<{ leads: Lead[]; total: number }> {
    const where: Prisma.LeadWhereInput = { campaignId };

    if (params.companyFit && params.companyFit !== 'all') {
      where.companyFit = params.companyFit;
    }
    if (params.titleFit && params.titleFit !== 'all') {
      where.titleFit = params.titleFit;
    }
    if (params.status === 'qualified') {
      where.finalQualified = true;
    } else if (params.status === 'dropped') {
      where.finalQualified = false;
    }

    if (params.search && params.search.trim()) {
      const q = params.search.trim();
      where.OR = [
        { email: { contains: q, mode: 'insensitive' } },
        { firstName: { contains: q, mode: 'insensitive' } },
        { cleanedFirstName: { contains: q, mode: 'insensitive' } },
        { companyName: { contains: q, mode: 'insensitive' } },
        { cleanedCompanyName: { contains: q, mode: 'insensitive' } },
        { title: { contains: q, mode: 'insensitive' } },
      ];
    }

    const skip = (params.page - 1) * params.limit;
    const [leads, total] = await Promise.all([
      this.prisma.lead.findMany({
        where,
        orderBy: { rowIndex: 'asc' },
        skip,
        take: params.limit,
      }),
      this.prisma.lead.count({ where }),
    ]);

    return { leads, total };
  }

  async findQualifiedForExport(campaignId: string): Promise<Lead[]> {
    return this.prisma.lead.findMany({
      where: {
        campaignId,
        finalQualified: true,
      },
      orderBy: { rowIndex: 'asc' },
    });
  }

  async resetQualificationForCampaign(campaignId: string): Promise<void> {
    await this.prisma.lead.updateMany({
      where: {
        campaignId,
        preprocessStatus: 'passed',
      },
      data: {
        companyFit: 'pending',
        companyFitReason: null,
        titleFit: 'pending',
        titleFitReason: null,
        postFitStatus: 'pending',
        finalQualified: false,
      },
    });
  }
}

