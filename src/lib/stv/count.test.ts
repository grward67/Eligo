import { describe, it, expect } from "vitest";
import { runSTV, StvValidationError } from "./count";

describe("runSTV", () => {
  it("elects by quota with surplus transfer, then eliminates down to the remaining seat", () => {
    // Same 4-candidate / 2-seat / 10-ballot scenario verified by hand and
    // against the original vanilla-JS implementation:
    // quota = floor(10/3)+1 = 4; Alice elected round 1 with surplus 1
    // (transfer value 0.2); Carol then Bob eliminated; Dave takes the
    // final seat by the "remaining seats == remaining hopefuls" shortcut.
    const candidates = [
      { id: "A", name: "Alice" },
      { id: "B", name: "Bob" },
      { id: "C", name: "Carol" },
      { id: "D", name: "Dave" },
    ];
    const rankings = [
      ["A", "B"],
      ["A", "C"],
      ["A", "D"],
      ["A", "B"],
      ["A", "C"],
      ["B", "C"],
      ["B", "D"],
      ["C", "D"],
      ["D", "A"],
      ["D", "B"],
    ];

    const result = runSTV(
      candidates,
      2,
      rankings.map((ranking) => ({ ranking }))
    );

    expect(result.quota).toBe(4);
    expect(result.totalValidVotes).toBe(10);
    expect(result.winners.map((w) => w.id)).toEqual(["A", "D"]);

    expect(result.rounds[0].action).toBe("elect");
    expect(result.rounds[0].electedId).toBe("A");
    expect(result.rounds[0].surplus).toBeCloseTo(1);
    expect(result.rounds[0].transferValue).toBeCloseTo(0.2);

    const eliminated = result.rounds.filter((r) => r.action === "eliminate").map((r) => r.eliminatedId);
    expect(eliminated).toEqual(["C", "B"]);

    expect(result.rounds.at(-1)?.action).toBe("elect-remaining");
    expect(result.rounds.at(-1)?.electedIds).toEqual(["D"]);

    // exhausted: newly-exhausted-this-round; cumulativeExhausted: running
    // total. Nothing exhausts until Carol's eliminated ballots (b2, b5:
    // [A,C], value 0.2 each after A's surplus transfer) run out of
    // preferences in round 3 (0.2+0.2=0.4). Round 4 adds Bob's eliminated
    // ballots that also have nowhere left to go: b6 [B,C] (both eliminated,
    // value 1) plus b1/b4 [A,B] (value 0.2 each after transfer) = 1.4.
    expect(result.rounds.map((r) => r.exhausted)).toEqual([0, 0, 0.4, 1.4]);
    expect(result.rounds.map((r) => r.cumulativeExhausted)).toEqual([0, 0, 0.4, 1.8]);

    // Conservation check: every one of the 10 ballots is accounted for by
    // either a winner's final tally or exhaustion. Alice's tally freezes at
    // the moment she's elected (her surplus already transferred out by
    // then), so use the surplus-round tally rather than the final round's
    // (where she shows 0, as elected candidates always do afterward).
    const aliceTally = result.rounds[0].tallies.find((t) => t.id === "A")!.votes;
    const daveTally = result.rounds.at(-1)!.tallies.find((t) => t.id === "D")!.votes;
    const finalExhausted = result.rounds.at(-1)!.cumulativeExhausted;
    expect(aliceTally + daveTally + finalExhausted).toBeCloseTo(10);

    // Per-round transfer breakdown, hand-traced ballot by ballot:
    // Round 1 (elect Alice, surplus 1): her 5 ballots (each now worth 0.2)
    // land on b1->B, b2->C, b3->D, b4->B, b5->C -> B and C each get two
    // (0.4), D gets one (0.2). Total transferred = 1.0 = the surplus.
    expect(result.rounds[0].transfersIn).toEqual({ B: 0.4, C: 0.4, D: 0.2 });
    expect(result.rounds[0].transferExhausted).toBeCloseTo(0);

    // Round 2 (eliminate Carol, 1.4): b8 [C,D] transfers its full value (1)
    // to D; b2/b5 [A,C] have no further preference and exhaust (0.2 each).
    // 1 + 0.4 = 1.4, matching Carol's round-2 total exactly.
    expect(result.rounds[1].transfersIn).toEqual({ D: 1 });
    expect(result.rounds[1].transferExhausted).toBeCloseTo(0.4);

    // Round 3 (eliminate Bob, 2.4): b7 [B,D] transfers its value (1) to D;
    // b1/b4 [A,B] (0.2 each) and b6 [B,C] (1, since C is also already
    // eliminated) all have nowhere left to go and exhaust. 1 + 1.4 = 2.4,
    // matching Bob's round-3 total exactly.
    expect(result.rounds[2].transfersIn).toEqual({ D: 1 });
    expect(result.rounds[2].transferExhausted).toBeCloseTo(1.4);

    // Round 4 ends the count -- nothing follows it to observe a transfer in.
    expect(result.rounds[3].transfersIn).toEqual({});
    expect(result.rounds[3].transferExhausted).toBe(0);

    // Each round's transferExhausted must equal the next round's exhausted.
    for (let i = 0; i < result.rounds.length - 1; i++) {
      expect(result.rounds[i].transferExhausted).toBeCloseTo(result.rounds[i + 1].exhausted);
    }
  });

  it("ignores ballots with an empty ranking when computing the quota", () => {
    const candidates = [
      { id: "A", name: "Alice" },
      { id: "B", name: "Bob" },
      { id: "C", name: "Carol" },
    ];
    const result = runSTV(candidates, 1, [
      { ranking: ["A"] },
      { ranking: ["A"] },
      { ranking: [] },
    ]);
    expect(result.totalValidVotes).toBe(2);
  });

  it("throws when fewer than 2 candidates are supplied", () => {
    expect(() => runSTV([{ id: "A", name: "Alice" }], 1, [{ ranking: ["A"] }])).toThrow(StvValidationError);
  });

  it("throws when seats is not fewer than the candidate count", () => {
    const candidates = [
      { id: "A", name: "Alice" },
      { id: "B", name: "Bob" },
    ];
    expect(() => runSTV(candidates, 2, [{ ranking: ["A"] }])).toThrow(StvValidationError);
  });

  it("throws when there are no valid ballots", () => {
    const candidates = [
      { id: "A", name: "Alice" },
      { id: "B", name: "Bob" },
      { id: "C", name: "Carol" },
    ];
    expect(() => runSTV(candidates, 1, [])).toThrow(StvValidationError);
  });
});

