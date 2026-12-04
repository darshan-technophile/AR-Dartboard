import * as THREE from 'three';
import * as xb from 'xrblocks';
import {AimSettings, GamePhase} from '../types.ts';
import {ScoreManager} from '../game/ScoreManager.ts';

export interface DartHUDCallbacks {
  onQuickPlace: () => void;
  onRepositionBoard: () => void;
  onThrowDart: () => void;
  onClearRound: () => void;
  onCycleMode: () => void;
  onToggleMute: () => boolean;
  onAimChange: (settings: AimSettings) => void;
}

/**
 * Spatial UI layer containing:
 * 1. A board-mounted Scoreboard Marquee Card (`scoreboardCard`) anchored directly above the dartboard.
 * 2. A compact, draggable/collapsible Aim & Throw Control Card (`controlCard`) with sliders and touch-friendly buttons.
 */
export class DartHUD {
  public readonly scoreboardCard: xb.UICard;
  public readonly controlCard: xb.UICard;

  private readonly followHead: xb.FollowHead;

  // Scoreboard UI elements
  private readonly modeTitleText: xb.UIText;
  private readonly bigScoreText: xb.UIText;
  private readonly calloutText: xb.UIText;
  private readonly dartSlotsText: xb.UIText;

  // Control card UI elements
  private readonly phaseStatusText: xb.UIText;
  private readonly placementSection: xb.UIPanel;
  private readonly playSection: xb.UIPanel;
  private readonly slidersSection: xb.UIPanel;
  private readonly aimReadoutText: xb.UIText;
  private readonly pitchSlider: xb.UISlider;
  private readonly yawSlider: xb.UISlider;
  private readonly powerSlider: xb.UISlider;
  private readonly guideToggle: xb.UIToggle;
  private readonly modeButton: xb.UIButton;
  private readonly muteButton: xb.UIButton;
  private readonly collapseButton: xb.UIButton;
  private readonly throwButton: xb.UIButton;
  private readonly clearButton: xb.UIButton;
  private readonly chargeBarFill: xb.UIPanel;

  private isCollapsed = false;
  private currentSettings: AimSettings;
  private readonly callbacks: DartHUDCallbacks;

