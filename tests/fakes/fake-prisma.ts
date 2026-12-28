// Minimal in-memory stand-in for the subset of PrismaClient the service
// layer touches. Lets service-layer tests run without a real database.

export interface FakeElection {
  id: string;
  title: string;
  status: string;
  votingSystem?: string;
  seats?: number;
  scheduledStartAt?: Date | null;
  scheduledEndAt?: Date | null;
  scheduleTimezone?: string | null;
  prThreshold?: number;
  prCalculationMethod?: string;
  prAllowBlankVote?: boolean;
  createdById?: string;
  createdAt?: Date;
}

export interface FakeAdmin {
  id: string;
  email: string;
  passwordHash: string;
  role?: string;
  createdAt?: Date;
}

export interface FakePlatformSettings {
  id: string;
  ballotQuotaLimit: number;
  ballotQuotaPeriodDays: number;
}

export interface FakeCandidate {
  id: string;
  electionId: string;
  name?: string;
  party?: string | null;
  sortOrder?: number;
}

export interface FakePartyList {
  id: string;
  electionId: string;
  name: string;
  abbreviation: string;
  sortOrder?: number;
}

export interface FakePartyListCandidate {
  id: string;
  listId: string;
  firstName: string;
  lastName: string;
  rank: number;
}

export interface FakeAccessCode {
  id: string;
  electionId: string;
  codeHash: string;
  label?: string | null;
  maxUses: number | null;
  useCount: number;
  active: boolean;
  expiresAt: Date | null;
  createdAt?: Date;
}

export interface FakeVoterSession {
  id: string;
  electionId: string;
  accessCodeId: string;
  ballotSubmitted: boolean;
  revoked: boolean;
  expiresAt: Date;
  createdAt: Date;
}

export interface FakeBallot {
  id: string;
  electionId: string;
  voterSessionId: string;
  ranking: string;
  submittedAt: Date;
}

export interface FakeAuditLog {
  id: string;
  actorType: string;
  actorId: string | null;
  action: string;
  targetType: string | null;
  targetId: string | null;
  metadata: string | null;
  createdAt: Date;
}

type FakePartyListWithCandidates = FakePartyList & { candidates?: FakePartyListCandidate[] };

function filterAuditLogs(
  auditLogs: FakeAuditLog[],
  where?: { targetType?: string; targetId?: string; action?: string; actorId?: string; createdAt?: { gte?: Date } }
): FakeAuditLog[] {
  let rows = auditLogs.slice();
  if (where?.targetType !== undefined) rows = rows.filter((r) => r.targetType === where.targetType);
  if (where?.targetId !== undefined) rows = rows.filter((r) => r.targetId === where.targetId);
  if (where?.action !== undefined) rows = rows.filter((r) => r.action === where.action);
  if (where?.actorId !== undefined) rows = rows.filter((r) => r.actorId === where.actorId);
  if (where?.createdAt?.gte !== undefined) rows = rows.filter((r) => r.createdAt.getTime() >= where.createdAt!.gte!.getTime());
  return rows;
}