describe('runSTV elimination tie-breaks', () => {
  const ballots = (ranking: string[], n: number) => Array.from({ length: n }, () => ({ ranking }));

  it('resolves a tie for the lowest vote by fewest first-preference votes', () => {
    const candidates = [
      { id: 'A', name: 'Alice' },
      { id: 'B', name: 'Bob' },
      { id: 'C', name: 'Carol' },
      { id: 'D', name: 'Dave' },
    ];
    // Round 1 eliminates Dave (1); his vote moves to Carol, tying Bob and
    // Carol on 3. Bob has 3 first preferences, Carol only 2, so Carol goes --
    // list order alone would have eliminated Bob.
    const result = runSTV(candidates, 1, [
      ...ballots(['A'], 4),
      ...ballots(['B'], 3),
      ...ballots(['C'], 2),
      ...ballots(['D', 'C'], 1),
    ]);

    const round = result.rounds[1];
    expect(round.eliminatedId).toBe('C');
    expect(round.tieBreak).toMatchObject({ method: 'first-preference', tiedIds: ['B', 'C'] });
    expect(round.note).toMatch(/fewest first-preference votes/);
  });

  it('falls back to the most recent earlier round where the tied candidates differed', () => {
    const candidates = [
      { id: 'A', name: 'Alice' },
      { id: 'B', name: 'Bob' },
      { id: 'C', name: 'Carol' },
      { id: 'D', name: 'Dave' },
      { id: 'E', name: 'Eve' },
    ];
    // Bob and Carol both start on 3 first preferences. Dave's vote lifts Bob
    // to 4 (round 2, Carol still 3); Eve's transfer then levels Carol on 4
    // (round 3). First preferences are equal, so the round-2 gap decides:
    // Carol had fewer, so Carol goes -- list order would have eliminated Bob.
    const result = runSTV(candidates, 1, [
      ...ballots(['A'], 6),
      ...ballots(['B'], 3),
      ...ballots(['C'], 3),
      ...ballots(['D', 'B'], 1),
      ...ballots(['E', 'C'], 1),
      ...ballots(['E', 'A'], 1),
    ]);

    const round = result.rounds[2];
    expect(round.eliminatedId).toBe('C');
    expect(round.tieBreak).toMatchObject({ method: 'previous-round', decidedInRound: 2, tiedIds: ['B', 'C'] });
  });

  it('flags a tie neither stage can separate, falling back to list order', () => {
    const candidates = [
      { id: 'A', name: 'Alice' },
      { id: 'B', name: 'Bob' },
    ];
    const result = runSTV(candidates, 1, [...ballots(['A'], 2), ...ballots(['B'], 2)]);

    const round = result.rounds[0];
    expect(round.eliminatedId).toBe('A');
    expect(round.tieBreak?.method).toBe('unresolved');
    expect(round.note).toMatch(/settled by lot/);
  });

  it('records no tie-break when the lowest candidate is unambiguous', () => {
    const candidates = [
      { id: 'A', name: 'Alice' },
      { id: 'B', name: 'Bob' },
      { id: 'C', name: 'Carol' },
    ];
    const result = runSTV(candidates, 1, [...ballots(['A'], 3), ...ballots(['B'], 2), ...ballots(['C'], 1)]);
    expect(result.rounds[0].tieBreak).toBeUndefined();
  });
});

