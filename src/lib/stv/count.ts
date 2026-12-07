// Pure STV counting engine: Droop quota + Inclusive Gregory Method for
// surplus transfer. No imports from auth, db, or Next.js -- this module
// only knows about candidates, ballots, and arithmetic, so it can be
// unit tested and reused independently of how ballots were collected.

export interface StvCandidateInput {
  id: string;
  name: string;
  party?: string | null;
}

export interface StvBallotInput {
  ranking: string[];
}

export interface StvTally {
  id: string;
  name: string;
  party?: string | null;
  votes: number;
  status: "hopeful" | "elected" | "eliminated";
}

/**
 * Recorded when two or more candidates were level for the lowest vote and an
 * elimination had to be decided between them. Stage 1: fewest first-preference
 * votes. Stage 2: fewest votes at the most recent earlier round where they
 * differed. "unresolved" means neither stage separated them -- the count falls
 * back to candidate-list order purely so it can continue, and the tie should
 * be settled by lot.
 */
export interface StvTieBreak {
  tiedIds: string[];
  method: "first-preference" | "previous-round" | "unresolved";
  /** For "previous-round": the earlier round number whose tallies decided it. */
  decidedInRound?: number;
}

export interface StvRound {
  number: number;
  action: "elect" | "eliminate" | "elect-remaining";
  quota: number;
  tallies: StvTally[];
  note: string;
  tieBreak?: StvTieBreak;
  /** Ballots that exhausted (ran out of preferences) newly, during this specific round only. */
  exhausted: number;
  /** Running total of exhausted ballots across every round up to and including this one. */
  cumulativeExhausted: number;
  electedId?: string;
  electedIds?: string[];
  eliminatedId?: string;
  surplus?: number;
  transferValue?: number;
  /**
   * Votes transferred to each candidate as a direct result of THIS round's
   * elect/eliminate action, keyed by candidate id -- observed by comparing
   * the following round's ballot assignments to this round's. Always empty
   * on the round that ends the count (there is no following round to
   * observe a transfer in) and on round 1 (nothing precedes it).
   */
  transfersIn: Record<string, number>;
  /** Votes that became exhausted specifically because of this round's action (equal to the following round's `exhausted`, but kept here too so each round is self-describing). */
  transferExhausted: number;
}

export interface StvResult {
  quota: number;
  totalValidVotes: number;
  seats: number;
  rounds: StvRound[];
  winners: StvCandidateInput[];
}

export class StvValidationError extends Error {}

interface WorkBallot {
  ranking: string[];
  value: number;
  pointer: number;
  currentCandidate: string | null;
  active: boolean;
}

