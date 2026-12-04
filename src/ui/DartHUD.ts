import * as THREE from 'three';
import * as xb from 'xrblocks';
import {GamePhase} from '../types.ts';
import {ScoreManager} from '../game/ScoreManager.ts';

export interface DartHUDCallbacks {
  onQuickPlace: () => void;
  onRepositionBoard: () => void;
  onClearRound: () => void;
  onCycleMode: () => void;
  onToggleMute: () => boolean;
}

/**
 * Spatial UI layer containing:
 * 1. A compact Placement Card (`controlCard`) visible ONLY while placing the dartboard.
 * 2. A board-mounted Scoreboard Marquee (`scoreboardCard`) anchored above the dartboard once placed.
 */
export class DartHUD {
  public readonly scoreboardCard: xb.UICard;
  public readonly controlCard: xb.UICard;

  private readonly followHead: xb.FollowHead;

  // Scoreboard UI elements (world-mounted above the dartboard)
  private readonly modeTitleText: xb.UIText;
  private readonly bigScoreText: xb.UIText;
  private readonly calloutText: xb.UIText;
  private readonly dartSlotsText: xb.UIText;
  private readonly modeButton: xb.UIButton;
  private readonly muteButton: xb.UIButton;
  private readonly moveBoardButton: xb.UIButton;

  // Placement Card UI elements (hidden completely once placed)
  private readonly phaseStatusText: xb.UIText;

  private readonly callbacks: DartHUDCallbacks;

  constructor(callbacks: DartHUDCallbacks) {
    this.callbacks = callbacks;

    // -------------------------------------------------------------------------
    // 1. Scoreboard Marquee Card (anchored directly above the dartboard)
    // -------------------------------------------------------------------------
    this.modeTitleText = new xb.UIText({
      text: 'HIGH SCORE • RND 1/3',
      pointerEvents: 'none',
      style: {
        fontSize: 15,
        fontWeight: 'bold',
        color: '#93c5fd',
        textAlign: 'center',
      },
    });

    this.bigScoreText = new xb.UIText({
      text: '0 PTS',
      pointerEvents: 'none',
      style: {
        fontSize: 34,
        fontWeight: 'bold',
        color: '#ffffff',
        textAlign: 'center',
        lineHeight: 1.05,
      },
    });

    this.calloutText = new xb.UIText({
      text: 'Press & hold anywhere to charge, release to throw',
      pointerEvents: 'none',
      style: {
        fontSize: 15,
        fontWeight: 'medium',
        color: '#fde047',
        textAlign: 'center',
      },
    });

    this.dartSlotsText = new xb.UIText({
      text: 'Darts: [ — ]  [ — ]  [ — ]',
      pointerEvents: 'none',
      style: {
        fontSize: 14,
        color: '#cbd5e1',
        textAlign: 'center',
      },
    });

    this.modeButton = new xb.UIButton({
      label: 'High Score',
      icon: 'emoji_events',
      style: {flexGrow: 1, height: 34, fontSize: 12},
      onClick: () => this.callbacks.onCycleMode(),
    });

    const clearButton = new xb.UIButton({
      label: 'Clear',
      icon: 'refresh',
      style: {height: 34, fontSize: 12, paddingLeft: 10, paddingRight: 10},
      onClick: () => this.callbacks.onClearRound(),
    });

    this.moveBoardButton = new xb.UIButton({
      label: 'Move',
      icon: 'open_with',
      style: {height: 34, fontSize: 12, paddingLeft: 10, paddingRight: 10},
      onClick: () => this.callbacks.onRepositionBoard(),
    });

    this.muteButton = new xb.UIButton({
      icon: 'volume_up',
      ariaLabel: 'Toggle audio mute',
      style: {width: 36, height: 34, padding: 0},
      onClick: () => {
        const muted = this.callbacks.onToggleMute();
        this.muteButton.icon = muted ? 'volume_off' : 'volume_up';
      },
    });

    const boardActionsRow = new xb.UIPanel({
      style: {
        width: '100%',
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
        marginTop: 4,
      },
      children: [
        this.modeButton,
        clearButton,
        this.moveBoardButton,
        this.muteButton,
      ],
    });

    this.scoreboardCard = new xb.UICard({
      size: {width: 0.58, height: 'auto'},
      style: {
        flexDirection: 'column',
        alignItems: 'center',
        gap: 6,
        padding: 14,
        borderRadius: 18,
        backgroundColor: 'rgba(15, 23, 42, 0.86)',
      },
      children: [
        this.modeTitleText,
        this.bigScoreText,
        this.calloutText,
        this.dartSlotsText,
        boardActionsRow,
      ],
    });
    this.scoreboardCard.name = 'DartboardScoreboard';
    this.scoreboardCard.visible = false;

    // -------------------------------------------------------------------------
    // 2. Placement-Only Menu Card (hidden completely once dartboard is placed)
    // -------------------------------------------------------------------------
    this.phaseStatusText = new xb.UIText({
      text: 'Point at a wall, table, or floor and tap to place.',
      style: {
        width: '100%',
        fontSize: 15,
        lineHeight: 1.35,
        color: '#cbd5e1',
        textAlign: 'center',
      },
    });

    const placeAimBtn = new xb.UIButton({
      label: 'Place Dartboard Here',
      icon: 'add_location_alt',
      style: {
        width: '100%',
        height: 44,
        fontSize: 15,
        fontWeight: 'bold',
        backgroundColor: '#2563eb',
        color: '#ffffff',
        ':hover': {backgroundColor: '#3b82f6'},
      },
      onClick: () => this.callbacks.onQuickPlace(),
    });

    this.controlCard = new xb.UICard({
      size: {width: 0.48, height: 'auto'},
      manipulation: true,
      edge: true,
      style: {
        flexDirection: 'column',
        gap: 12,
        padding: 16,
        borderRadius: 20,
        backgroundColor: 'rgba(15, 23, 42, 0.9)',
      },
      children: [
        new xb.UIText({
          text: 'PLACE DARTBOARD',
          style: {
            width: '100%',
            fontSize: 18,
            fontWeight: 'bold',
            color: '#f8fafc',
            textAlign: 'center',
          },
        }),
        this.phaseStatusText,
        placeAimBtn,
        new xb.UIExitButton({
          style: {height: 38},
        }),
      ],
    });
    this.controlCard.name = 'DartPlacementMenu';
    this.controlCard.position.set(0, 1.15, -0.95);

    this.followHead = new xb.FollowHead({
      offset: new THREE.Vector3(0, -0.3, -0.96),
      smoothing: 0.08,
    });
    this.controlCard.add(
      this.followHead,
      new xb.FaceCamera({mode: 'capsule', smoothing: 0.1})
    );
  }

