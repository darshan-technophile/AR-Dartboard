import {DartScoreResult, GameMode, ThrowOutcome} from '../types.ts';

export class ScoreManager {
  public mode: GameMode = 'high-score';
  public totalScore = 0;
  public bestHighScore = 0;
  public roundNumber = 1;
  public maxHighScoreRounds = 3;
  public roundStartScore = 0;
  public roundHits: DartScoreResult[] = [];
  public lastCallout = 'Hold to charge, move device to aim, release to throw!';
  public matchComplete = false;

  public setMode(mode: GameMode): void {
    this.mode = mode;
    this.resetMatch();
  }

  public cycleMode(): GameMode {
    const order: GameMode[] = ['high-score', '301', 'practice'];
    const idx = (order.indexOf(this.mode) + 1) % order.length;
    this.setMode(order[idx]);
    return this.mode;
  }

  public getModeLabel(): string {
    switch (this.mode) {
      case 'high-score':
        return 'HIGH SCORE (3 RNDS)';
      case '301':
        return '301 COUNTDOWN';
      case 'practice':
        return 'FREE PRACTICE';
    }
  }

  public resetMatch(): void {
    this.totalScore = this.mode === '301' ? 301 : 0;
    this.roundStartScore = this.totalScore;
    this.roundNumber = 1;
    this.roundHits = [];
    this.matchComplete = false;
    this.lastCallout =
      this.mode === '301'
        ? '301 — Reach 0 to win!'
        : this.mode === 'high-score'
          ? 'Round 1/3 — Throw 3 darts!'
          : 'Practice — Aim & adjust angle!';
  }

  public startNextRound(): void {
    if (this.matchComplete) {
      this.resetMatch();
      return;
    }
    this.roundHits = [];
    this.roundNumber += 1;
    this.roundStartScore = this.totalScore;
    this.lastCallout =
      this.mode === 'high-score'
        ? `Round ${this.roundNumber}/${this.maxHighScoreRounds} — Ready!`
        : `Round ${this.roundNumber} — Ready!`;
  }

  public recordHit(score: DartScoreResult): ThrowOutcome {
    if (this.matchComplete || this.roundHits.length >= 3) {
      this.startNextRound();
    }

    this.roundHits.push(score);
    let busted = false;
    let wonGame = false;

    if (this.mode === '301') {
      const next = this.totalScore - score.points;
      if (next < 0) {
        busted = true;
        this.totalScore = this.roundStartScore;
        this.lastCallout = `BUST! (${score.label}) • Back to ${this.totalScore}`;
      } else if (next === 0) {
        this.totalScore = 0;
        wonGame = true;
        this.matchComplete = true;
        this.lastCallout = `CHECKOUT! ${score.label} WINS!`;
      } else {
        this.totalScore = next;
        this.lastCallout = `${score.label} • ${this.totalScore} left`;
      }
    } else {
      this.totalScore += score.points;
      if (this.mode === 'high-score' && this.totalScore > this.bestHighScore) {
        this.bestHighScore = this.totalScore;
      }
      this.lastCallout = score.label;
    }

    const roundTotal = this.roundHits.reduce((sum, h) => sum + h.points, 0);
    const roundFinished = busted || wonGame || this.roundHits.length >= 3;

    if (
      this.mode === 'high-score' &&
      roundFinished &&
      this.roundNumber >= this.maxHighScoreRounds
    ) {
      this.matchComplete = true;
      if (this.totalScore >= this.bestHighScore) {
        this.bestHighScore = this.totalScore;
      }
      this.lastCallout = `FINAL: ${this.totalScore} PTS (BEST ${this.bestHighScore})`;
    }

    return {
      score,
      roundTotal,
      gameScore: this.totalScore,
      dartsThrownInRound: this.roundHits.length,
      busted,
      wonGame,
      roundFinished,
    };
  }
}