export function runSTV(
  candidates: StvCandidateInput[],
  seats: number,
  ballotsInput: StvBallotInput[]
): StvResult {
  if (candidates.length < 2) {
    throw new StvValidationError("At least 2 candidates are required.");
  }
  if (!Number.isInteger(seats) || seats < 1) {
    throw new StvValidationError("Seats must be a positive integer.");
  }
  if (seats >= candidates.length) {
    throw new StvValidationError("Seats must be fewer than the number of candidates.");
  }

  const ballots = ballotsInput.filter((b) => b.ranking.length > 0);
  if (ballots.length === 0) {
    throw new StvValidationError("No ballots have been cast.");
  }

  const totalValidVotes = ballots.length;
  const quota = Math.floor(totalValidVotes / (seats + 1)) + 1;

  const firstPreferences: Record<string, number> = {};
  candidates.forEach((c) => {
    firstPreferences[c.id] = 0;
  });
  ballots.forEach((b) => {
    if (b.ranking[0] in firstPreferences) firstPreferences[b.ranking[0]]++;
  });

  const status: Record<string, "hopeful" | "elected" | "eliminated"> = {};
  candidates.forEach((c) => {
    status[c.id] = "hopeful";
  });

  const work: WorkBallot[] = ballots.map((b) => ({
    ranking: b.ranking.slice(),
    value: 1,
    pointer: 0,
    currentCandidate: null,
    active: true,
  }));

  function assign(): { votes: Record<string, number>; exhausted: number } {
    const votes: Record<string, number> = {};
    candidates.forEach((c) => {
      votes[c.id] = 0;
    });
    let exhausted = 0;

    for (const b of work) {
      if (!b.active) continue;
      while (b.pointer < b.ranking.length) {
        const cid = b.ranking[b.pointer];
        if (status[cid] === "hopeful") {
          votes[cid] += b.value;
          b.currentCandidate = cid;
          break;
        }
        b.pointer++;
      }
      if (b.pointer >= b.ranking.length) {
        b.active = false;
        b.currentCandidate = null;
        exhausted += b.value;
      }
    }

    return { votes, exhausted };
  }

  const rounds: StvRound[] = [];
  const winners: StvCandidateInput[] = [];
  let seatsFilled = 0;
  let roundNum = 0;
  let cumulativeExhausted = 0;
  const maxRounds = candidates.length * 3 + 10;

  while (seatsFilled < seats && roundNum < maxRounds) {
    roundNum++;

    // Snapshot each ballot's attribution as it stood BEFORE this round's
    // assign() call, so any change caused by it can be attributed back to
    // whatever was elected/eliminated in the previous round.
    const previousAttribution = work.map((b) => (b.active ? b.currentCandidate : undefined));

    const { votes, exhausted } = assign();
    cumulativeExhausted += exhausted;

    if (rounds.length > 0) {
      const previousRound = rounds[rounds.length - 1];
      work.forEach((b, i) => {
        const prev = previousAttribution[i];
        // undefined = already exhausted before this round, or round 1 (no
        // prior attribution) -- neither can be a "new" transfer.
        if (prev === undefined || prev === null) return;
        const now = b.active ? b.currentCandidate : null;
        if (now === prev) return; // unaffected by the previous round's action
        if (now === null) {
          previousRound.transferExhausted += b.value;
        } else {
          previousRound.transfersIn[now] = (previousRound.transfersIn[now] ?? 0) + b.value;
        }
      });
    }
    const hopefulIds = candidates.filter((c) => status[c.id] === "hopeful").map((c) => c.id);
    const remainingSeats = seats - seatsFilled;

    const tallies: StvTally[] = candidates.map((c) => ({
      id: c.id,
      name: c.name,
      party: c.party ?? null,
      votes: votes[c.id] ?? 0,
      status: status[c.id],
    }));

    if (hopefulIds.length > 0 && hopefulIds.length <= remainingSeats) {
      hopefulIds.forEach((cid) => {
        status[cid] = "elected";
        const candidate = candidates.find((c) => c.id === cid);
        if (candidate) winners.push(candidate);
        seatsFilled++;
      });
      rounds.push({
        number: roundNum,
        action: "elect-remaining",
        quota,
        tallies,
        exhausted,
        cumulativeExhausted,
        transfersIn: {},
        transferExhausted: 0,
        electedIds: hopefulIds.slice(),
        note:
          `Only ${hopefulIds.length} hopeful candidate(s) remain for ${remainingSeats} open seat(s), so ` +
          `${hopefulIds.length === 1 ? "they are" : "all of them are"} declared elected without needing to reach the quota.`,
      });
      break;
    }

    const meetsQuota = hopefulIds.filter((cid) => (votes[cid] ?? 0) >= quota);

    if (meetsQuota.length > 0) {
      meetsQuota.sort((a, b) => (votes[b] ?? 0) - (votes[a] ?? 0));
      const highestVote = votes[meetsQuota[0]] ?? 0;
      const tiedHighest = meetsQuota.filter((cid) => Math.abs((votes[cid] ?? 0) - highestVote) < TIE_EPSILON);
      let electId = meetsQuota[0];
      let electTieBreak: (StvTieBreak & { chosenId: string }) | undefined;
      if (tiedHighest.length > 1) {
        electTieBreak = breakTie(tiedHighest, "highest", firstPreferences, rounds);
        electId = electTieBreak.chosenId;
      }
      const total = votes[electId] ?? 0;
      const surplus = total - quota;
      status[electId] = "elected";
      const electedCandidate = candidates.find((c) => c.id === electId);
      if (electedCandidate) winners.push(electedCandidate);
      seatsFilled++;

      let transferValue: number | undefined;
      if (surplus > 1e-9 && seatsFilled < seats) {
        const factor = surplus / total;
        work.forEach((b) => {
          if (b.active && b.currentCandidate === electId) {
            b.value *= factor;
          }
        });
        transferValue = factor;
      }

      rounds.push({
        number: roundNum,
        action: "elect",
        quota,
        tallies,
        exhausted,
        cumulativeExhausted,
        transfersIn: {},
        transferExhausted: 0,
        electedId: electId,
        surplus,
        transferValue,
        ...(electTieBreak
          ? { tieBreak: { tiedIds: electTieBreak.tiedIds, method: electTieBreak.method, decidedInRound: electTieBreak.decidedInRound } }
          : {}),
        note:
          buildElectNote(electedCandidate?.name ?? electId, total, quota, surplus, transferValue) +
          (electTieBreak
            ? describeTie(
                electTieBreak,
                "highest",
                highestVote,
                electedCandidate?.name ?? electId,
                firstPreferences[electId],
                (cid) => candidates.find((c) => c.id === cid)?.name ?? cid
              )
            : ""),
      });
      continue;
    }

    const lowestVote = Math.min(...hopefulIds.map((cid) => votes[cid] ?? 0));
    const tiedLowest = hopefulIds.filter((cid) => Math.abs((votes[cid] ?? 0) - lowestVote) < TIE_EPSILON);
    let elimId = tiedLowest[0];
    let tieBreak: (StvTieBreak & { chosenId: string }) | undefined;
    if (tiedLowest.length > 1) {
      tieBreak = breakTie(tiedLowest, "lowest", firstPreferences, rounds);
      elimId = tieBreak.chosenId;
    }
    status[elimId] = "eliminated";
    const elimCandidate = candidates.find((c) => c.id === elimId);
    const nameOf = (cid: string) => candidates.find((c) => c.id === cid)?.name ?? cid;
    const elimName = elimCandidate?.name ?? elimId;

    const tieNote = tieBreak ? describeTie(tieBreak, "lowest", lowestVote, elimName, firstPreferences[elimId], nameOf) : "";

    rounds.push({
      number: roundNum,
      action: "eliminate",
      quota,
      tallies,
      exhausted,
      cumulativeExhausted,
      transfersIn: {},
      transferExhausted: 0,
      eliminatedId: elimId,
      ...(tieBreak ? { tieBreak: { tiedIds: tieBreak.tiedIds, method: tieBreak.method, decidedInRound: tieBreak.decidedInRound } } : {}),
      note:
        `${elimName} has the fewest votes (${fmt(votes[elimId] ?? 0)}) and no candidate has ` +
        `reached the quota, so ${elimName} is eliminated.${tieNote} Their votes transfer to next preferences at unchanged value.`,
    });
  }

  return { quota, totalValidVotes, seats, rounds, winners };
}

