import { prisma } from "@/lib/db";
import { writeAuditLog } from "@/lib/audit/log";
import { applyDueScheduleTransitions } from "@/lib/services/election-schedule-service";
import { PR_BLANK_VOTE_VALUE } from "@/lib/pr/count";

export interface SubmitBallotSuccess {
  ok: true;
  ballotId: string;
}

export interface SubmitBallotFailure {
  ok: false;
  error:
    | "SESSION_NOT_FOUND"
    | "SESSION_EXPIRED"
    | "ALREADY_SUBMITTED"
    | "ELECTION_NOT_OPEN"
    | "INVALID_RANKING"
    | "CODE_ALREADY_USED"
    | "CODE_REVOKED";
}

export type SubmitBallotResult = SubmitBallotSuccess | SubmitBallotFailure;

/** Used by the ballot page to decide whether to show the form, a "you already voted" message, or bounce back to code entry. */
export async function getActiveVoterSession(voterSessionId: string, electionId: string) {
  const session = await prisma.voterSession.findUnique({ where: { id: voterSessionId } });
  if (!session || session.electionId !== electionId || session.revoked) return null;
  if (session.expiresAt.getTime() < Date.now()) return null;
  return session;
}

export async function submitBallot(
  voterSessionId: string,
  electionId: string,
  ranking: string[]
): Promise<SubmitBallotResult> {
  const session = await prisma.voterSession.findUnique({ where: { id: voterSessionId } });

  if (!session || session.electionId !== electionId || session.revoked) {
    return { ok: false, error: "SESSION_NOT_FOUND" };
  }
  if (session.expiresAt.getTime() < Date.now()) {
    return { ok: false, error: "SESSION_EXPIRED" };
  }
  if (session.ballotSubmitted) {
    return { ok: false, error: "ALREADY_SUBMITTED" };
  }

  await applyDueScheduleTransitions(electionId);

  const election = await prisma.election.findUnique({ where: { id: electionId } });
  if (!election || election.status !== "OPEN") {
    return { ok: false, error: "ELECTION_NOT_OPEN" };
  }

  let rankingValid: boolean;
  if (election.votingSystem === "PR") {
    // PR voters pick exactly one list (or the blank sentinel, if the election allows it) -- never a candidate.
    const lists = await prisma.partyList.findMany({ where: { electionId } });
    const listIds = new Set(lists.map((l) => l.id));
    rankingValid =
      ranking.length === 1 && (listIds.has(ranking[0]) || (election.prAllowBlankVote && ranking[0] === PR_BLANK_VOTE_VALUE));
  } else {
    const candidates = await prisma.candidate.findMany({ where: { electionId } });
    const candidateIds = new Set(candidates.map((c) => c.id));
    const uniqueRanking = new Set(ranking);

    // FPTP is a single choice, not a ranking: exactly one valid candidate, no
    // more and no less. STV keeps its original "at least one, no duplicates"
    // rule (a voter doesn't have to rank every candidate).
    rankingValid =
      election.votingSystem === "FPTP"
        ? ranking.length === 1 && candidateIds.has(ranking[0])
        : ranking.length > 0 && ranking.length === uniqueRanking.size && ranking.every((id) => candidateIds.has(id));
  }

  if (!rankingValid) {
    return { ok: false, error: "INVALID_RANKING" };
  }

  const ballot = await prisma.$transaction(async (tx) => {
    // Every sign-in opens its own session, so a one-time code can have several. The code
    // itself is therefore claimed here, with a single conditional update: the database
    // runs competing claims one at a time and only the first can match. This has to stay
    // ahead of the writes below. Reusable/capped codes are untouched here; they stay
    // governed by verify-service's use-count logic so others can still use the same code.
    const accessCode = await tx.accessCode.findUnique({ where: { id: session.accessCodeId } });
    if (accessCode && accessCode.maxUses === 1) {
      const claim = await tx.accessCode.updateMany({
        where: { id: accessCode.id, active: true },
        data: { active: false },
      });
      if (claim.count === 0) return null;
    }

    const created = await tx.ballot.create({
      data: {
        electionId,
        voterSessionId,
        ranking: JSON.stringify(ranking),
      },
    });
    await tx.voterSession.update({
      where: { id: voterSessionId },
      data: { ballotSubmitted: true },
    });

    return created;
  });

  if (!ballot) {
    const used = await prisma.voterSession.findFirst({
      where: { accessCodeId: session.accessCodeId, ballotSubmitted: true },
    });
    return { ok: false, error: used ? "CODE_ALREADY_USED" : "CODE_REVOKED" };
  }

  await writeAuditLog({
    actorType: "voter",
    actorId: voterSessionId,
    action: "ballot.submit",
    targetType: "Ballot",
    targetId: ballot.id,
    metadata: { electionId },
  });

  return { ok: true, ballotId: ballot.id };
}

export interface DeleteBallotResult {
  ok: boolean;
  error?: "NOT_FOUND";
}

/**
 * Admin cleanup tool: removes a specific ballot (e.g. a test vote cast
 * while diagnosing an issue) without touching any other ballot. Resets
 * the originating voter session's ballotSubmitted flag back to false so
 * its bookkeeping stays consistent -- it does not reactivate the access
 * code, since that's a separate, deliberate admin action if needed.
 */
export async function deleteBallot(ballotId: string, deletedById: string): Promise<DeleteBallotResult> {
  const ballot = await prisma.ballot.findUnique({ where: { id: ballotId } });
  if (!ballot) {
    return { ok: false, error: "NOT_FOUND" };
  }

  await prisma.$transaction(async (tx) => {
    await tx.ballot.delete({ where: { id: ballotId } });
    await tx.voterSession.update({
      where: { id: ballot.voterSessionId },
      data: { ballotSubmitted: false },
    });
  });

  await writeAuditLog({
    actorType: "admin",
    actorId: deletedById,
    action: "ballot.delete",
    targetType: "Ballot",
    targetId: ballotId,
    metadata: { electionId: ballot.electionId, voterSessionId: ballot.voterSessionId },
  });

  return { ok: true };
}