export interface FakePrismaClient {
  _data: {
    elections: FakeElection[];
    candidates: FakeCandidate[];
    partyLists: FakePartyList[];
    partyListCandidates: FakePartyListCandidate[];
    accessCodes: FakeAccessCode[];
    voterSessions: FakeVoterSession[];
    ballots: FakeBallot[];
    auditLogs: FakeAuditLog[];
    admins: FakeAdmin[];
    platformSettings: FakePlatformSettings[];
  };
  admin: {
    findUnique: (args: { where: { id?: string; email?: string } }) => Promise<FakeAdmin | null>;
    findMany: (args?: { orderBy?: { createdAt: "asc" | "desc" } }) => Promise<FakeAdmin[]>;
    create: (args: { data: Partial<FakeAdmin> }) => Promise<FakeAdmin>;
  };
  platformSettings: {
    findFirst: () => Promise<FakePlatformSettings | null>;
    create: (args: { data: Partial<FakePlatformSettings> }) => Promise<FakePlatformSettings>;
    update: (args: { where: { id: string }; data: Partial<FakePlatformSettings> }) => Promise<FakePlatformSettings>;
  };
  election: {
    findUnique: (args: {
      where: { id: string };
      include?: {
        candidates?: { orderBy?: { sortOrder: "asc" } };
        partyLists?: { orderBy?: { sortOrder: "asc" }; include?: { candidates?: { orderBy?: { rank: "asc" } } } };
      };
    }) => Promise<(FakeElection & { candidates?: FakeCandidate[]; partyLists?: FakePartyListWithCandidates[] }) | null>;
    findMany: (args?: {
      where?: { id?: { in: string[] }; createdById?: string };
      orderBy?: { createdAt: "asc" | "desc" };
      include?: { createdBy?: { select?: { email?: true } } };
    }) => Promise<(FakeElection & { createdBy?: { email: string } })[]>;
    create: (args: { data: Partial<FakeElection> }) => Promise<FakeElection>;
    update: (args: { where: { id: string }; data: Partial<FakeElection> }) => Promise<FakeElection>;
    delete: (args: { where: { id: string } }) => Promise<FakeElection>;
  };
  candidate: {
    findUnique: (args: { where: { id: string } }) => Promise<FakeCandidate | null>;
    findMany: (args: { where: { electionId: string } }) => Promise<FakeCandidate[]>;
    create: (args: { data: Partial<FakeCandidate> }) => Promise<FakeCandidate>;
    update: (args: { where: { id: string }; data: Partial<FakeCandidate> }) => Promise<FakeCandidate>;
    count: (args: { where: { electionId: string } }) => Promise<number>;
    deleteMany: (args: { where: { electionId: string } }) => Promise<{ count: number }>;
  };
  partyList: {
    findUnique: (args: {
      where: { id: string };
      include?: { candidates?: { orderBy?: { rank: "asc" } } };
    }) => Promise<FakePartyListWithCandidates | null>;
    findMany: (args: { where: { electionId: string } }) => Promise<FakePartyList[]>;
    create: (args: { data: Partial<FakePartyList> }) => Promise<FakePartyList>;
    update: (args: { where: { id: string }; data: Partial<FakePartyList> }) => Promise<FakePartyList>;
    count: (args: { where: { electionId: string } }) => Promise<number>;
    deleteMany: (args: { where: { electionId: string } }) => Promise<{ count: number }>;
  };
  partyListCandidate: {
    findUnique: (args: { where: { id: string } }) => Promise<FakePartyListCandidate | null>;
    findMany: (args: { where: { listId: string } }) => Promise<FakePartyListCandidate[]>;
    create: (args: { data: Partial<FakePartyListCandidate> }) => Promise<FakePartyListCandidate>;
    update: (args: { where: { id: string }; data: Partial<FakePartyListCandidate> }) => Promise<FakePartyListCandidate>;
    count: (args: { where: { listId: string } }) => Promise<number>;
  };
  accessCode: {
    findFirst: (args: { where: { electionId: string; codeHash: string } }) => Promise<FakeAccessCode | null>;
    findUnique: (args: {
      where: { id?: string; codeHash?: string };
      include?: { election?: { select: { title?: true; createdById?: true } } };
    }) => Promise<(FakeAccessCode & { election?: { title: string; createdById: string } }) | null>;
    create: (args: { data: Partial<FakeAccessCode> }) => Promise<FakeAccessCode>;
    createMany: (args: { data: Partial<FakeAccessCode>[] }) => Promise<{ count: number }>;
    update: (args: { where: { id: string }; data: Partial<FakeAccessCode> }) => Promise<FakeAccessCode>;
    updateMany: (args: {
      where: { id: string; active?: boolean; useCount?: { lt?: number; gte?: number } };
      data: { active?: boolean; useCount?: { increment: number } };
    }) => Promise<{ count: number }>;
    deleteMany: (args: { where: { electionId: string } }) => Promise<{ count: number }>;
  };
  voterSession: {
    findUnique: (args: { where: { id: string } }) => Promise<FakeVoterSession | null>;
    findFirst: (args: {
      where: { accessCodeId: string; ballotSubmitted: boolean };
      include?: { ballot?: { select: { id?: true; submittedAt: true } } };
    }) => Promise<(FakeVoterSession & { ballot?: { id: string; submittedAt: Date } | null }) | null>;
    create: (args: { data: Partial<FakeVoterSession> }) => Promise<FakeVoterSession>;
    update: (args: { where: { id: string }; data: Partial<FakeVoterSession> }) => Promise<FakeVoterSession>;
    deleteMany: (args: { where: { electionId: string } }) => Promise<{ count: number }>;
  };
  ballot: {
    findUnique: (args: { where: { id: string } }) => Promise<FakeBallot | null>;
    findMany: (args: {
      where: { electionId: string };
      orderBy?: { submittedAt: "asc" | "desc" };
    }) => Promise<FakeBallot[]>;
    create: (args: { data: Partial<FakeBallot> }) => Promise<FakeBallot>;
    delete: (args: { where: { id: string } }) => Promise<FakeBallot>;
    deleteMany: (args: { where: { electionId: string } }) => Promise<{ count: number }>;
  };
  auditLog: {
    create: (args: { data: Partial<FakeAuditLog> }) => Promise<FakeAuditLog>;
    findMany: (args: {
      where?: { targetType?: string; targetId?: string; action?: string; actorId?: string; createdAt?: { gte?: Date } };
      orderBy?: { createdAt: "asc" | "desc" };
    }) => Promise<FakeAuditLog[]>;
    count: (args: {
      where?: { targetType?: string; targetId?: string; action?: string; actorId?: string; createdAt?: { gte?: Date } };
    }) => Promise<number>;
  };
  $transaction<T>(fnOrArray: ((tx: FakePrismaClient) => Promise<T>) | Promise<unknown>[]): Promise<T>;
}

