import { describe, it, expect, vi, beforeEach } from "vitest";
import { createFakePrisma } from "../../../tests/fakes/fake-prisma";

const fakePrisma = createFakePrisma();
vi.mock("@/lib/db", () => ({ prisma: fakePrisma }));

const { submitBallot, deleteBallot } = await import("./ballot-service");

function seed() {
  fakePrisma._data.elections.push({ id: "e1", title: "Election 1", status: "OPEN" });
  fakePrisma._data.candidates.push({ id: "c1", electionId: "e1" }, { id: "c2", electionId: "e1" });
  fakePrisma._data.voterSessions.push({
    id: "vs1",
    electionId: "e1",
    accessCodeId: "ac1",
    ballotSubmitted: false,
    revoked: false,
    expiresAt: new Date(Date.now() + 60_000),
    createdAt: new Date(),
  });
}

describe("submitBallot", () => {
  beforeEach(() => {
    fakePrisma._data.elections.length = 0;
    fakePrisma._data.candidates.length = 0;
    fakePrisma._data.accessCodes.length = 0;
    fakePrisma._data.voterSessions.length = 0;
    fakePrisma._data.ballots.length = 0;
    fakePrisma._data.auditLogs.length = 0;
  });

  it("accepts a valid ranking, records the ballot, and marks the session used", async () => {
    seed();
    const result = await submitBallot("vs1", "e1", ["c2", "c1"]);
    expect(result.ok).toBe(true);
    expect(fakePrisma._data.ballots).toHaveLength(1);
    expect(JSON.parse(fakePrisma._data.ballots[0].ranking)).toEqual(["c2", "c1"]);
    expect(fakePrisma._data.voterSessions[0].ballotSubmitted).toBe(true);
    expect(fakePrisma._data.auditLogs).toHaveLength(1);
  });

  it("rejects a ranking containing an unknown candidate id", async () => {
    seed();
    const result = await submitBallot("vs1", "e1", ["c1", "does-not-exist"]);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toBe("INVALID_RANKING");
    expect(fakePrisma._data.ballots).toHaveLength(0);
  });

  it("rejects a ranking with duplicate candidate ids", async () => {
    seed();
    const result = await submitBallot("vs1", "e1", ["c1", "c1"]);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toBe("INVALID_RANKING");
  });

  it("rejects a second submission for the same session", async () => {
    seed();
    await submitBallot("vs1", "e1", ["c1"]);
    const second = await submitBallot("vs1", "e1", ["c2"]);
    expect(second.ok).toBe(false);
    if (!second.ok) expect(second.error).toBe("ALREADY_SUBMITTED");
    expect(fakePrisma._data.ballots).toHaveLength(1);
  });

  it("rejects submission for a session id that does not exist", async () => {
    seed();
    const result = await submitBallot("does-not-exist", "e1", ["c1"]);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toBe("SESSION_NOT_FOUND");
  });

  it("rejects submission when the session's electionId does not match", async () => {
    seed();
    fakePrisma._data.elections.push({ id: "e2", title: "Election 2", status: "OPEN" });
    const result = await submitBallot("vs1", "e2", ["c1"]);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toBe("SESSION_NOT_FOUND");
  });

  it("rejects submission for an expired session", async () => {
    seed();
    fakePrisma._data.voterSessions[0].expiresAt = new Date(Date.now() - 1000);
    const result = await submitBallot("vs1", "e1", ["c1"]);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toBe("SESSION_EXPIRED");
  });

  it("rejects submission when the election is no longer open", async () => {
    seed();
    fakePrisma._data.elections[0].status = "CLOSED";
    const result = await submitBallot("vs1", "e1", ["c1"]);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toBe("ELECTION_NOT_OPEN");
  });

  it("deactivates a one-time access code once its vote is cast", async () => {
    seed();
    fakePrisma._data.accessCodes.push({
      id: "ac1",
      electionId: "e1",
      codeHash: "hash1",
      maxUses: 1,
      useCount: 1,
      active: true,
      expiresAt: null,
    });
    const result = await submitBallot("vs1", "e1", ["c1"]);
    expect(result.ok).toBe(true);
    expect(fakePrisma._data.accessCodes[0].active).toBe(false);
  });

  function seedOneTimeCodeWithTwoSessions() {
    seed();
    fakePrisma._data.accessCodes.push({
      id: "ac1",
      electionId: "e1",
      codeHash: "hash1",
      maxUses: 1,
      useCount: 2,
      active: true,
      expiresAt: null,
    });
    fakePrisma._data.voterSessions.push({ ...fakePrisma._data.voterSessions[0], id: "vs2" });
  }

  it("counts only one vote when a one-time code was used to sign in twice", async () => {
    seedOneTimeCodeWithTwoSessions();

    const first = await submitBallot("vs1", "e1", ["c1"]);
    const second = await submitBallot("vs2", "e1", ["c2"]);

    expect(first.ok).toBe(true);
    expect(second).toEqual({ ok: false, error: "CODE_ALREADY_USED" });
    expect(fakePrisma._data.ballots).toHaveLength(1);
  });

  it("counts only one vote when both sessions submit at the same moment", async () => {
    seedOneTimeCodeWithTwoSessions();

    const results = await Promise.all([submitBallot("vs1", "e1", ["c1"]), submitBallot("vs2", "e1", ["c2"])]);

    expect(results.filter((r) => r.ok)).toHaveLength(1);
    expect(fakePrisma._data.ballots).toHaveLength(1);
  });

  it("refuses a vote from a session whose one-time code has since been revoked", async () => {
    seedOneTimeCodeWithTwoSessions();
    fakePrisma._data.accessCodes[0].active = false;

    const result = await submitBallot("vs1", "e1", ["c1"]);

    expect(result).toEqual({ ok: false, error: "CODE_REVOKED" });
    expect(fakePrisma._data.ballots).toHaveLength(0);
  });

  it("leaves a reusable access code active after one of its votes is cast", async () => {
    seed();
    fakePrisma._data.accessCodes.push({
      id: "ac1",
      electionId: "e1",
      codeHash: "hash1",
      maxUses: null,
      useCount: 1,
      active: true,
      expiresAt: null,
    });
    const result = await submitBallot("vs1", "e1", ["c1"]);
    expect(result.ok).toBe(true);
    expect(fakePrisma._data.accessCodes[0].active).toBe(true);
  });
});

