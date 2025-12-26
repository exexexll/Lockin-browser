import type { VectorClock } from '@lockin/shared';

/**
 * Vector clock implementation for conflict detection and ordering
 */
export class VectorClockManager {
  private clock: VectorClock;
  private deviceId: string;

  constructor(deviceId: string, initialClock: VectorClock = {}) {
    this.deviceId = deviceId;
    this.clock = { ...initialClock };
    
    // Initialize this device's counter
    if (!(deviceId in this.clock)) {
      this.clock[deviceId] = 0;
    }
  }

  /**
   * Increment the clock for the local device
   */
  increment(): VectorClock {
    this.clock[this.deviceId] = (this.clock[this.deviceId] || 0) + 1;
    return this.getClock();
  }

  /**
   * Update the clock based on a received clock
   */
  update(receivedClock: VectorClock): VectorClock {
    for (const [deviceId, counter] of Object.entries(receivedClock)) {
      this.clock[deviceId] = Math.max(this.clock[deviceId] || 0, counter);
    }
    return this.getClock();
  }

  /**
   * Merge with received clock and increment local counter
   */
  merge(receivedClock: VectorClock): VectorClock {
    this.update(receivedClock);
    return this.increment();
  }

  /**
   * Get a copy of the current clock
   */
  getClock(): VectorClock {
    return { ...this.clock };
  }

  /**
   * Compare two vector clocks
   * Returns:
   *  - 'before' if a happened before b
   *  - 'after' if a happened after b
   *  - 'concurrent' if they are concurrent (conflict)
   *  - 'equal' if they are the same
   */
  static compare(a: VectorClock, b: VectorClock): 'before' | 'after' | 'concurrent' | 'equal' {
    let aGreater = false;
    let bGreater = false;

    // Get all unique device IDs
    const allDevices = new Set([...Object.keys(a), ...Object.keys(b)]);

    for (const deviceId of allDevices) {
      const aVal = a[deviceId] || 0;
      const bVal = b[deviceId] || 0;

      if (aVal > bVal) {
        aGreater = true;
      } else if (bVal > aVal) {
        bGreater = true;
      }
    }

    if (aGreater && bGreater) {
      return 'concurrent';
    } else if (aGreater) {
      return 'after';
    } else if (bGreater) {
      return 'before';
    } else {
      return 'equal';
    }
  }

  /**
   * Check if clock a is causally before clock b
   */
  static isBefore(a: VectorClock, b: VectorClock): boolean {
    return VectorClockManager.compare(a, b) === 'before';
  }

  /**
   * Check if clocks are concurrent (potential conflict)
   */
  static isConcurrent(a: VectorClock, b: VectorClock): boolean {
    return VectorClockManager.compare(a, b) === 'concurrent';
  }
}