export function createFakePrisma(): FakePrismaClient {
  const elections: FakeElection[] = [];
  const candidates: FakeCandidate[] = [];
  const partyLists: FakePartyList[] = [];
  const partyListCandidates: FakePartyListCandidate[] = [];
  const accessCodes: FakeAccessCode[] = [];
  const voterSessions: FakeVoterSession[] = [];
  const ballots: FakeBallot[] = [];
  const auditLogs: FakeAuditLog[] = [];
  const admins: FakeAdmin[] = [];
  const platformSettings: FakePlatformSettings[] = [];
  let idCounter = 0;
  const nextId = () => `id_${++idCounter}`;

  const fake: FakePrismaClient = {
    _data: { elections, candidates, partyLists, partyListCandidates, accessCodes, voterSessions, ballots, auditLogs, admins, platformSettings },

    admin: {
      findUnique: async ({ where }: { where: { id?: string; email?: string } }) =>
        admins.find((a) => (where.id !== undefined && a.id === where.id) || (where.email !== undefined && a.email === where.email)) ?? null,
      findMany: async (args?: { orderBy?: { createdAt: "asc" | "desc" } }) => {
        const rows = admins.slice();
        if (args?.orderBy?.createdAt) {
          const dir = args.orderBy.createdAt === "asc" ? 1 : -1;
          rows.sort((a, b) => dir * ((a.createdAt ?? new Date(0)).getTime() - (b.createdAt ?? new Date(0)).getTime()));
        }
        return rows;
      },
      create: async ({ data }: { data: Partial<FakeAdmin> }) => {
        const row = { id: nextId(), role: "ACCOUNT_ADMIN", createdAt: new Date(), ...data } as FakeAdmin;
        admins.push(row);
        return row;
      },
    },

    platformSettings: {
      findFirst: async () => platformSettings[0] ?? null,
      create: async ({ data }: { data: Partial<FakePlatformSettings> }) => {
        const row = { id: nextId(), ballotQuotaLimit: 5, ballotQuotaPeriodDays: 30, ...data } as FakePlatformSettings;
        platformSettings.push(row);
        return row;
      },
      update: async ({ where, data }: { where: { id: string }; data: Partial<FakePlatformSettings> }) => {
        const row = platformSettings.find((p) => p.id === where.id);
        if (!row) throw new Error("platformSettings not found");
        Object.assign(row, data);
        return row;
      },
    },

    election: {
      findUnique: async ({
        where,
        include,
      }: {
        where: { id: string };
        include?: {
          candidates?: { orderBy?: { sortOrder: "asc" } };
          partyLists?: { orderBy?: { sortOrder: "asc" }; include?: { candidates?: { orderBy?: { rank: "asc" } } } };
        };
      }) => {
        const row = elections.find((e) => e.id === where.id);
        if (!row) return null;
        const result: FakeElection & { candidates?: FakeCandidate[]; partyLists?: FakePartyListWithCandidates[] } = { ...row };
        if (include?.candidates) {
          result.candidates = candidates
            .filter((c) => c.electionId === row.id)
            .slice()
            .sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0));
        }
        if (include?.partyLists) {
          result.partyLists = partyLists
            .filter((l) => l.electionId === row.id)
            .slice()
            .sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0))
            .map((l) => ({
              ...l,
              ...(include.partyLists?.include?.candidates
                ? {
                    candidates: partyListCandidates
                      .filter((c) => c.listId === l.id)
                      .slice()
                      .sort((a, b) => a.rank - b.rank),
                  }
                : {}),
            }));
        }
        return result;
      },
      findMany: async (args?: {
        where?: { id?: { in: string[] }; createdById?: string };
        orderBy?: { createdAt: "asc" | "desc" };
        include?: { createdBy?: { select?: { email?: true } } };
      }) => {
        let rows = elections.slice();
        if (args?.where?.id) rows = rows.filter((e) => args.where!.id!.in.includes(e.id));
        if (args?.where?.createdById !== undefined) rows = rows.filter((e) => e.createdById === args.where!.createdById);
        if (args?.orderBy?.createdAt) {
          const dir = args.orderBy.createdAt === "asc" ? 1 : -1;
          rows.sort((a, b) => dir * ((a.createdAt ?? new Date(0)).getTime() - (b.createdAt ?? new Date(0)).getTime()));
        }
        if (args?.include?.createdBy) {
          return rows.map((e) => ({ ...e, createdBy: { email: admins.find((a) => a.id === e.createdById)?.email ?? "" } }));
        }
        return rows;
      },
      create: async ({ data }: { data: Partial<FakeElection> }) => {
        const row = {
          id: nextId(),
          title: "Untitled",
          status: "DRAFT",
          votingSystem: "STV",
          ...data,
        } as FakeElection;
        elections.push(row);
        return row;
      },
      update: async ({ where, data }: { where: { id: string }; data: Partial<FakeElection> }) => {
        const row = elections.find((e) => e.id === where.id);
        if (!row) throw new Error("election not found");
        Object.assign(row, data);
        return row;
      },
      delete: async ({ where }: { where: { id: string } }) => {
        const idx = elections.findIndex((e) => e.id === where.id);
        if (idx === -1) throw new Error("election not found");
        const [row] = elections.splice(idx, 1);
        return row;
      },
    },

    candidate: {
      findUnique: async ({ where }: { where: { id: string } }) => candidates.find((c) => c.id === where.id) ?? null,
      findMany: async ({ where }: { where: { electionId: string } }) =>
        candidates.filter((c) => c.electionId === where.electionId),
      create: async ({ data }: { data: Partial<FakeCandidate> }) => {
        const row = { id: nextId(), sortOrder: 0, party: null, ...data } as FakeCandidate;
        candidates.push(row);
        return row;
      },
      update: async ({ where, data }: { where: { id: string }; data: Partial<FakeCandidate> }) => {
        const row = candidates.find((c) => c.id === where.id);
        if (!row) throw new Error("candidate not found");
        Object.assign(row, data);
        return row;
      },
      count: async ({ where }: { where: { electionId: string } }) =>
        candidates.filter((c) => c.electionId === where.electionId).length,
      deleteMany: async ({ where }: { where: { electionId: string } }) => {
        const before = candidates.length;
        const remaining = candidates.filter((c) => c.electionId !== where.electionId);
        candidates.length = 0;
        candidates.push(...remaining);
        return { count: before - candidates.length };
      },
    },

    partyList: {
      findUnique: async ({
        where,
        include,
      }: {
        where: { id: string };
        include?: { candidates?: { orderBy?: { rank: "asc" } } };
      }) => {
        const row = partyLists.find((l) => l.id === where.id);
        if (!row) return null;
        if (include?.candidates) {
          return {
            ...row,
            candidates: partyListCandidates
              .filter((c) => c.listId === row.id)
              .slice()
              .sort((a, b) => a.rank - b.rank),
          };
        }
        return row;
      },
      findMany: async ({ where }: { where: { electionId: string } }) =>
        partyLists.filter((l) => l.electionId === where.electionId),
      create: async ({ data }: { data: Partial<FakePartyList> }) => {
        const row = { id: nextId(), sortOrder: 0, ...data } as FakePartyList;
        partyLists.push(row);
        return row;
      },
      update: async ({ where, data }: { where: { id: string }; data: Partial<FakePartyList> }) => {
        const row = partyLists.find((l) => l.id === where.id);
        if (!row) throw new Error("partyList not found");
        Object.assign(row, data);
        return row;
      },
      count: async ({ where }: { where: { electionId: string } }) =>
        partyLists.filter((l) => l.electionId === where.electionId).length,
      deleteMany: async ({ where }: { where: { electionId: string } }) => {
        const before = partyLists.length;
        const remaining = partyLists.filter((l) => l.electionId !== where.electionId);
        const removedIds = new Set(partyLists.filter((l) => l.electionId === where.electionId).map((l) => l.id));
        partyLists.length = 0;
        partyLists.push(...remaining);
        const remainingCandidates = partyListCandidates.filter((c) => !removedIds.has(c.listId));
        partyListCandidates.length = 0;
        partyListCandidates.push(...remainingCandidates);
        return { count: before - partyLists.length };
      },
    },

    partyListCandidate: {
      findUnique: async ({ where }: { where: { id: string } }) => partyListCandidates.find((c) => c.id === where.id) ?? null,
      findMany: async ({ where }: { where: { listId: string } }) =>
        partyListCandidates.filter((c) => c.listId === where.listId),
      create: async ({ data }: { data: Partial<FakePartyListCandidate> }) => {
        const row = { id: nextId(), ...data } as FakePartyListCandidate;
        partyListCandidates.push(row);
        return row;
      },
      update: async ({ where, data }: { where: { id: string }; data: Partial<FakePartyListCandidate> }) => {
        const row = partyListCandidates.find((c) => c.id === where.id);
        if (!row) throw new Error("partyListCandidate not found");
        Object.assign(row, data);
        return row;
      },
      count: async ({ where }: { where: { listId: string } }) =>
        partyListCandidates.filter((c) => c.listId === where.listId).length,
    },

    accessCode: {
      // Returns a copy, as a real query does: later writes must not change what a caller already read.
      findFirst: async ({ where }: { where: { electionId: string; codeHash: string } }) => {
        const row = accessCodes.find((c) => c.electionId === where.electionId && c.codeHash === where.codeHash);
        return row ? { ...row } : null;
      },
      findUnique: async ({
        where,
        include,
      }: {
        where: { id?: string; codeHash?: string };
        include?: { election?: { select: { title?: true; createdById?: true } } };
      }) => {
        const row = accessCodes.find(
          (c) => (where.id !== undefined && c.id === where.id) || (where.codeHash !== undefined && c.codeHash === where.codeHash)
        );
        if (!row) return null;
        if (include?.election) {
          const election = elections.find((e) => e.id === row.electionId);
          return { ...row, election: { title: election?.title ?? "", createdById: election?.createdById ?? "" } };
        }
        return row;
      },
      create: async ({ data }: { data: Partial<FakeAccessCode> }) => {
        const row = {
          id: nextId(),
          label: null,
          useCount: 0,
          active: true,
          maxUses: null,
          expiresAt: null,
          createdAt: new Date(),
          ...data,
        } as FakeAccessCode;
        accessCodes.push(row);
        return row;
      },
      createMany: async ({ data }: { data: Partial<FakeAccessCode>[] }) => {
        for (const d of data) {
          accessCodes.push({
            id: nextId(),
            label: null,
            useCount: 0,
            active: true,
            maxUses: null,
            expiresAt: null,
            createdAt: new Date(),
            ...d,
          } as FakeAccessCode);
        }
        return { count: data.length };
      },
      update: async ({ where, data }: { where: { id: string }; data: Partial<FakeAccessCode> }) => {
        const row = accessCodes.find((c) => c.id === where.id);
        if (!row) throw new Error("accessCode not found");
        Object.assign(row, data);
        return row;
      },
      updateMany: async ({
        where,
        data,
      }: {
        where: { id: string; active?: boolean; useCount?: { lt?: number; gte?: number } };
        data: { active?: boolean; useCount?: { increment: number } };
      }) => {
        const matches = accessCodes.filter(
          (c) =>
            c.id === where.id &&
            (where.active === undefined || c.active === where.active) &&
            (where.useCount?.lt === undefined || c.useCount < where.useCount.lt) &&
            (where.useCount?.gte === undefined || c.useCount >= where.useCount.gte)
        );
        for (const row of matches) {
          if (data.active !== undefined) row.active = data.active;
          if (data.useCount) row.useCount += data.useCount.increment;
        }
        return { count: matches.length };
      },
      deleteMany: async ({ where }: { where: { electionId: string } }) => {
        const before = accessCodes.length;
        const remaining = accessCodes.filter((c) => c.electionId !== where.electionId);
        accessCodes.length = 0;
        accessCodes.push(...remaining);
        return { count: before - accessCodes.length };
      },
    },

    voterSession: {
      findUnique: async ({ where }: { where: { id: string } }) =>
        voterSessions.find((v) => v.id === where.id) ?? null,
      findFirst: async ({
        where,
        include,
      }: {
        where: { accessCodeId: string; ballotSubmitted: boolean };
        include?: { ballot?: { select: { id?: true; submittedAt: true } } };
      }) => {
        const row = voterSessions.find(
          (v) => v.accessCodeId === where.accessCodeId && v.ballotSubmitted === where.ballotSubmitted
        );
        if (!row) return null;
        if (include?.ballot) {
          const ballot = ballots.find((b) => b.voterSessionId === row.id);
          return { ...row, ballot: ballot ? { id: ballot.id, submittedAt: ballot.submittedAt } : null };
        }
        return row;
      },
      create: async ({ data }: { data: Partial<FakeVoterSession> }) => {
        const row = {
          id: nextId(),
          ballotSubmitted: false,
          revoked: false,
          createdAt: new Date(),
          ...data,
        } as FakeVoterSession;
        voterSessions.push(row);
        return row;
      },
      update: async ({ where, data }: { where: { id: string }; data: Partial<FakeVoterSession> }) => {
        const row = voterSessions.find((v) => v.id === where.id);
        if (!row) throw new Error("voterSession not found");
        Object.assign(row, data);
        return row;
      },
      deleteMany: async ({ where }: { where: { electionId: string } }) => {
        const before = voterSessions.length;
        const remaining = voterSessions.filter((v) => v.electionId !== where.electionId);
        voterSessions.length = 0;
        voterSessions.push(...remaining);
        return { count: before - voterSessions.length };
      },
    },

    ballot: {
      findUnique: async ({ where }: { where: { id: string } }) => ballots.find((b) => b.id === where.id) ?? null,
      findMany: async ({
        where,
        orderBy,
      }: {
        where: { electionId: string };
        orderBy?: { submittedAt: "asc" | "desc" };
      }) => {
        const rows = ballots.filter((b) => b.electionId === where.electionId).slice();
        if (orderBy?.submittedAt) {
          const dir = orderBy.submittedAt === "asc" ? 1 : -1;
          rows.sort((a, b) => dir * (a.submittedAt.getTime() - b.submittedAt.getTime()));
        }
        return rows;
      },
      create: async ({ data }: { data: Partial<FakeBallot> }) => {
        const row = { id: nextId(), submittedAt: new Date(), ...data } as FakeBallot;
        ballots.push(row);
        return row;
      },
      delete: async ({ where }: { where: { id: string } }) => {
        const idx = ballots.findIndex((b) => b.id === where.id);
        if (idx === -1) throw new Error("ballot not found");
        const [row] = ballots.splice(idx, 1);
        return row;
      },
      deleteMany: async ({ where }: { where: { electionId: string } }) => {
        const before = ballots.length;
        const remaining = ballots.filter((b) => b.electionId !== where.electionId);
        ballots.length = 0;
        ballots.push(...remaining);
        return { count: before - ballots.length };
      },
    },

    auditLog: {
      create: async ({ data }: { data: Partial<FakeAuditLog> }) => {
        const row = {
          id: nextId(),
          actorType: "system",
          actorId: null,
          targetType: null,
          targetId: null,
          metadata: null,
          createdAt: new Date(),
          ...data,
        } as FakeAuditLog;
        auditLogs.push(row);
        return row;
      },
      findMany: async ({
        where,
        orderBy,
      }: {
        where?: { targetType?: string; targetId?: string; action?: string; actorId?: string; createdAt?: { gte?: Date } };
        orderBy?: { createdAt: "asc" | "desc" };
      }) => {
        let rows = filterAuditLogs(auditLogs, where);
        if (orderBy?.createdAt) {
          const dir = orderBy.createdAt === "asc" ? 1 : -1;
          rows.sort((a, b) => dir * (a.createdAt.getTime() - b.createdAt.getTime()));
        }
        return rows;
      },
      count: async ({
        where,
      }: {
        where?: { targetType?: string; targetId?: string; action?: string; actorId?: string; createdAt?: { gte?: Date } };
      }) => filterAuditLogs(auditLogs, where).length,
    },

    async $transaction<T>(fnOrArray: ((tx: FakePrismaClient) => Promise<T>) | Promise<unknown>[]): Promise<T> {
      if (Array.isArray(fnOrArray)) {
        return Promise.all(fnOrArray) as unknown as T;
      }
      return fnOrArray(fake);
    },
  };

  return fake;
}
