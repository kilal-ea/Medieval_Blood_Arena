import * as THREE from 'three';

export interface ElbowTelemetrySample {
  timeSec: number;
  side: 'L' | 'R';
  flexionDeg: number;
  hingeAxisErrDeg: number;
  shoulderSwingDeg: number;
  shoulderTwistDeg: number;
  elbowChestZ: number;
  elbowStepJumpCm: number;
  offAxisBendDeg: number;
}

export interface ModuleTimingAveragesUs {
  bodyStateUs: number;
  balanceUs: number;
  gaitUs: number;
  armIkUs: number;
  jointFlushUs: number;
  totalUs: number;
  sampleCount: number;
}

export interface DiagnosticsSnapshot {
  stepCount: number;
  elbowSamplesL: ElbowTelemetrySample[];
  elbowSamplesR: ElbowTelemetrySample[];
  maxElbowStepJumpCmL: number;
  maxElbowStepJumpCmR: number;
  maxHingeAxisErrDegL: number;
  maxHingeAxisErrDegR: number;
  maxOffAxisBendDegL: number;
  maxOffAxisBendDegR: number;
  backwardElbowStepsL: number;
  backwardElbowStepsR: number;
  timings: ModuleTimingAveragesUs;
}

const RING_SIZE = 240;

function makeSamplePool(side: 'L' | 'R'): ElbowTelemetrySample[] {
  return Array.from({ length: RING_SIZE }, () => ({
    timeSec: 0,
    side,
    flexionDeg: 0,
    hingeAxisErrDeg: 0,
    shoulderSwingDeg: 0,
    shoulderTwistDeg: 0,
    elbowChestZ: 0,
    elbowStepJumpCm: 0,
    offAxisBendDeg: 0,
  }));
}

/**
 * Zero-allocation ring buffer and per-module microsecond profiler for C.2 elbow diagnostics,
 * biomechanics telemetry, and runtime performance budgets.
 */
export class FighterDiagnostics {
  private readonly ringL = makeSamplePool('L');
  private readonly ringR = makeSamplePool('R');
  private writeIdxL = 0;
  private writeIdxR = 0;
  private countL = 0;
  private countR = 0;

  public stepCount = 0;
  private simTimeSec = 0;

  private prevElbowPosL = new THREE.Vector3();
  private prevElbowPosR = new THREE.Vector3();
  private hasPrevElbowL = false;
  private hasPrevElbowR = false;

  public maxElbowStepJumpCmL = 0;
  public maxElbowStepJumpCmR = 0;
  public maxHingeAxisErrDegL = 0;
  public maxHingeAxisErrDegR = 0;
  public maxOffAxisBendDegL = 0;
  public maxOffAxisBendDegR = 0;
  public backwardElbowStepsL = 0;
  public backwardElbowStepsR = 0;

  // 120-step rolling microsecond accumulators
  private timingWindowCount = 0;
  private accBodyStateUs = 0;
  private accBalanceUs = 0;
  private accGaitUs = 0;
  private accArmIkUs = 0;
  private accJointFlushUs = 0;
  private accTotalUs = 0;

  public readonly lastTimingAvg: ModuleTimingAveragesUs = {
    bodyStateUs: 0,
    balanceUs: 0,
    gaitUs: 0,
    armIkUs: 0,
    jointFlushUs: 0,
    totalUs: 0,
    sampleCount: 0,
  };

  public reset(): void {
    this.writeIdxL = 0;
    this.writeIdxR = 0;
    this.countL = 0;
    this.countR = 0;
    this.stepCount = 0;
    this.simTimeSec = 0;
    this.hasPrevElbowL = false;
    this.hasPrevElbowR = false;
    this.maxElbowStepJumpCmL = 0;
    this.maxElbowStepJumpCmR = 0;
    this.maxHingeAxisErrDegL = 0;
    this.maxHingeAxisErrDegR = 0;
    this.maxOffAxisBendDegL = 0;
    this.maxOffAxisBendDegR = 0;
    this.backwardElbowStepsL = 0;
    this.backwardElbowStepsR = 0;
    this.timingWindowCount = 0;
    this.accBodyStateUs = 0;
    this.accBalanceUs = 0;
    this.accGaitUs = 0;
    this.accArmIkUs = 0;
    this.accJointFlushUs = 0;
    this.accTotalUs = 0;
  }

  public advanceStep(dt: number): void {
    this.stepCount++;
    this.simTimeSec += dt;
  }

