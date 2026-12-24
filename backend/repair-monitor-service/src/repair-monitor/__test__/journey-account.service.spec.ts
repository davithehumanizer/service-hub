import { NotFoundException } from "@nestjs/common";
import { RpcException } from "@nestjs/microservices";
import { In } from "typeorm";
import { JourneyAccountService } from "../journey-account.service";
import { RepairMonitorController } from "../repair-monitor.controller";
import { RepairMonitorService } from "../repair-monitor.service";
import { RepairJourneyService } from "../repair-journey.service";

describe("JourneyAccountService", () => {
  let journeys: { findOne: jest.Mock; find: jest.Mock };
  let query: jest.Mock;
  let dataSource: { transaction: jest.Mock; query: jest.Mock };
  let service: JourneyAccountService;
  const sql = () =>
    query.mock.calls.map(([text, params]) => [text.replace(/\s+/g, " ").trim(), params]);

  beforeEach(() => {
    query = jest.fn(async () => []);
    journeys = { findOne: jest.fn(), find: jest.fn(async () => [{ id: "j-1" }]) };
    dataSource = {
      transaction: jest.fn(async (work: (m: object) => unknown) => work({ query })),
      query,
    };
    service = new JourneyAccountService(journeys as never, dataSource as never);
  });

  it("deletes a journey of its account or of a token, its record kept unnamed", async () => {
    journeys.findOne.mockResolvedValue({ id: "j-1", repairRecordId: "r-1" });
    await expect(service.deleteJourney("j-1", "7", ["tok"])).resolves.toEqual({ success: true });
    expect(journeys.findOne).toHaveBeenCalledWith({
      where: [
        { id: "j-1", userId: "7" },
        { id: "j-1", declarationToken: In(["tok"]) },
      ],
    });
    expect(sql()).toEqual([
      [expect.stringContaining('SET "submittedByUserId" = NULL, problem = NULL'), ["r-1"]],
      ["DELETE FROM repair_journeys WHERE id = $1", ["j-1"]],
    ]);
  });

  it("only says it may be deleted when asked to check", async () => {
    journeys.findOne.mockResolvedValue({ id: "j-1", repairRecordId: "r-1" });
    await expect(service.deleteJourney("j-1", "7", [], true)).resolves.toEqual({ success: true });
    expect(query).not.toHaveBeenCalled();
    journeys.findOne.mockResolvedValue(null);
    await expect(service.deleteJourney("j-1", "8", [], true)).rejects.toThrow(NotFoundException);
  });

  it("deletes again a journey a restored dump brought back, or only looks for it", async () => {
    journeys.findOne.mockResolvedValue(null);
    await expect(service.forgetJourney("j-1", false)).resolves.toEqual({ found: false });
    journeys.findOne.mockResolvedValue({ id: "j-1", repairRecordId: "r-1" });
    await expect(service.forgetJourney("j-1", true)).resolves.toEqual({ found: true });
    expect(query).not.toHaveBeenCalled();
    await expect(service.forgetJourney("j-1", false)).resolves.toEqual({ found: true });
    expect(journeys.findOne).toHaveBeenLastCalledWith({ where: { id: "j-1" } });
    expect(sql()).toEqual([
      [expect.stringContaining('SET "submittedByUserId" = NULL, problem = NULL'), ["r-1"]],
      ["DELETE FROM repair_journeys WHERE id = $1", ["j-1"]],
    ]);
  });

  it("deletes an undeclared journey alone", async () => {
    journeys.findOne.mockResolvedValue({ id: "j-2", repairRecordId: null });
    await service.deleteJourney("j-2", undefined, ["tok"]);
    expect(sql()).toEqual([["DELETE FROM repair_journeys WHERE id = $1", ["j-2"]]]);
  });

  it("finds nothing without a way to prove it is theirs", async () => {
    await expect(service.deleteJourney("j-1")).rejects.toThrow(NotFoundException);
    await expect(service.deleteJourney("j-1", undefined, [])).rejects.toThrow(NotFoundException);
    expect(journeys.findOne).not.toHaveBeenCalled();
    journeys.findOne.mockResolvedValue(null);
    await expect(service.deleteJourney("j-1", "7")).rejects.toThrow(NotFoundException);
    expect(query).not.toHaveBeenCalled();
  });

  it("forgets an account: its records unnamed, its journeys gone", async () => {
    await service.forget("7");
    expect(sql()).toEqual([
      [expect.stringContaining('WHERE "submittedByUserId" = $1'), ["7"]],
      ['DELETE FROM repair_journeys WHERE "userId" = $1', ["7"]],
    ]);
  });

  it("exports its journeys and its records", async () => {
    query.mockResolvedValue([{ id: "r-1" }]);
    await expect(service.export("7")).resolves.toEqual({
      journeys: [{ id: "j-1" }],
      records: [{ id: "r-1" }],
    });
    expect(journeys.find).toHaveBeenCalledWith({ where: { userId: "7" }, order: { journeyDate: "DESC" } });
  });

  it("is reached over TCP, its refusals with their status", async () => {
    const controller = new RepairMonitorController(
      {} as RepairMonitorService,
      {} as RepairJourneyService,
      service,
    );
    await expect(controller.forgetAccount({ userId: 7 })).resolves.toEqual({ success: true });
    await expect(controller.forgetJourney({ id: "j-1", check: true })).resolves.toEqual({ found: false });
    await expect(controller.exportAccount({ userId: 7 })).resolves.toEqual(
      expect.objectContaining({ journeys: [{ id: "j-1" }] }),
    );
    const refused = await controller
      .deleteJourney({ id: "j-1" })
      .catch((e: RpcException) => e.getError());
    expect(refused).toEqual({ message: "Journey not found", status: 404 });
  });
});