describe("submitBallot (FPTP)", () => {
  beforeEach(() => {
    fakePrisma._data.elections.length = 0;
    fakePrisma._data.candidates.length = 0;
    fakePrisma._data.voterSessions.length = 0;
    fakePrisma._data.ballots.length = 0;
    fakePrisma._data.auditLogs.length = 0;
  });

  function seedFptp() {
    fakePrisma._data.elections.push({ id: "e1", title: "FPTP Election", status: "OPEN", votingSystem: "FPTP" });
    fakePrisma._data.candidates.push({ id: "c1", electionId: "e1" }, { id: "c2", electionId: "e1" });
    fakePrisma._data.voterSessions.push({
      id: "vs1",
      electionId: "e1",
      accessCodeId: "ac1",
      ballotSubmitted: false,
      revoked: false,
      expiresAt: new Date(Date.now() + 60_000),
      createdAt: new Date(),
    });
  }

  it("accepts a single valid candidate choice", async () => {
    seedFptp();
    const result = await submitBallot("vs1", "e1", ["c1"]);
    expect(result.ok).toBe(true);
    expect(JSON.parse(fakePrisma._data.ballots[0].ranking)).toEqual(["c1"]);
  });

  it("rejects more than one selection", async () => {
    seedFptp();
    const result = await submitBallot("vs1", "e1", ["c1", "c2"]);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toBe("INVALID_RANKING");
  });

  it("rejects zero selections", async () => {
    seedFptp();
    const result = await submitBallot("vs1", "e1", []);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toBe("INVALID_RANKING");
  });

  it("rejects a selection that isn't a real candidate", async () => {
    seedFptp();
    const result = await submitBallot("vs1", "e1", ["does-not-exist"]);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toBe("INVALID_RANKING");
  });
});

