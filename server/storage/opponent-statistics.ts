import { calculateRoundScore } from '../../shared/score.ts';
import type { OpponentComparison, RoundComparison } from '../../shared/statistics.ts';
import type { ArchivedAnswer, MatchRecord } from '../../shared/storage-schemas.ts';

type Participant = MatchRecord['participants'][number];
const counters = () => ({ rounds: 0, ahead: 0, behind: 0, mine: 0, theirs: 0 });
type Counters = ReturnType<typeof counters>;

function add(totals: Counters, mine: number, theirs: number): void {
  totals.rounds++;
  totals.mine += mine;
  totals.theirs += theirs;
  if (mine > theirs) totals.ahead++;
  if (mine < theirs) totals.behind++;
}

function summarize(totals: Counters): RoundComparison {
  const { rounds, ahead, behind, mine, theirs } = totals;
  const myAverage = mine / rounds;
  const theirAverage = theirs / rounds;
  // Fractional field averages can cancel mathematically but leave tiny floating point noise.
  return {
    rounds,
    ahead,
    behind,
    myAverage,
    theirAverage: Math.abs(myAverage - theirAverage) < 1e-9 ? myAverage : theirAverage,
  };
}

function sample() {
  const totals = counters();
  const countries = new Map<string, Counters>();
  return {
    addRound(country: string, mine: number, theirs: number) {
      const row = countries.get(country) ?? counters();
      add(row, mine, theirs);
      countries.set(country, row);
      add(totals, mine, theirs);
    },
    result(opponentId: string): OpponentComparison {
      return {
        opponentId,
        ...summarize(totals),
        countries: [...countries].map(([country, row]) => ({ country, ...summarize(row) })),
      };
    },
  };
}

/** Reduce each field to a single score before pooling rounds. A busy room must not outweigh a duel. */
export function opponentStatistics(subjectKey: (participant: Participant) => string) {
  const samples = new Map<string, ReturnType<typeof sample>>();
  function group(id: string) {
    let current = samples.get(id);
    if (!current) {
      current = sample();
      samples.set(id, current);
    }
    return current;
  }
  return {
    match(participants: Participant[], self: Participant, diagonal: number | null) {
      const peers = new Map(
        participants
          .filter((p) => p !== self && !p.isGhost)
          .map((p) => [p.id, { id: subjectKey(p), isAi: p.isAi }]),
      );
      return (country: string, mine: number, answers: ArchivedAnswer[]) => {
        if (diagonal === null) return;
        const humans: number[] = [];
        const bots: number[] = [];
        for (const answer of answers) {
          const peer = peers.get(answer.id);
          if (!peer || answer.distanceKm === null) continue;
          const points = calculateRoundScore(answer.distanceKm, diagonal);
          group(peer.id).addRound(country, mine, points);
          (peer.isAi ? bots : humans).push(points);
        }
        const pool = (id: string, values: number[]) => {
          if (values.length)
            group(id).addRound(country, mine, values.reduce((a, b) => a + b, 0) / values.length);
        };
        pool('all', [...humans, ...bots]);
        pool('people', humans);
        pool('bots', bots);
      };
    },
    results: () => [...samples].map(([id, entry]) => entry.result(id)),
  };
}