  public setPhase(phase: GamePhase): void {
    const placing = phase === 'placing';
    // Show placement menu ONLY during placement; hide completely once placed
    this.controlCard.visible = placing;
    this.scoreboardCard.visible = !placing;
  }

  public setPlacementHint(hasSurfaceHit: boolean): void {
    this.phaseStatusText.text = hasSurfaceHit
      ? 'Surface locked! Tap anywhere or press Place Dartboard Here.'
      : 'Aim at a wall or table, or press Place Dartboard Here.';
  }

  public syncScoreboard(scoreManager: ScoreManager): void {
    if (scoreManager.mode === 'high-score') {
      this.modeTitleText.text = `HIGH SCORE • RND ${scoreManager.roundNumber}/${scoreManager.maxHighScoreRounds}`;
      this.bigScoreText.text = `${scoreManager.totalScore} PTS`;
      this.modeButton.label = 'High Score';
    } else if (scoreManager.mode === '301') {
      this.modeTitleText.text = `301 COUNTDOWN • RND ${scoreManager.roundNumber}`;
      this.bigScoreText.text = `${scoreManager.totalScore} LEFT`;
      this.modeButton.label = '301 Game';
    } else {
      this.modeTitleText.text = `PRACTICE • RND ${scoreManager.roundNumber}`;
      this.bigScoreText.text = `${scoreManager.totalScore} PTS`;
      this.modeButton.label = 'Practice';
    }

    this.calloutText.text = scoreManager.lastCallout;

    const slots: string[] = [];
    for (let i = 0; i < 3; i++) {
      const hit = scoreManager.roundHits[i];
      if (!hit) {
        slots.push('[ — ]');
      } else if (hit.zone === 'inner-bull') {
        slots.push('[BULL 50]');
      } else if (hit.zone === 'outer-bull') {
        slots.push('[25]');
      } else if (hit.multiplier === 3) {
        slots.push(`[T${hit.baseValue}]`);
      } else if (hit.multiplier === 2) {
        slots.push(`[D${hit.baseValue}]`);
      } else if (hit.points === 0) {
        slots.push('[MISS]');
      } else {
        slots.push(`[${hit.points}]`);
      }
    }
    this.dartSlotsText.text = `Darts: ${slots.join('  ')}`;
  }

  public isUITarget(target: THREE.Object3D | undefined | null): boolean {
    if (!target) return false;
    return (
      (this.controlCard.visible &&
        xb.objectIsDescendantOf(target, this.controlCard)) ||
      (this.scoreboardCard.visible &&
        xb.objectIsDescendantOf(target, this.scoreboardCard))
    );
  }

  public dispose(): void {
    this.followHead.removeFromParent();
  }
}