describe("submitBallot (PR)", () => {
  beforeEach(() => {
    fakePrisma._data.elections.length = 0;
    fakePrisma._data.partyLists.length = 0;
    fakePrisma._data.voterSessions.length = 0;
    fakePrisma._data.ballots.length = 0;
    fakePrisma._data.auditLogs.length = 0;
  });

  function seedPr(allowBlankVote: boolean) {
    fakePrisma._data.elections.push({ id: "e1", title: "PR Election", status: "OPEN", votingSystem: "PR", prAllowBlankVote: allowBlankVote });
    fakePrisma._data.partyLists.push({ id: "l1", electionId: "e1", name: "Alpha", abbreviation: "A" }, { id: "l2", electionId: "e1", name: "Beta", abbreviation: "B" });
    fakePrisma._data.voterSessions.push({
      id: "vs1",
      electionId: "e1",
      accessCodeId: "ac1",
      ballotSubmitted: false,
      revoked: false,
      expiresAt: new Date(Date.now() + 60_000),
      createdAt: new Date(),
    });
  }

  it("accepts a single valid list choice", async () => {
    seedPr(false);
    const result = await submitBallot("vs1", "e1", ["l1"]);
    expect(result.ok).toBe(true);
    expect(JSON.parse(fakePrisma._data.ballots[0].ranking)).toEqual(["l1"]);
  });

  it("accepts a blank vote when the election allows it", async () => {
    seedPr(true);
    const result = await submitBallot("vs1", "e1", ["BLANK"]);
    expect(result.ok).toBe(true);
    expect(JSON.parse(fakePrisma._data.ballots[0].ranking)).toEqual(["BLANK"]);
  });

  it("rejects a blank vote when the election doesn't allow it", async () => {
    seedPr(false);
    const result = await submitBallot("vs1", "e1", ["BLANK"]);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toBe("INVALID_RANKING");
  });

  it("rejects more than one selection", async () => {
    seedPr(false);
    const result = await submitBallot("vs1", "e1", ["l1", "l2"]);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toBe("INVALID_RANKING");
  });

  it("rejects zero selections", async () => {
    seedPr(false);
    const result = await submitBallot("vs1", "e1", []);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toBe("INVALID_RANKING");
  });

  it("rejects a selection that isn't a real list", async () => {
    seedPr(false);
    const result = await submitBallot("vs1", "e1", ["does-not-exist"]);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toBe("INVALID_RANKING");
  });
});

describe("deleteBallot", () => {
  beforeEach(() => {
    fakePrisma._data.elections.length = 0;
    fakePrisma._data.candidates.length = 0;
    fakePrisma._data.accessCodes.length = 0;
    fakePrisma._data.voterSessions.length = 0;
    fakePrisma._data.ballots.length = 0;
    fakePrisma._data.auditLogs.length = 0;
  });

  it("removes the ballot and resets its voter session's ballotSubmitted flag", async () => {
    fakePrisma._data.voterSessions.push({
      id: "vs1",
      electionId: "e1",
      accessCodeId: "ac1",
      ballotSubmitted: true,
      revoked: false,
      expiresAt: new Date(Date.now() + 60_000),
      createdAt: new Date(),
    });
    fakePrisma._data.ballots.push({
      id: "b1",
      electionId: "e1",
      voterSessionId: "vs1",
      ranking: "[]",
      submittedAt: new Date(),
    });

    const result = await deleteBallot("b1", "admin1");

    expect(result.ok).toBe(true);
    expect(fakePrisma._data.ballots).toHaveLength(0);
    expect(fakePrisma._data.voterSessions[0].ballotSubmitted).toBe(false);
    expect(fakePrisma._data.auditLogs).toHaveLength(1);
  });

  it("does not affect other ballots", async () => {
    fakePrisma._data.voterSessions.push(
      {
        id: "vs1",
        electionId: "e1",
        accessCodeId: "ac1",
        ballotSubmitted: true,
        revoked: false,
        expiresAt: new Date(Date.now() + 60_000),
        createdAt: new Date(),
      },
      {
        id: "vs2",
        electionId: "e1",
        accessCodeId: "ac2",
        ballotSubmitted: true,
        revoked: false,
        expiresAt: new Date(Date.now() + 60_000),
        createdAt: new Date(),
      }
    );
    fakePrisma._data.ballots.push(
      { id: "b1", electionId: "e1", voterSessionId: "vs1", ranking: "[]", submittedAt: new Date() },
      { id: "b2", electionId: "e1", voterSessionId: "vs2", ranking: "[]", submittedAt: new Date() }
    );

    await deleteBallot("b1", "admin1");

    expect(fakePrisma._data.ballots.map((b) => b.id)).toEqual(["b2"]);
    expect(fakePrisma._data.voterSessions.find((v) => v.id === "vs2")?.ballotSubmitted).toBe(true);
  });

  it("reports NOT_FOUND for a ballot id that doesn't exist", async () => {
    const result = await deleteBallot("does-not-exist", "admin1");
    expect(result.ok).toBe(false);
    expect(result.error).toBe("NOT_FOUND");
    expect(fakePrisma._data.auditLogs).toHaveLength(0);
  });
});