  public recordElbow(
    side: 'L' | 'R',
    elbowWorldPos: THREE.Vector3,
    flexionDeg: number,
    hingeAxisErrDeg: number,
    shoulderSwingDeg: number,
    shoulderTwistDeg: number,
    elbowChestZ: number,
    offAxisBendDeg: number,
  ): void {
    const isL = side === 'L';
    const prevPos = isL ? this.prevElbowPosL : this.prevElbowPosR;
    const hasPrev = isL ? this.hasPrevElbowL : this.hasPrevElbowR;

    const jumpCm = hasPrev ? elbowWorldPos.distanceTo(prevPos) * 100 : 0;
    prevPos.copy(elbowWorldPos);
    if (isL) {
      this.hasPrevElbowL = true;
    } else {
      this.hasPrevElbowR = true;
    }

    const pool = isL ? this.ringL : this.ringR;
    const idx = isL ? this.writeIdxL : this.writeIdxR;
    const slot = pool[idx];
    slot.timeSec = this.simTimeSec;
    slot.side = side;
    slot.flexionDeg = flexionDeg;
    slot.hingeAxisErrDeg = hingeAxisErrDeg;
    slot.shoulderSwingDeg = shoulderSwingDeg;
    slot.shoulderTwistDeg = shoulderTwistDeg;
    slot.elbowChestZ = elbowChestZ;
    slot.elbowStepJumpCm = jumpCm;
    slot.offAxisBendDeg = offAxisBendDeg;

    if (isL) {
      this.writeIdxL = (this.writeIdxL + 1) % RING_SIZE;
      if (this.countL < RING_SIZE) this.countL++;
      if (jumpCm > this.maxElbowStepJumpCmL) this.maxElbowStepJumpCmL = jumpCm;
      if (hingeAxisErrDeg > this.maxHingeAxisErrDegL) this.maxHingeAxisErrDegL = hingeAxisErrDeg;
      if (offAxisBendDeg > this.maxOffAxisBendDegL) this.maxOffAxisBendDegL = offAxisBendDeg;
      if (flexionDeg < -4) this.backwardElbowStepsL++;
    } else {
      this.writeIdxR = (this.writeIdxR + 1) % RING_SIZE;
      if (this.countR < RING_SIZE) this.countR++;
      if (jumpCm > this.maxElbowStepJumpCmR) this.maxElbowStepJumpCmR = jumpCm;
      if (hingeAxisErrDeg > this.maxHingeAxisErrDegR) this.maxHingeAxisErrDegR = hingeAxisErrDeg;
      if (offAxisBendDeg > this.maxOffAxisBendDegR) this.maxOffAxisBendDegR = offAxisBendDeg;
      if (flexionDeg < -4) this.backwardElbowStepsR++;
    }
  }

  public recordStepTimings(
    bodyStateUs: number,
    balanceUs: number,
    gaitUs: number,
    armIkUs: number,
    jointFlushUs: number,
    totalUs: number,
  ): void {
    this.accBodyStateUs += bodyStateUs;
    this.accBalanceUs += balanceUs;
    this.accGaitUs += gaitUs;
    this.accArmIkUs += armIkUs;
    this.accJointFlushUs += jointFlushUs;
    this.accTotalUs += totalUs;
    this.timingWindowCount++;

    if (this.timingWindowCount >= 120) {
      const inv = 1 / this.timingWindowCount;
      this.lastTimingAvg.bodyStateUs = this.accBodyStateUs * inv;
      this.lastTimingAvg.balanceUs = this.accBalanceUs * inv;
      this.lastTimingAvg.gaitUs = this.accGaitUs * inv;
      this.lastTimingAvg.armIkUs = this.accArmIkUs * inv;
      this.lastTimingAvg.jointFlushUs = this.accJointFlushUs * inv;
      this.lastTimingAvg.totalUs = this.accTotalUs * inv;
      this.lastTimingAvg.sampleCount = this.timingWindowCount;

      this.timingWindowCount = 0;
      this.accBodyStateUs = 0;
      this.accBalanceUs = 0;
      this.accGaitUs = 0;
      this.accArmIkUs = 0;
      this.accJointFlushUs = 0;
      this.accTotalUs = 0;
    }
  }

  public getLatestElbowSample(side: 'L' | 'R'): ElbowTelemetrySample | null {
    if (side === 'L') {
      if (this.countL === 0) return null;
      return this.ringL[(this.writeIdxL - 1 + RING_SIZE) % RING_SIZE];
    }
    if (this.countR === 0) return null;
    return this.ringR[(this.writeIdxR - 1 + RING_SIZE) % RING_SIZE];
  }

  public getSnapshot(): DiagnosticsSnapshot {
    const readOrdered = (pool: ElbowTelemetrySample[], writeIdx: number, count: number) => {
      const out: ElbowTelemetrySample[] = [];
      const start = count < RING_SIZE ? 0 : writeIdx;
      for (let i = 0; i < count; i++) {
        out.push({ ...pool[(start + i) % RING_SIZE] });
      }
      return out;
    };

    const denom = Math.max(1, this.timingWindowCount);
    const timings: ModuleTimingAveragesUs =
      this.lastTimingAvg.sampleCount > 0
        ? { ...this.lastTimingAvg }
        : {
            bodyStateUs: this.accBodyStateUs / denom,
            balanceUs: this.accBalanceUs / denom,
            gaitUs: this.accGaitUs / denom,
            armIkUs: this.accArmIkUs / denom,
            jointFlushUs: this.accJointFlushUs / denom,
            totalUs: this.accTotalUs / denom,
            sampleCount: this.timingWindowCount,
          };

    return {
      stepCount: this.stepCount,
      elbowSamplesL: readOrdered(this.ringL, this.writeIdxL, this.countL),
      elbowSamplesR: readOrdered(this.ringR, this.writeIdxR, this.countR),
      maxElbowStepJumpCmL: this.maxElbowStepJumpCmL,
      maxElbowStepJumpCmR: this.maxElbowStepJumpCmR,
      maxHingeAxisErrDegL: this.maxHingeAxisErrDegL,
      maxHingeAxisErrDegR: this.maxHingeAxisErrDegR,
      maxOffAxisBendDegL: this.maxOffAxisBendDegL,
      maxOffAxisBendDegR: this.maxOffAxisBendDegR,
      backwardElbowStepsL: this.backwardElbowStepsL,
      backwardElbowStepsR: this.backwardElbowStepsR,
      timings,
    };
  }
}