const TIE_EPSILON = 1e-9;

type TieDirection = "lowest" | "highest";

function narrowBy(ids: string[], valueOf: (id: string) => number, direction: TieDirection): string[] {
  const values = ids.map(valueOf);
  const target = direction === "lowest" ? Math.min(...values) : Math.max(...values);
  return ids.filter((id) => Math.abs(valueOf(id) - target) < TIE_EPSILON);
}

/**
 * Two-stage tie-break between candidates level on the same vote, used both
 * for which of several equally-lowest candidates is eliminated ("lowest":
 * fewest first-preference votes, then fewest votes at the most recent earlier
 * round where they differed) and for which of several equally-highest
 * candidates reaching the quota is elected first ("highest": the mirror
 * image). If neither stage separates them the first in candidate-list order
 * is chosen, flagged as "unresolved" so the result can say a manual draw is
 * needed.
 */
function breakTie(
  tiedIds: string[],
  direction: TieDirection,
  firstPreferences: Record<string, number>,
  previousRounds: StvRound[]
): StvTieBreak & { chosenId: string } {
  let pool = narrowBy(tiedIds, (id) => firstPreferences[id] ?? 0, direction);
  if (pool.length === 1) {
    return { tiedIds, method: "first-preference", chosenId: pool[0] };
  }

  let decidedInRound: number | undefined;
  for (let i = previousRounds.length - 1; i >= 0 && pool.length > 1; i--) {
    const tallies = previousRounds[i].tallies;
    const narrowed = narrowBy(pool, (id) => tallies.find((t) => t.id === id)?.votes ?? 0, direction);
    if (narrowed.length < pool.length) {
      pool = narrowed;
      decidedInRound = previousRounds[i].number;
    }
  }
  if (pool.length === 1) {
    return { tiedIds, method: "previous-round", decidedInRound, chosenId: pool[0] };
  }

  return { tiedIds, method: "unresolved", chosenId: pool[0] };
}

/** The sentence appended to a round's note explaining how a tie was settled. */
function describeTie(
  tieBreak: StvTieBreak & { chosenId: string },
  direction: TieDirection,
  tiedVote: number,
  chosenName: string,
  chosenFirstPreferences: number,
  nameOf: (id: string) => string
): string {
  const tiedNames = tieBreak.tiedIds.map(nameOf).join(", ");
  const extreme = direction === "lowest" ? "fewest" : "most";
  const outcome = direction === "lowest" ? "eliminated" : "elected first";

  if (tieBreak.method === "first-preference") {
    return (
      ` ${tiedNames} were tied on ${fmt(tiedVote)} votes; ${chosenName} is ${outcome} as the tied candidate ` +
      `with the ${extreme} first-preference votes (${chosenFirstPreferences}).`
    );
  }
  if (tieBreak.method === "previous-round") {
    return (
      ` ${tiedNames} were tied on ${fmt(tiedVote)} votes and on first-preference votes; ${chosenName} is ${outcome} ` +
      `as having the ${extreme} votes at the most recent earlier round where they differed (round ${tieBreak.decidedInRound}).`
    );
  }
  return (
    ` ${tiedNames} were tied on ${fmt(tiedVote)} votes and could not be separated by first-preference votes or ` +
    `by any earlier round. This tie should be settled by lot; ${chosenName} is ${outcome} here only because they ` +
    `come first in the candidate list.`
  );
}

function fmt(n: number): string {
  return (Math.round(n * 10000) / 10000).toString();
}

function buildElectNote(name: string, total: number, quota: number, surplus: number, transferValue?: number): string {
  let s = `${name} reaches the quota with ${fmt(total)} vote(s) (quota = ${quota}) and is elected.`;
  if (surplus > 1e-9) {
    s +=
      transferValue !== undefined
        ? ` Their surplus of ${fmt(surplus)} vote(s) is transferred to next preferences at a value of ${fmt(transferValue)} per ballot.`
        : ` Their surplus of ${fmt(surplus)} vote(s) is not transferred because all seats are now filled.`;
  } else {
    s += " There is no surplus to transfer.";
  }
  return s;
}