  constructor(initialSettings: AimSettings, callbacks: DartHUDCallbacks) {
    this.currentSettings = {...initialSettings};
    this.callbacks = callbacks;

    // -------------------------------------------------------------------------
    // 1. Scoreboard Marquee Card (anchored above dartboard)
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
      text: 'Aim at the board & throw!',
      pointerEvents: 'none',
      style: {
        fontSize: 17,
        fontWeight: 'medium',
        color: '#fde047',
        textAlign: 'center',
      },
    });

    this.dartSlotsText = new xb.UIText({
      text: 'Darts: [ — ]  [ — ]  [ — ]',
      pointerEvents: 'none',
      style: {
        fontSize: 15,
        color: '#cbd5e1',
        textAlign: 'center',
      },
    });

    this.scoreboardCard = new xb.UICard({
      size: {width: 0.56, height: 'auto'},
      pointerEvents: 'none',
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
      ],
    });
    this.scoreboardCard.name = 'DartboardScoreboard';
    this.scoreboardCard.visible = false;

    // -------------------------------------------------------------------------
    // 2. Ergonomic Control Card (FollowHead + Manipulation + Collapsible)
    // -------------------------------------------------------------------------
    this.phaseStatusText = new xb.UIText({
      text: 'Point at a wall or table, then tap to place board.',
      style: {
        width: '100%',
        fontSize: 14,
        lineHeight: 1.3,
        color: '#cbd5e1',
        textAlign: 'center',
      },
    });

    this.collapseButton = new xb.UIButton({
      label: 'Hide',
      icon: 'expand_more',
      ariaLabel: 'Toggle controls visibility',
      style: {
        height: 34,
        paddingLeft: 12,
        paddingRight: 12,
        fontSize: 13,
      },
      onClick: () => this.toggleCollapse(),
    });

    this.muteButton = new xb.UIButton({
      icon: 'volume_up',
      ariaLabel: 'Toggle audio mute',
      style: {
        width: 40,
        height: 34,
        padding: 0,
      },
      onClick: () => {
        const muted = this.callbacks.onToggleMute();
        this.muteButton.icon = muted ? 'volume_off' : 'volume_up';
      },
    });

    const headerRow = new xb.UIPanel({
      style: {
        width: '100%',
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        gap: 8,
      },
      children: [
        new xb.UIText({
          text: 'AR DARTS',
          style: {
            fontSize: 18,
            fontWeight: 'bold',
            color: '#f8fafc',
          },
        }),
        new xb.UIPanel({
          style: {
            flexDirection: 'row',
            alignItems: 'center',
            gap: 6,
          },
          children: [this.muteButton, this.collapseButton],
        }),
      ],
    });

    // Placement Phase Controls
    const placeAimBtn = new xb.UIButton({
      label: 'Place on Surface',
      icon: 'add_location_alt',
      style: {flexGrow: 1, height: 42, fontSize: 14},
      onClick: () => this.callbacks.onQuickPlace(),
    });

    this.placementSection = new xb.UIPanel({
      style: {
        width: '100%',
        flexDirection: 'column',
        gap: 10,
      },
      children: [
        this.phaseStatusText,
        new xb.UIPanel({
          style: {width: '100%', flexDirection: 'row', gap: 8},
          children: [placeAimBtn],
        }),
      ],
    });

    // Play Phase Controls
    this.aimReadoutText = new xb.UIText({
      text: this.formatAimReadout(),
      style: {
        width: '100%',
        fontSize: 14,
        fontWeight: 'medium',
        color: '#93c5fd',
        textAlign: 'center',
      },
    });

    this.pitchSlider = new xb.UISlider({
      ariaLabel: 'Elevation angle in degrees',
      min: -6,
      max: 22,
      step: 1,
      value: this.currentSettings.pitchDeg,
      style: {width: '100%', height: 34},
      onInput: (val) => {
        this.currentSettings.pitchDeg = val;
        this.aimReadoutText.text = this.formatAimReadout();
        this.callbacks.onAimChange({...this.currentSettings});
      },
    });

    this.powerSlider = new xb.UISlider({
      ariaLabel: 'Throw power percentage',
      min: 35,
      max: 100,
      step: 2,
      value: Math.round(this.currentSettings.power * 100),
      style: {width: '100%', height: 34},
      onInput: (val) => {
        this.currentSettings.power = val / 100;
        this.aimReadoutText.text = this.formatAimReadout();
        this.callbacks.onAimChange({...this.currentSettings});
      },
    });

    this.yawSlider = new xb.UISlider({
      ariaLabel: 'Horizontal aim trim in degrees',
      min: -8,
      max: 8,
      step: 0.5,
      value: this.currentSettings.yawDeg,
      style: {width: '100%', height: 34},
      onInput: (val) => {
        this.currentSettings.yawDeg = val;
        this.aimReadoutText.text = this.formatAimReadout();
        this.callbacks.onAimChange({...this.currentSettings});
      },
    });

    this.guideToggle = new xb.UIToggle({
      ariaLabel: 'Toggle trajectory guide',
      checked: this.currentSettings.showArc,
      onChange: (checked) => {
        this.currentSettings.showArc = checked;
        this.callbacks.onAimChange({...this.currentSettings});
      },
    });

    this.slidersSection = new xb.UIPanel({
      style: {
        width: '100%',
        flexDirection: 'column',
        gap: 6,
      },
      children: [
        this.aimReadoutText,
        this.createLabeledSliderRow('Angle', this.pitchSlider),
        this.createLabeledSliderRow('Power', this.powerSlider),
        this.createLabeledSliderRow('Trim', this.yawSlider),
        new xb.UIPanel({
          style: {
            width: '100%',
            flexDirection: 'row',
            justifyContent: 'space-between',
            alignItems: 'center',
            paddingLeft: 4,
            paddingRight: 4,
          },
          children: [
            new xb.UIText({
              text: 'Trajectory Guide',
              style: {fontSize: 13, color: '#e2e8f0'},
            }),
            this.guideToggle,
          ],
        }),
      ],
    });

    this.chargeBarFill = new xb.UIPanel({
      pointerEvents: 'none',
      style: {
        width: '0%',
        height: '100%',
        borderRadius: 4,
        backgroundColor: '#38bdf8',
      },
    });

    const chargeBarTrack = new xb.UIPanel({
      pointerEvents: 'none',
      style: {
        width: '100%',
        height: 6,
        borderRadius: 4,
        backgroundColor: 'rgba(255, 255, 255, 0.14)',
        overflow: 'hidden',
      },
      children: [this.chargeBarFill],
    });

    this.throwButton = new xb.UIButton({
      label: 'THROW DART',
      icon: 'gps_fixed',
      style: {
        flexGrow: 1,
        height: 44,
        fontSize: 15,
        fontWeight: 'bold',
        backgroundColor: '#2563eb',
        color: '#ffffff',
        ':hover': {backgroundColor: '#3b82f6'},
      },
      onClick: () => this.callbacks.onThrowDart(),
    });

    this.clearButton = new xb.UIButton({
      label: 'Clear',
      icon: 'refresh',
      style: {height: 44, fontSize: 13, paddingLeft: 12, paddingRight: 12},
      onClick: () => this.callbacks.onClearRound(),
    });

    this.modeButton = new xb.UIButton({
      label: 'High Score',
      icon: 'emoji_events',
      style: {flexGrow: 1, height: 36, fontSize: 12},
      onClick: () => this.callbacks.onCycleMode(),
    });

    const moveBoardButton = new xb.UIButton({
      label: 'Move Board',
      icon: 'open_with',
      style: {flexGrow: 1, height: 36, fontSize: 12},
      onClick: () => this.callbacks.onRepositionBoard(),
    });

    this.playSection = new xb.UIPanel({
      style: {
        width: '100%',
        flexDirection: 'column',
        gap: 8,
      },
      children: [
        this.slidersSection,
        chargeBarTrack,
        new xb.UIPanel({
          style: {width: '100%', flexDirection: 'row', gap: 8},
          children: [this.throwButton, this.clearButton],
        }),
        new xb.UIPanel({
          style: {width: '100%', flexDirection: 'row', gap: 8},
          children: [this.modeButton, moveBoardButton],
        }),
      ],
    });
    this.playSection.visible = false;

    this.controlCard = new xb.UICard({
      size: {width: 0.48, height: 'auto'},
      manipulation: true,
      edge: true,
      style: {
        flexDirection: 'column',
        gap: 10,
        padding: 14,
        borderRadius: 20,
        backgroundColor: 'rgba(15, 23, 42, 0.88)',
      },
      children: [
        headerRow,
        this.placementSection,
        this.playSection,
        new xb.UIExitButton({
          style: {height: 36},
        }),
      ],
    });
    this.controlCard.name = 'DartControlDeck';
    this.controlCard.position.set(0, 1.15, -0.95);

    this.followHead = new xb.FollowHead({
      offset: new THREE.Vector3(0, -0.32, -0.96),
      smoothing: 0.08,
    });
    this.controlCard.add(
      this.followHead,
      new xb.FaceCamera({mode: 'capsule', smoothing: 0.1})
    );
  }

  private createLabeledSliderRow(
    label: string,
    slider: xb.UISlider
  ): xb.UIPanel {
    return new xb.UIPanel({
      style: {
        width: '100%',
        flexDirection: 'row',
        alignItems: 'center',
        gap: 10,
      },
      children: [
        new xb.UIText({
          text: label,
          style: {
            width: 50,
            fontSize: 13,
            color: '#cbd5e1',
          },
        }),
        new xb.UIPanel({
          style: {flexGrow: 1},
          children: [slider],
        }),
      ],
    });
  }

  private formatAimReadout(): string {
    const pitch = this.currentSettings.pitchDeg;
    const pitchStr = pitch >= 0 ? `+${pitch}°` : `${pitch}°`;
    const yaw = this.currentSettings.yawDeg;
    const yawStr = yaw === 0 ? '0°' : yaw > 0 ? `+${yaw}°` : `${yaw}°`;
    const pow = Math.round(this.currentSettings.power * 100);
    return `Angle ${pitchStr}  •  Power ${pow}%  •  Trim ${yawStr}`;
  }

  private toggleCollapse(): void {
    this.isCollapsed = !this.isCollapsed;
    this.collapseButton.label = this.isCollapsed ? 'Controls' : 'Hide';
    this.collapseButton.icon = this.isCollapsed ? 'expand_less' : 'expand_more';
    this.slidersSection.visible = !this.isCollapsed;
  }

  public setPhase(phase: GamePhase): void {
    const placing = phase === 'placing';
    this.placementSection.visible = placing;
    this.playSection.visible = !placing;
    this.scoreboardCard.visible = !placing;
  }

  public setPlacementHint(hasSurfaceHit: boolean): void {
    this.phaseStatusText.text = hasSurfaceHit
      ? 'Surface locked! Tap anywhere or press Place on Surface.'
      : 'Point at a wall or table, or press Place on Surface.';
  }

  public setChargeProgress(progress: number): void {
    const pct = Math.round(THREE.MathUtils.clamp(progress, 0, 1) * 100);
    this.chargeBarFill.style.width = `${pct}%`;
    this.chargeBarFill.style.backgroundColor =
      pct > 85 ? '#f59e0b' : pct > 50 ? '#10b981' : '#38bdf8';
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

    const roundComplete =
      scoreManager.matchComplete || scoreManager.roundHits.length >= 3;
    this.throwButton.label = scoreManager.matchComplete
      ? 'NEW MATCH'
      : roundComplete
        ? 'NEXT ROUND'
        : 'THROW DART';
    this.clearButton.label = scoreManager.matchComplete ? 'Reset' : 'Clear';
  }

  public isUITarget(target: THREE.Object3D | undefined | null): boolean {
    if (!target) return false;
    return (
      xb.objectIsDescendantOf(target, this.controlCard) ||
      xb.objectIsDescendantOf(target, this.scoreboardCard)
    );
  }

  public dispose(): void {
    this.followHead.removeFromParent();
  }
}
