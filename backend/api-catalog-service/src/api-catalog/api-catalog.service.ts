import { Injectable, NotFoundException } from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import { Repository } from "typeorm";
import { ApiTool, ApiToolStatus } from "./entities/api-tool.entity";
import { SubmitApiToolDto } from "./dto/submit-api-tool.dto";

export type PublicApiTool = Omit<
  ApiTool,
  "submitterUserId" | "approvedBy" | "rejectionReason"
>;

/** A tool as anyone may read it: who submitted or approved it stays inside. */
const toPublicTool = ({
  submitterUserId: _submitter,
  approvedBy: _approver,
  rejectionReason: _reason,
  ...tool
}: ApiTool): PublicApiTool => tool;

@Injectable()
export class ApiCatalogService {
  constructor(
    @InjectRepository(ApiTool)
    private readonly apiToolRepository: Repository<ApiTool>,
  ) {}

  async listApproved(): Promise<PublicApiTool[]> {
    const tools = await this.apiToolRepository.find({
      where: { status: ApiToolStatus.APPROVED },
      order: { isBuiltIn: "DESC", approvedAt: "DESC" },
    });
    return tools.map(toPublicTool);
  }

  /** Null for one that waits or was refused: the gateway answers 404. */
  async getApproved(id: string): Promise<PublicApiTool | null> {
    const tool = await this.apiToolRepository.findOne({
      where: { id, status: ApiToolStatus.APPROVED },
    });
    return tool && toPublicTool(tool);
  }

  async listPending(): Promise<ApiTool[]> {
    return this.apiToolRepository.find({
      where: { status: ApiToolStatus.PENDING },
      order: { createdAt: "ASC" },
    });
  }

  async getById(id: string): Promise<ApiTool> {
    const tool = await this.apiToolRepository.findOne({ where: { id } });
    if (!tool) {
      throw new NotFoundException(`API Tool with id ${id} not found`);
    }
    return tool;
  }

  async submit(
    dto: SubmitApiToolDto,
    submitterUserId: string,
  ): Promise<ApiTool> {
    const tool = this.apiToolRepository.create({
      ...dto,
      submitterUserId,
      status: ApiToolStatus.PENDING,
    });
    return this.apiToolRepository.save(tool);
  }

  async approve(
    id: string,
    adminUserId: string,
    isCommunity: boolean = true,
  ): Promise<ApiTool> {
    const tool = await this.getById(id);
    tool.status = ApiToolStatus.APPROVED;
    tool.approvedBy = adminUserId;
    tool.approvedAt = new Date();
    tool.rejectionReason = null;
    tool.isCommunity = isCommunity;
    return this.apiToolRepository.save(tool);
  }

  async reject(
    id: string,
    adminUserId: string,
    reason?: string,
  ): Promise<ApiTool> {
    const tool = await this.getById(id);
    tool.status = ApiToolStatus.REJECTED;
    tool.approvedBy = adminUserId;
    tool.rejectionReason = reason ?? null;
    return this.apiToolRepository.save(tool);
  }

  /** The tools an account submitted, for its export. */
  async submittedBy(userId: string): Promise<ApiTool[]> {
    return this.apiToolRepository.find({
      where: { submitterUserId: userId },
      order: { createdAt: "DESC" },
    });
  }

  /** What it submitted or reviewed stays, without its name. */
  async forget(userId: string): Promise<{ success: true }> {
    await this.apiToolRepository.update(
      { submitterUserId: userId },
      { submitterUserId: () => "NULL" },
    );
    await this.apiToolRepository.update(
      { approvedBy: userId },
      { approvedBy: () => "NULL" },
    );
    return { success: true };
  }
}