describe('runSTV quota tie-breaks', () => {
  const ballots = (ranking: string[], n: number) => Array.from({ length: n }, () => ({ ranking }));

  it('elects first the tied candidate with the most first-preference votes', () => {
    const candidates = [
      { id: 'A', name: 'Alice' },
      { id: 'B', name: 'Bob' },
      { id: 'X', name: 'Xavier' },
      { id: 'Z', name: 'Zara' },
    ];
    // 20 ballots, 2 seats, quota 7. Xavier goes first; his votes lift Alice
    // (5 first prefs) and Bob (6) both to exactly 7. Bob has more first
    // preferences so is elected first -- list order alone would pick Alice.
    const result = runSTV(candidates, 2, [
      ...ballots(['A'], 5),
      ...ballots(['B'], 6),
      ...ballots(['Z'], 6),
      ...ballots(['X', 'A'], 2),
      ...ballots(['X', 'B'], 1),
    ]);

    const round = result.rounds[1];
    expect(round.action).toBe('elect');
    expect(round.electedId).toBe('B');
    expect(round.tieBreak).toMatchObject({ method: 'first-preference', tiedIds: ['A', 'B'] });
    expect(round.note).toMatch(/elected first/);
  });

  it('falls back to the most recent earlier round where the tied candidates differed', () => {
    const candidates = [
      { id: 'A', name: 'Alice' },
      { id: 'B', name: 'Bob' },
      { id: 'X', name: 'Xavier' },
      { id: 'W', name: 'Wendy' },
      { id: 'Z', name: 'Zara' },
    ];
    // Alice and Bob both have 5 first preferences and both reach exactly 7 in
    // round 3. In round 2 Bob was ahead (6 v 5), so Bob is elected first --
    // list order alone would pick Alice.
    const result = runSTV(candidates, 2, [
      ...ballots(['A'], 5),
      ...ballots(['B'], 5),
      ...ballots(['Z'], 6),
      ...ballots(['X', 'B'], 1),
      ...ballots(['W', 'A'], 2),
      ...ballots(['W', 'B'], 1),
    ]);

    const round = result.rounds[2];
    expect(round.action).toBe('elect');
    expect(round.electedId).toBe('B');
    expect(round.tieBreak).toMatchObject({ method: 'previous-round', decidedInRound: 2, tiedIds: ['A', 'B'] });
  });

  it('flags a quota tie neither stage can separate, falling back to list order', () => {
    const candidates = [
      { id: 'A', name: 'Alice' },
      { id: 'B', name: 'Bob' },
      { id: 'C', name: 'Carol' },
    ];
    const result = runSTV(candidates, 2, [...ballots(['A'], 3), ...ballots(['B'], 3)]);

    const round = result.rounds[0];
    expect(round.electedId).toBe('A');
    expect(round.tieBreak?.method).toBe('unresolved');
    expect(round.note).toMatch(/settled by lot/);
  });
});
